import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { searchAllMessages } from "../api/chat";
import MessageSearchResults from "./MessageSearchResults";

vi.mock("../api/chat", () => ({ searchAllMessages: vi.fn() }));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const SLOW = { timeout: 3000 };   // the search waits 300 ms before it asks the server

const rooms = [
  { id: 1, display_name: "Project Team", archived_at: null },
  { id: 2, display_name: "anna", archived_at: "2026-12-20T10:00:00Z" },
];

const hit = (id, room, text, extra = {}) => ({
  id,
  room,
  text,
  attachment_name: "",
  timestamp: new Date().toISOString(),
  sender: { id: 2, username: "anna", display_name: "" },
  ...extra,
});

function setup(query = "pizza", onOpen = vi.fn()) {
  const view = render(<MessageSearchResults query={query} rooms={rooms} myId={1} onOpen={onOpen} />);
  const again = (next) =>
    view.rerender(<MessageSearchResults query={next} rooms={rooms} myId={1} onOpen={onOpen} />);
  return { ...view, again, onOpen };
}

describe("MessageSearchResults", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    searchAllMessages.mockResolvedValue({ results: [], has_more: false });
  });

  it("renders nothing and asks nothing for a short query", async () => {
    const { container } = setup("p");
    await sleep(450);   // longer than the debounce
    expect(container).toBeEmptyDOMElement();
    expect(searchAllMessages).not.toHaveBeenCalled();
  });

  it("shows a searching state at once, then the results", async () => {
    searchAllMessages.mockResolvedValue({ results: [], has_more: false });
    setup("pizza");
    expect(screen.getByText("Searching messages...")).toBeInTheDocument();
    expect(await screen.findByText("No messages found.", {}, SLOW)).toBeInTheDocument();
  });

  it("searches with the trimmed text", async () => {
    setup("  pizza  ");
    await waitFor(() => expect(searchAllMessages).toHaveBeenCalledWith("pizza"), SLOW);
  });

  it("groups results by chat, tags archived chats and highlights the match", async () => {
    searchAllMessages.mockResolvedValue({
      results: [hit(3, 1, "Pizza night"), hit(2, 2, "pizza party"), hit(1, 1, "old pizza")],
      has_more: false,
    });
    const { container } = setup("pizza");

    expect(await screen.findByText("Project Team", {}, SLOW)).toBeInTheDocument();
    expect(screen.getByText("anna")).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(3);
    expect(screen.getAllByText("Archived")).toHaveLength(1);
    expect(container.querySelector("mark")).toHaveTextContent("Pizza");
  });

  it("calls my own messages 'You'", async () => {
    searchAllMessages.mockResolvedValue({
      results: [hit(1, 1, "pizza for me", { sender: { id: 1, username: "me", display_name: "" } })],
      has_more: false,
    });
    setup("pizza");
    expect(await screen.findByText(/^You ·/, {}, SLOW)).toBeInTheDocument();
  });

  it("opens the message that is clicked", async () => {
    const user = userEvent.setup();
    const target = hit(2, 2, "pizza party");
    searchAllMessages.mockResolvedValue({ results: [target], has_more: false });
    const { onOpen } = setup("pizza");

    // The highlight splits "pizza party" into separate elements, so click the visible
    // text; the click reaches the result button around it
    await user.click(await screen.findByText(/party/, {}, SLOW));
    expect(onOpen).toHaveBeenCalledWith(target);
  });

  it("shows a file name when that is what matched", async () => {
    searchAllMessages.mockResolvedValue({
      results: [hit(1, 1, "see attached", { attachment_name: "menu-pizza.pdf" })],
      has_more: false,
    });
    const { container } = setup("pizza");
    expect(await screen.findByText(/^Message results$|Messages/, {}, SLOW)).toBeInTheDocument();
    await waitFor(() => expect(container).toHaveTextContent("menu-pizza.pdf"), SLOW);
    expect(container.querySelector("mark")).toHaveTextContent("pizza");
  });

  it("explains when only the newest matches are shown", async () => {
    searchAllMessages.mockResolvedValue({ results: [hit(1, 1, "pizza")], has_more: true });
    setup("pizza");
    expect(await screen.findByText(/Showing the newest matches/, {}, SLOW)).toBeInTheDocument();
  });

  it("reports a failed search", async () => {
    searchAllMessages.mockRejectedValue(new Error("offline"));
    setup("pizza");
    expect(await screen.findByText("Could not search messages.", {}, SLOW)).toBeInTheDocument();
  });

  it("never shows the results of an old query for a new one", async () => {
    searchAllMessages
      .mockResolvedValueOnce({ results: [hit(1, 1, "pizza night")], has_more: false })
      .mockReturnValueOnce(new Promise(() => {}));   // the second search never finishes
    const { again } = setup("pizza");

    expect(await screen.findByText("Project Team", {}, SLOW)).toBeInTheDocument();

    again("pasta");
    expect(screen.getByText("Searching messages...")).toBeInTheDocument();
    expect(screen.queryByText("Project Team")).toBeNull();
  });
});