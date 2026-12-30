import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Sidebar from "./Sidebar";

const me = { id: 1, username: "me" };
const ARCHIVED = "2026-12-20T10:00:00Z";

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
  archived_at: null,
  ...extra,
});

function setup(rooms) {
  const handlers = {
    onSelect: vi.fn(),
    onNewChat: vi.fn(),
    onLogout: vi.fn(),
    onEnableNotifications: vi.fn(),
    onToggleMute: vi.fn(),
    onToggleReceipts: vi.fn(),
    onTogglePin: vi.fn(),
    onToggleArchive: vi.fn(),
    onOpenProfile: vi.fn(),
    onOpenSettings: vi.fn(),
  };
  const element = (list) => (
    <Sidebar
      rooms={list}
      activeId={null}
      loading={false}
      user={me}
      onlineIds={new Set()}
      permission="granted"
      muted={false}
      receipts
      notice=""
      {...handlers}
    />
  );
  const view = render(element(rooms));
  return { ...handlers, rerender: (next) => view.rerender(element(next)) };
}

describe("Sidebar archive", () => {
  it("hides archived chats and shows an Archived chats row with the count", () => {
    setup([makeRoom(1, "anna"), makeRoom(2, "ben", { archived_at: ARCHIVED })]);
    expect(screen.getByText("anna")).toBeInTheDocument();
    expect(screen.queryByText("ben")).toBeNull();
    expect(screen.getByRole("button", { name: /Archived chats/ })).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
  });

  it("has no Archived row when nothing is archived", () => {
    setup([makeRoom(1, "anna")]);
    expect(screen.queryByRole("button", { name: /Archived chats/ })).toBeNull();
  });

  it("totals the unread messages of archived chats on the row", () => {
    setup([
      makeRoom(1, "anna"),
      makeRoom(2, "ben", { archived_at: ARCHIVED, unread_count: 3 }),
      makeRoom(3, "cara", { archived_at: ARCHIVED, unread_count: 4 }),
    ]);
    expect(screen.getByText("7")).toBeInTheDocument();
  });

  it("opens the archive list and goes back", async () => {
    const user = userEvent.setup();
    setup([makeRoom(1, "anna"), makeRoom(2, "ben", { archived_at: ARCHIVED })]);

    await user.click(screen.getByRole("button", { name: /Archived chats/ }));
    expect(screen.getByText("ben")).toBeInTheDocument();
    expect(screen.queryByText("anna")).toBeNull();

    await user.click(screen.getByRole("button", { name: /Back to chats/ }));
    expect(screen.getByText("anna")).toBeInTheDocument();
    expect(screen.queryByText("ben")).toBeNull();
  });

  it("says so when every chat is archived", () => {
    setup([makeRoom(2, "ben", { archived_at: ARCHIVED })]);
    expect(screen.getByText("All your chats are archived.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Archived chats/ })).toBeInTheDocument();
  });

  it("archives a chat from its hover button", async () => {
    const user = userEvent.setup();
    const room = makeRoom(1, "anna");
    const { onToggleArchive } = setup([room]);
    await user.click(screen.getByRole("button", { name: "Archive chat" }));
    expect(onToggleArchive).toHaveBeenCalledWith(room);
  });

  it("offers Unarchive, and no Pin, inside the archive", async () => {
    const user = userEvent.setup();
    const room = makeRoom(2, "ben", { archived_at: ARCHIVED });
    const { onToggleArchive } = setup([room]);

    await user.click(screen.getByRole("button", { name: /Archived chats/ }));
    expect(screen.queryByRole("button", { name: "Pin chat" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Unarchive chat" }));
    expect(onToggleArchive).toHaveBeenCalledWith(room);
  });

  it("finds archived chats when searching and tags them", async () => {
    const user = userEvent.setup();
    setup([makeRoom(1, "anna"), makeRoom(2, "ben", { archived_at: ARCHIVED })]);

    await user.type(screen.getByPlaceholderText("Search chats"), "ben");
    expect(screen.getByText("ben")).toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
    expect(screen.queryByText("anna")).toBeNull();
  });

  it("leaves the archive view when it empties, and doesn't reopen it later", async () => {
    const user = userEvent.setup();
    const { rerender } = setup([makeRoom(2, "ben", { archived_at: ARCHIVED })]);

    await user.click(screen.getByRole("button", { name: /Archived chats/ }));
    expect(screen.getByRole("button", { name: /Back to chats/ })).toBeInTheDocument();

    rerender([makeRoom(2, "ben")]);   // ben is unarchived, for example by a new message
    expect(screen.getByText("ben")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Back to chats/ })).toBeNull();

    // archiving something later shows the main list, not the archive view
    rerender([makeRoom(2, "ben", { archived_at: ARCHIVED }), makeRoom(3, "cara")]);
    expect(screen.getByText("cara")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Back to chats/ })).toBeNull();
  });
});