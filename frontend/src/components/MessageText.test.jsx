import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import MessageText from "./MessageText";

const anna = [{ id: 2, username: "anna" }];

describe("MessageText", () => {
  it("renders plain text when there are no mentions", () => {
    const { container } = render(<MessageText text="hello @anna" mentions={[]} myId={1} />);
    expect(container).toHaveTextContent("hello @anna");
    expect(container.querySelector("span")).toBeNull();
  });

  it("highlights only mentions the server confirmed", () => {
    render(<MessageText text="hi @anna and @bob" mentions={anna} myId={1} />);
    expect(screen.getByText("@anna")).toHaveClass("font-semibold");
    expect(screen.getByText(/and @bob/)).not.toHaveClass("font-semibold");
  });

  it("matches names case-insensitively", () => {
    render(<MessageText text="hey @ANNA" mentions={anna} myId={1} />);
    expect(screen.getByText("@ANNA")).toHaveClass("font-semibold");
  });

  it("highlights a mention of the current user differently", () => {
    render(<MessageText text="ping @anna" mentions={anna} myId={2} />);
    expect(screen.getByText("@anna")).toHaveClass("bg-yellow-400/30");
  });

  it("does not treat an email address as a mention", () => {
    const { container } = render(
      <MessageText text="mail me at x@anna.com" mentions={anna} myId={1} />
    );
    expect(container.querySelector(".font-semibold")).toBeNull();
  });

  it("prefers the longer username when two share a prefix", () => {
    const both = [
      { id: 2, username: "anna" },
      { id: 3, username: "anna_lee" },
    ];
    render(<MessageText text="hi @anna_lee" mentions={both} myId={1} />);
    expect(screen.getByText("@anna_lee")).toHaveClass("font-semibold");
  });
});