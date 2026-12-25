import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import MessageBubble from "./MessageBubble";

const baseMessage = {
  id: 10,
  room: 1,
  sender: { id: 1, username: "me" },
  text: "hello there",
  timestamp: "2026-12-20T10:00:00Z",
  edited_at: null,
  is_deleted: false,
  attachment_url: null,
  attachment_name: "",
  attachment_type: "",
  attachment_size: null,
  attachment_duration: null,
  reply_to: null,
  reactions: [],
  mentions: [],
  is_system: false,
  is_forwarded: false,
};

const reply = {
  id: 5,
  sender: { id: 2, username: "anna" },
  text: "original text",
  is_deleted: false,
  attachment_name: "",
  attachment_type: "",
};

function setup({ message = {}, ...props } = {}) {
  const handlers = {
    onReply: vi.fn(),
    onReact: vi.fn(),
    onForward: vi.fn(),
    onEdit: vi.fn().mockResolvedValue(true),
    onDelete: vi.fn(),
    onJumpTo: vi.fn(),
  };
  render(
    <MessageBubble
      message={{ ...baseMessage, ...message }}
      isMine
      myId={1}
      showSender={false}
      seenBy={null}
      {...handlers}
      {...props}
    />
  );
  return handlers;
}

describe("MessageBubble", () => {
  it("shows the message text", () => {
    setup();
    expect(screen.getByText("hello there")).toBeInTheDocument();
  });

  it("shows a placeholder and no actions for a deleted message", () => {
    setup({ message: { is_deleted: true, text: "" } });
    expect(screen.getByText("This message was deleted")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit message" })).toBeNull();
  });

  it("offers every action on my own message", () => {
    setup();
    for (const name of ["React", "Reply", "Forward", "Edit message", "Delete message"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("hides edit and delete on someone else's message", () => {
    setup({ isMine: false });
    expect(screen.getByRole("button", { name: "Reply" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit message" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete message" })).toBeNull();
  });

  it("shows the sender name in groups", () => {
    setup({
      isMine: false,
      showSender: true,
      message: { sender: { id: 2, username: "anna" } },
    });
    expect(screen.getByText("anna")).toBeInTheDocument();
  });

  it("labels forwarded messages", () => {
    setup({ message: { is_forwarded: true } });
    expect(screen.getByText("↪ Forwarded")).toBeInTheDocument();
  });

  it("does not label ordinary messages as forwarded", () => {
    setup();
    expect(screen.queryByText("↪ Forwarded")).toBeNull();
  });

  it("shows the edited marker", () => {
    setup({ message: { edited_at: "2026-12-20T10:05:00Z" } });
    expect(screen.getByText(/edited ·/)).toBeInTheDocument();
  });

  it("quotes the replied-to message and jumps to it on click", async () => {
    const user = userEvent.setup();
    const { onJumpTo } = setup({ message: { reply_to: reply } });
    expect(screen.getByText("anna")).toBeInTheDocument();
    await user.click(screen.getByText("original text"));
    expect(onJumpTo).toHaveBeenCalledWith(5);
  });

  it("calls my own quoted message 'You'", () => {
    setup({ message: { reply_to: { ...reply, sender: { id: 1, username: "me" } } } });
    expect(screen.getByText("You")).toBeInTheDocument();
  });

  it("describes quoted deleted messages and attachments", () => {
    setup({ message: { reply_to: { ...reply, is_deleted: true, text: "" } } });
    expect(screen.getByText("Message deleted")).toBeInTheDocument();
  });

  it("describes a quoted photo", () => {
    setup({ message: { reply_to: { ...reply, text: "", attachment_type: "image/png" } } });
    expect(screen.getByText("📷 Photo")).toBeInTheDocument();
  });

  it("shows reaction chips and highlights mine", async () => {
    const user = userEvent.setup();
    const { onReact } = setup({
      message: {
        reactions: [
          { emoji: "👍", count: 2, user_ids: [1, 2] },
          { emoji: "😂", count: 1, user_ids: [2] },
        ],
      },
    });
    const mine = screen.getByRole("button", { name: "👍 2" });
    expect(mine).toHaveClass("border-blue-400");
    expect(screen.getByRole("button", { name: "😂 1" })).toHaveClass("border-gray-700");

    await user.click(mine);
    expect(onReact).toHaveBeenCalledWith(expect.objectContaining({ id: 10 }), "👍");
  });

  it("reacts through the emoji picker and closes it", async () => {
    const user = userEvent.setup();
    const { onReact } = setup();
    await user.click(screen.getByRole("button", { name: "React" }));
    await user.click(screen.getByRole("button", { name: "😂" }));
    expect(onReact).toHaveBeenCalledWith(expect.objectContaining({ id: 10 }), "😂");
    expect(screen.queryByRole("button", { name: "😂" })).toBeNull();
  });

  it("edits a message and cancels an edit", async () => {
    const user = userEvent.setup();
    const { onEdit } = setup();

    await user.click(screen.getByRole("button", { name: "Edit message" }));
    const box = screen.getByRole("textbox");
    expect(box).toHaveValue("hello there");
    await user.clear(box);
    await user.type(box, "fixed text");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 10 }), "fixed text")
    );

    await user.click(screen.getByRole("button", { name: "Edit message" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("calls onDelete with the message", async () => {
    const user = userEvent.setup();
    const { onDelete } = setup();
    await user.click(screen.getByRole("button", { name: "Delete message" }));
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 10 }));
  });

  it("shows sent and seen ticks", () => {
    setup({ seenBy: [] });
    expect(screen.getByTitle("Sent")).toHaveTextContent("✓");
  });

  it("shows who has seen the message", () => {
    setup({ seenBy: ["anna"] });
    expect(screen.getByTitle("Seen by anna")).toHaveTextContent("✓✓");
  });

  it("highlights mentions of me inside the text", () => {
    setup({
      message: { text: "hi @me", mentions: [{ id: 1, username: "me" }] },
    });
    expect(screen.getByText("@me")).toHaveClass("bg-yellow-400/30");
  });
});