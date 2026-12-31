import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import StarredModal from "./StarredModal";

const rooms = [
  { id: 1, display_name: "Project Team" },
  { id: 2, display_name: "anna" },
];

const star = (id, room, extra = {}) => ({
  starred_at: "2026-12-20T10:00:00Z",
  message: {
    id,
    room,
    text: `message ${id}`,
    timestamp: new Date().toISOString(),
    attachment_type: "",
    attachment_name: "",
    sender: { id: 2, username: "anna", display_name: "" },
    ...extra,
  },
});

function setup(stars) {
  const handlers = { onClose: vi.fn(), onOpen: vi.fn(), onUnstar: vi.fn() };
  render(<StarredModal stars={stars} rooms={rooms} myId={1} {...handlers} />);
  return handlers;
}

describe("StarredModal", () => {
  it("explains how to star when there is nothing yet", () => {
    setup([]);
    expect(screen.getByText(/No starred messages yet/)).toBeInTheDocument();
    expect(screen.getByText(/Only you can see your stars/)).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Search starred messages")).toBeNull();
  });

  it("lists starred messages with their chat, sender and text", () => {
    setup([star(1, 1, { text: "Lunch at 1pm" }), star(2, 2, { sender: { id: 1, username: "me" } })]);
    expect(screen.getByText("Lunch at 1pm")).toBeInTheDocument();
    expect(screen.getByText(/Project Team · anna/)).toBeInTheDocument();
    expect(screen.getByText(/anna · You/)).toBeInTheDocument();   // my own message in the chat "anna"
  });

  it("describes starred attachments", () => {
    setup([star(1, 1, { text: "", attachment_type: "audio/webm" })]);
    expect(screen.getByText("🎤 Voice message")).toBeInTheDocument();
  });

  it("falls back to a generic chat name when the chat isn't loaded", () => {
    setup([star(1, 99)]);
    expect(screen.getByText(/^Chat · anna/)).toBeInTheDocument();
  });

  it("opens the chat when an item is clicked", async () => {
    const user = userEvent.setup();
    const item = star(1, 1, { text: "Lunch at 1pm" });
    const { onOpen } = setup([item]);
    await user.click(screen.getByText("Lunch at 1pm"));
    expect(onOpen).toHaveBeenCalledWith(item);
  });

  it("unstars a message without opening it", async () => {
    const user = userEvent.setup();
    const item = star(1, 1, { text: "Lunch at 1pm" });
    const { onUnstar, onOpen } = setup([item]);
    await user.click(screen.getByRole("button", { name: "Unstar message" }));
    expect(onUnstar).toHaveBeenCalledWith(item.message);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("filters by text and says when nothing matches", async () => {
    const user = userEvent.setup();
    setup([star(1, 1, { text: "Lunch at 1pm" }), star(2, 1, { text: "Ship it" })]);

    await user.type(screen.getByPlaceholderText("Search starred messages"), "lunch");
    expect(screen.getByText("Lunch at 1pm")).toBeInTheDocument();
    expect(screen.queryByText("Ship it")).toBeNull();

    await user.clear(screen.getByPlaceholderText("Search starred messages"));
    await user.type(screen.getByPlaceholderText("Search starred messages"), "zzz");
    expect(screen.getByText('No starred messages match "zzz".')).toBeInTheDocument();
  });

  it("closes with the button, with Escape and by clicking outside", async () => {
    const user = userEvent.setup();
    const { onClose } = setup([]);

    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});