import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Avatar from "./Avatar";

describe("Avatar", () => {
  it("shows the first letter when there is no photo", () => {
    const { container } = render(<Avatar name="anna" />);
    expect(screen.getByText("A")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it("falls back to a question mark for an empty name", () => {
    render(<Avatar name="" />);
    expect(screen.getByText("?")).toBeInTheDocument();
  });

  it("shows the photo from a server path", () => {
    const { container } = render(<Avatar name="anna" src="/media/avatars/a.png" />);
    expect(container.querySelector("img").getAttribute("src")).toMatch(/\/media\/avatars\/a\.png$/);
  });

  it("leaves absolute and blob URLs alone", () => {
    const { container, rerender } = render(<Avatar name="a" src="blob:http://localhost/xyz" />);
    expect(container.querySelector("img").getAttribute("src")).toBe("blob:http://localhost/xyz");

    rerender(<Avatar name="a" src="https://cdn.example.com/a.png" />);
    expect(container.querySelector("img").getAttribute("src")).toBe("https://cdn.example.com/a.png");
  });

  it("falls back to the letter when the photo fails to load", () => {
    const { container } = render(<Avatar name="anna" src="/media/avatars/missing.png" />);
    fireEvent.error(container.querySelector("img"));
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("A")).toBeInTheDocument();
  });

  it("shows the online dot", () => {
    const { container } = render(<Avatar name="anna" online />);
    expect(container.querySelector(".bg-green-500")).not.toBeNull();
  });
});