import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import MessageBubble from "./MessageBubble";

const message = {
  id: 10,
  room: 1,
  sender: { id: 2, username: "anna" },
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
  pinned_at: null,
};

const setup = (overrides = {}, props = {}) => {
  const onStar = vi.fn();
  render(
    <MessageBubble
      message={{ ...message, ...overrides }}
      isMine={false}
      myId={1}
      showSender={false}
      seenBy={null}
      onStar={onStar}
      {...props}
    />
  );
  return { onStar };
};

describe("MessageBubble starring", () => {
  it("has no star button unless a star handler is given", () => {
    render(<MessageBubble message={message} isMine={false} myId={1} showSender={false} seenBy={null} />);
    expect(screen.queryByRole("button", { name: /star message/i })).toBeNull();
  });

  it("stars a message from the hover button", async () => {
    const user = userEvent.setup();
    const { onStar } = setup();
    await user.click(screen.getByRole("button", { name: "Star message" }));
    expect(onStar).toHaveBeenCalledWith(expect.objectContaining({ id: 10 }));
    expect(screen.queryByTitle("Starred message")).toBeNull();
  });

  it("marks a starred message and offers to unstar it", () => {
    setup({}, { starred: true });
    expect(screen.getByTitle("Starred message")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unstar message" })).toBeInTheDocument();
  });

  it("works on my own messages too", () => {
    setup({ sender: { id: 1, username: "me" } }, { isMine: true });
    expect(screen.getByRole("button", { name: "Star message" })).toBeInTheDocument();
  });

  it("shows no star marker or button on a deleted message", () => {
    setup({ is_deleted: true, text: "" }, { starred: true });
    expect(screen.queryByTitle("Starred message")).toBeNull();
    expect(screen.queryByRole("button", { name: /star message/i })).toBeNull();
  });
});