import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Sidebar from "./Sidebar";

const me = { id: 1, username: "me" };

const makeRoom = (id, name) => ({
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
});

function setup(renderMessageResults) {
  render(
    <Sidebar
      rooms={[makeRoom(1, "anna"), makeRoom(2, "ben")]}
      activeId={null}
      loading={false}
      user={me}
      onlineIds={new Set()}
      permission="granted"
      muted={false}
      receipts
      notice=""
      onSelect={vi.fn()}
      onNewChat={vi.fn()}
      onLogout={vi.fn()}
      onEnableNotifications={vi.fn()}
      onToggleMute={vi.fn()}
      onToggleReceipts={vi.fn()}
      onTogglePin={vi.fn()}
      onToggleArchive={vi.fn()}
      onOpenProfile={vi.fn()}
      onOpenSettings={vi.fn()}
      onOpenStarred={vi.fn()}
      renderMessageResults={renderMessageResults}
    />
  );
}

describe("Sidebar message search", () => {
  it("shows message results under the matching chats while searching", async () => {
    const user = userEvent.setup();
    const renderResults = vi.fn((q) => <p>message results for {q}</p>);
    setup(renderResults);

    await user.type(screen.getByPlaceholderText("Search chats"), "ben");
    expect(screen.getByText("message results for ben")).toBeInTheDocument();
    expect(screen.getByText("ben")).toBeInTheDocument();
    expect(screen.queryByText("anna")).toBeNull();   // chat filtering still works
  });

  it("passes the trimmed search text", async () => {
    const user = userEvent.setup();
    const renderResults = vi.fn(() => null);
    setup(renderResults);

    await user.type(screen.getByPlaceholderText("Search chats"), "  pizza ");
    expect(renderResults).toHaveBeenLastCalledWith("pizza");
  });

  it("renders no results while the box is empty or only whitespace", async () => {
    const user = userEvent.setup();
    const renderResults = vi.fn(() => <p>message results</p>);
    setup(renderResults);
    expect(renderResults).not.toHaveBeenCalled();

    await user.type(screen.getByPlaceholderText("Search chats"), "   ");
    expect(renderResults).not.toHaveBeenCalled();
    expect(screen.queryByText("message results")).toBeNull();
  });

  it("removes the results when the search is cleared", async () => {
    const user = userEvent.setup();
    setup(() => <p>message results</p>);

    await user.type(screen.getByPlaceholderText("Search chats"), "ben");
    expect(screen.getByText("message results")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.queryByText("message results")).toBeNull();
  });
});