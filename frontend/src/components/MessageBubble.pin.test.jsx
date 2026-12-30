import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import MessageBubble from "./MessageBubble";

const message = {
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
  pinned_at: null,
};

const setup = (overrides = {}, props = {}) => {
  const onPin = vi.fn();
  render(
    <MessageBubble
      message={{ ...message, ...overrides }}
      isMine
      myId={1}
      showSender={false}
      seenBy={null}
      onPin={onPin}
      {...props}
    />
  );
  return { onPin };
};

describe("MessageBubble pinning", () => {
  it("has no pin button unless a pin handler is given", () => {
    render(<MessageBubble message={message} isMine myId={1} showSender={false} seenBy={null} />);
    expect(screen.queryByRole("button", { name: "Pin message" })).toBeNull();
  });

  it("pins an unpinned message", async () => {
    const user = userEvent.setup();
    const { onPin } = setup();
    await user.click(screen.getByRole("button", { name: "Pin message" }));
    expect(onPin).toHaveBeenCalledWith(expect.objectContaining({ id: 10 }));
    expect(screen.queryByTitle("Pinned message")).toBeNull();
  });

  it("marks a pinned message and offers to unpin it", () => {
    setup({ pinned_at: "2026-12-20T11:00:00Z" });
    expect(screen.getByTitle("Pinned message")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unpin message" })).toBeInTheDocument();
  });

  it("offers pinning on other people's messages too", () => {
    setup({ sender: { id: 2, username: "anna" } }, { isMine: false });
    expect(screen.getByRole("button", { name: "Pin message" })).toBeInTheDocument();
  });

  it("shows no pin marker or button on a deleted message", () => {
    setup({ is_deleted: true, text: "", pinned_at: "2026-12-20T11:00:00Z" });
    expect(screen.queryByTitle("Pinned message")).toBeNull();
    expect(screen.queryByRole("button", { name: /pin message/i })).toBeNull();
  });
});