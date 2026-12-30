import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import PinnedBanner from "./PinnedBanner";

const pin = (id, text, extra = {}) => ({
  id,
  text,
  attachment_type: "",
  attachment_name: "",
  pinned_at: "2026-12-20T10:00:00Z",
  sender: { id: 2, username: "anna", display_name: "" },
  ...extra,
});

function setup(pins) {
  const handlers = { onJump: vi.fn(), onUnpin: vi.fn() };
  const view = render(<PinnedBanner pins={pins} {...handlers} />);
  return { ...handlers, ...view };
}

describe("PinnedBanner", () => {
  it("renders nothing when there are no pins", () => {
    const { container } = setup([]);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the sender and text of a single pin without a counter", () => {
    setup([pin(1, "lunch at 1")]);
    expect(screen.getByText("Pinned message")).toBeInTheDocument();
    expect(screen.getByText("anna: lunch at 1")).toBeInTheDocument();
  });

  it("prefers the sender's display name", () => {
    setup([pin(1, "hi", { sender: { id: 2, username: "anna", display_name: "Anna K" } })]);
    expect(screen.getByText("Anna K: hi")).toBeInTheDocument();
  });

  it("describes a pinned attachment", () => {
    setup([pin(1, "", { attachment_type: "audio/webm" })]);
    expect(screen.getByText("anna: 🎤 Voice message")).toBeInTheDocument();
  });

  it("jumps to the pin and cycles through several pins", async () => {
    const user = userEvent.setup();
    const { onJump } = setup([pin(3, "third"), pin(2, "second"), pin(1, "first")]);
    expect(screen.getByText("Pinned message 1 of 3")).toBeInTheDocument();
    expect(screen.getByText("anna: third")).toBeInTheDocument();

    const open = screen.getByRole("button", { name: "Go to pinned message" });
    await user.click(open);
    expect(onJump).toHaveBeenLastCalledWith(3);
    expect(screen.getByText("Pinned message 2 of 3")).toBeInTheDocument();
    expect(screen.getByText("anna: second")).toBeInTheDocument();

    await user.click(open);
    expect(onJump).toHaveBeenLastCalledWith(2);
    await user.click(open);
    expect(onJump).toHaveBeenLastCalledWith(1);
    expect(screen.getByText("Pinned message 1 of 3")).toBeInTheDocument();   // back to the start
  });

  it("unpins the message that is showing", async () => {
    const user = userEvent.setup();
    const first = pin(2, "second");
    const { onUnpin } = setup([pin(3, "third"), first]);

    await user.click(screen.getByRole("button", { name: "Go to pinned message" }));   // now on pin 2
    await user.click(screen.getByRole("button", { name: "Remove pin" }));
    expect(onUnpin).toHaveBeenCalledWith(first);
  });

  it("copes with the list shrinking while a later pin is showing", async () => {
    const user = userEvent.setup();
    const { rerender, onJump, onUnpin } = setup([pin(3, "third"), pin(2, "second"), pin(1, "first")]);
    const open = screen.getByRole("button", { name: "Go to pinned message" });
    await user.click(open);
    await user.click(open);   // the banner now points at the third pin

    rerender(<PinnedBanner pins={[pin(9, "only one")]} onJump={onJump} onUnpin={onUnpin} />);
    expect(screen.getByText("anna: only one")).toBeInTheDocument();
    expect(screen.getByText("Pinned message")).toBeInTheDocument();
  });
});