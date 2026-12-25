import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { searchMessages } from "../api/chat";
import ChatSearch from "./ChatSearch";

vi.mock("../api/chat", () => ({ searchMessages: vi.fn() }));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const hit = {
  id: 7,
  text: "Pizza tonight?",
  timestamp: new Date().toISOString(),
  sender: { id: 2, username: "anna" },
};

describe("ChatSearch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    searchMessages.mockResolvedValue({ results: [hit] });
  });

  it("searches after two letters and highlights the match", async () => {
    const user = userEvent.setup();
    const { container } = render(<ChatSearch roomId={1} onPick={vi.fn()} onClose={vi.fn()} />);

    await user.type(screen.getByPlaceholderText("Search in this chat"), "pi");
    await waitFor(() => expect(searchMessages).toHaveBeenCalledWith(1, "pi"));

    expect(await screen.findByText(/anna/)).toBeInTheDocument();
    expect(container.querySelector("mark")).toHaveTextContent("Pi");
  });

  it("does not search for a single character", async () => {
    const user = userEvent.setup();
    render(<ChatSearch roomId={1} onPick={vi.fn()} onClose={vi.fn()} />);

    await user.type(screen.getByPlaceholderText("Search in this chat"), "p");
    await sleep(450);   // longer than the 300 ms debounce
    expect(searchMessages).not.toHaveBeenCalled();
  });

  it("reports when nothing was found", async () => {
    searchMessages.mockResolvedValue({ results: [] });
    const user = userEvent.setup();
    render(<ChatSearch roomId={1} onPick={vi.fn()} onClose={vi.fn()} />);

    await user.type(screen.getByPlaceholderText("Search in this chat"), "zz");
    expect(await screen.findByText("No messages found.")).toBeInTheDocument();
  });

  it("picks a result", async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<ChatSearch roomId={1} onPick={onPick} onClose={vi.fn()} />);

    await user.type(screen.getByPlaceholderText("Search in this chat"), "pi");
    await user.click(await screen.findByText(/anna/));
    expect(onPick).toHaveBeenCalledWith(7);
  });

  it("closes on Escape", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ChatSearch roomId={1} onPick={vi.fn()} onClose={onClose} />);

    await user.type(screen.getByPlaceholderText("Search in this chat"), "{Escape}");
    expect(onClose).toHaveBeenCalled();
  });
});