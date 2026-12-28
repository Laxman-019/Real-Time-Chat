import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Sidebar from "./Sidebar";

const me = { id: 1, username: "me" };

const makeRoom = (id, name, extra = {}) => ({
  id,
  name,
  is_group: false,
  display_name: name,
  members: [me, { id: id + 100, username: name }],
  last_message: {
    id: id * 10,
    text: `hello from ${name}`,
    is_deleted: false,
    is_system: false,
    attachment_type: "",
    attachment_name: "",
    sender: { id: id + 100, username: name },
  },
  unread_count: 0,
  has_mention: false,
  is_muted: false,
  pinned_at: null,
  ...extra,
});

function setup(rooms, props = {}) {
  const handlers = {
    onSelect: vi.fn(),
    onNewChat: vi.fn(),
    onLogout: vi.fn(),
    onEnableNotifications: vi.fn(),
    onToggleMute: vi.fn(),
    onToggleReceipts: vi.fn(),
    onTogglePin: vi.fn(),
    onOpenProfile: vi.fn(),
  };
  render(
    <Sidebar
      rooms={rooms}
      activeId={null}
      loading={false}
      user={me}
      onlineIds={new Set()}
      permission="granted"
      muted={false}
      receipts
      notice=""
      {...handlers}
      {...props}
    />
  );
  return handlers;
}

describe("Sidebar", () => {
  it("lists chats with a preview of the last message", () => {
    setup([makeRoom(1, "anna")]);
    expect(screen.getByText("anna")).toBeInTheDocument();
    expect(screen.getByText("hello from anna")).toBeInTheDocument();
  });

  it("prefixes my own messages with 'You:'", () => {
    const room = makeRoom(1, "anna");
    room.last_message.sender = me;
    room.last_message.text = "see you";
    setup([room]);
    expect(screen.getByText("You: see you")).toBeInTheDocument();
  });

  it("describes attachments, system messages and deleted messages", () => {
    const voice = makeRoom(1, "anna");
    voice.last_message.text = "";
    voice.last_message.attachment_type = "audio/webm";

    const system = makeRoom(2, "ben");
    system.last_message = { ...system.last_message, text: "me added ben", is_system: true, sender: me };

    const deleted = makeRoom(3, "cara");
    deleted.last_message.is_deleted = true;

    setup([voice, system, deleted]);
    expect(screen.getByText("🎤 Voice message")).toBeInTheDocument();
    expect(screen.getByText("me added ben")).toBeInTheDocument();
    expect(screen.getByText("This message was deleted")).toBeInTheDocument();
  });

  it("shows a saved draft instead of the last message", () => {
    setup([makeRoom(1, "anna"), makeRoom(2, "ben")], { drafts: { 1: "see you at 5" } });
    expect(screen.getByText("Draft:")).toBeInTheDocument();
    expect(screen.getByText("see you at 5")).toBeInTheDocument();
    expect(screen.queryByText("hello from anna")).toBeNull();
    expect(screen.getByText("hello from ben")).toBeInTheDocument();   // other chats are unaffected
  });

  it("ignores a draft that is only whitespace", () => {
    setup([makeRoom(1, "anna")], { drafts: { 1: "   " } });
    expect(screen.queryByText("Draft:")).toBeNull();
    expect(screen.getByText("hello from anna")).toBeInTheDocument();
  });

  it("shows unread badges, gray for muted chats", () => {
    setup([
      makeRoom(1, "anna", { unread_count: 3 }),
      makeRoom(2, "ben", { unread_count: 5, is_muted: true }),
    ]);
    expect(screen.getByText("3")).toHaveClass("bg-blue-600");
    expect(screen.getByText("5")).toHaveClass("bg-gray-600");
  });

  it("caps very large unread counts", () => {
    setup([makeRoom(1, "anna", { unread_count: 150 })]);
    expect(screen.getByText("99+")).toBeInTheDocument();
  });

  it("shows the mention badge only while something is unread", () => {
    setup([
      makeRoom(1, "anna", { unread_count: 2, has_mention: true }),
      makeRoom(2, "ben", { unread_count: 0, has_mention: true }),
    ]);
    expect(screen.getAllByTitle("You were mentioned")).toHaveLength(1);
  });

  it("marks pinned chats", () => {
    setup([makeRoom(1, "anna", { pinned_at: "2026-12-20T10:00:00Z" })]);
    expect(screen.getByTitle("Pinned")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unpin chat" })).toBeInTheDocument();
  });

  it("opens a chat when it is clicked", async () => {
    const user = userEvent.setup();
    const { onSelect } = setup([makeRoom(7, "anna")]);
    await user.click(screen.getByText("anna"));
    expect(onSelect).toHaveBeenCalledWith(7);
  });

  it("pins a chat through the hover button", async () => {
    const user = userEvent.setup();
    const room = makeRoom(1, "anna");
    const { onTogglePin } = setup([room]);
    await user.click(screen.getByRole("button", { name: "Pin chat" }));
    expect(onTogglePin).toHaveBeenCalledWith(room);
  });

  it("filters chats with the search box and can clear it", async () => {
    const user = userEvent.setup();
    setup([makeRoom(1, "anna"), makeRoom(2, "ben")]);

    await user.type(screen.getByPlaceholderText("Search chats"), "ben");
    expect(screen.queryByText("anna")).toBeNull();
    expect(screen.getByText("ben")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByText("anna")).toBeInTheDocument();
  });

  it("says when nothing matches the search", async () => {
    const user = userEvent.setup();
    setup([makeRoom(1, "anna")]);
    await user.type(screen.getByPlaceholderText("Search chats"), "zzz");
    expect(screen.getByText('No chats match "zzz".')).toBeInTheDocument();
  });

  it("shows loading and empty states", () => {
    setup([], { loading: true });
    expect(screen.getByText("Loading chats...")).toBeInTheDocument();
  });

  it("shows the empty state when there are no chats", () => {
    setup([]);
    expect(screen.getByText(/No chats yet/)).toBeInTheDocument();
  });

  it("starts a new chat and toggles sound", async () => {
    const user = userEvent.setup();
    const { onNewChat, onToggleMute } = setup([]);
    await user.click(screen.getByRole("button", { name: "+ New chat" }));
    await user.click(screen.getByRole("button", { name: "🔔 Sound on" }));
    expect(onNewChat).toHaveBeenCalled();
    expect(onToggleMute).toHaveBeenCalled();
  });

  it("opens the profile page from the header and shows my display name", async () => {
    const user = userEvent.setup();
    const { onOpenProfile } = setup([], { user: { ...me, display_name: "Laxman" } });
    await user.click(screen.getByRole("button", { name: /Laxman/ }));
    expect(onOpenProfile).toHaveBeenCalled();
  });
});