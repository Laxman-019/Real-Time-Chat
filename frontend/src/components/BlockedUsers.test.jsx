import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchBlocks, unblockUser } from "../api/blocks";
import BlockedUsers from "./BlockedUsers";

vi.mock("../api/blocks", () => ({ fetchBlocks: vi.fn(), unblockUser: vi.fn() }));

const ben = { id: 2, username: "ben", display_name: "Ben K", avatar_url: null };
const cara = { id: 3, username: "cara", display_name: "", avatar_url: null };

describe("BlockedUsers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchBlocks.mockResolvedValue([ben, cara]);
    unblockUser.mockResolvedValue({});
  });

  it("lists blocked people, preferring display names", async () => {
    render(<BlockedUsers />);
    expect(await screen.findByText("Ben K")).toBeInTheDocument();
    expect(screen.getByText("@ben")).toBeInTheDocument();
    expect(screen.getByText("cara")).toBeInTheDocument();
  });

  it("shows an empty state", async () => {
    fetchBlocks.mockResolvedValue([]);
    render(<BlockedUsers />);
    expect(await screen.findByText("You haven't blocked anyone.")).toBeInTheDocument();
  });

  it("reports when the list can't be loaded", async () => {
    fetchBlocks.mockRejectedValue(new Error("offline"));
    render(<BlockedUsers />);
    expect(await screen.findByText("Could not load blocked users.")).toBeInTheDocument();
  });

  it("unblocks a person and removes them from the list", async () => {
    const user = userEvent.setup();
    render(<BlockedUsers />);
    await screen.findByText("Ben K");

    await user.click(screen.getAllByRole("button", { name: "Unblock" })[0]);
    await waitFor(() => expect(unblockUser).toHaveBeenCalledWith(2));
    await waitFor(() => expect(screen.queryByText("Ben K")).toBeNull());
    expect(screen.getByText("cara")).toBeInTheDocument();
  });

  it("keeps the person listed when unblocking fails", async () => {
    unblockUser.mockRejectedValue(new Error("nope"));
    const user = userEvent.setup();
    render(<BlockedUsers />);
    await screen.findByText("Ben K");

    await user.click(screen.getAllByRole("button", { name: "Unblock" })[0]);
    expect(await screen.findByText("Could not unblock this person.")).toBeInTheDocument();
    expect(screen.getByText("Ben K")).toBeInTheDocument();
  });
});