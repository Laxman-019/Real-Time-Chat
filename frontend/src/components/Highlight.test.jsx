import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Highlight from "./Highlight";

const marks = (container) => [...container.querySelectorAll("mark")].map((m) => m.textContent);

describe("Highlight", () => {
  it("marks every match and keeps the original capitalisation", () => {
    const { container } = render(<p><Highlight text="Pizza and PIZZA and pasta" query="pizza" /></p>);
    expect(marks(container)).toEqual(["Pizza", "PIZZA"]);
    expect(container).toHaveTextContent("Pizza and PIZZA and pasta");
  });

  it("marks matches at the very start and end", () => {
    const { container } = render(<p><Highlight text="pi middle pi" query="pi" /></p>);
    expect(marks(container)).toEqual(["pi", "pi"]);
  });

  it("treats regular expression characters literally", () => {
    const { container } = render(
      <p><Highlight text="what? (really) a.c abc" query="(really)" /></p>
    );
    expect(marks(container)).toEqual(["(really)"]);

    const dots = render(<p><Highlight text="abc a.c" query="a.c" /></p>);
    expect(marks(dots.container)).toEqual(["a.c"]);   // not "abc"
  });

  it("returns the text unchanged for a blank query", () => {
    const { container } = render(<p><Highlight text="hello" query="   " /></p>);
    expect(marks(container)).toEqual([]);
    expect(container).toHaveTextContent("hello");
  });
});