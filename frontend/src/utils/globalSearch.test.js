import { describe, expect, it } from "vitest";
import { groupByRoom, resultText, snippet } from "./globalSearch";

const msg = (id, room, extra = {}) => ({
  id,
  room,
  text: `message ${id}`,
  attachment_name: "",
  ...extra,
});

describe("groupByRoom", () => {
  it("groups by chat, ordering chats by their newest match and keeping message order", () => {
    // results arrive newest first: 9 (room 2), 8 (room 1), 7 (room 2), 6 (room 1)
    const groups = groupByRoom([msg(9, 2), msg(8, 1), msg(7, 2), msg(6, 1)]);
    expect(groups.map((g) => g.roomId)).toEqual([2, 1]);
    expect(groups[0].messages.map((m) => m.id)).toEqual([9, 7]);
    expect(groups[1].messages.map((m) => m.id)).toEqual([8, 6]);
  });

  it("returns nothing for no results", () => {
    expect(groupByRoom([])).toEqual([]);
  });
});

describe("resultText", () => {
  it("prefers the message text when it contains the match", () => {
    const m = msg(1, 1, { text: "Pizza night", attachment_name: "pizza.pdf" });
    expect(resultText(m, "pizza")).toBe("Pizza night");
  });

  it("falls back to the file name when only the name matches", () => {
    const m = msg(1, 1, { text: "see attached", attachment_name: "menu-pizza.pdf" });
    expect(resultText(m, "pizza")).toBe("menu-pizza.pdf");
  });

  it("falls back to whatever text exists, and tolerates missing fields", () => {
    expect(resultText(msg(1, 1, { text: "hello" }), "zzz")).toBe("hello");
    expect(resultText({ id: 1, room: 1 }, "zzz")).toBe("");
  });
});

describe("snippet", () => {
  it("returns short text unchanged and collapses whitespace", () => {
    expect(snippet("Pizza night", "pizza")).toBe("Pizza night");
    expect(snippet("  pizza \n\n  night ", "pizza")).toBe("pizza night");
  });

  it("starts near a match that sits deep inside a long message", () => {
    const text = `${"x".repeat(100)} needle ${"y".repeat(100)}`;
    const out = snippet(text, "needle");
    expect(out.startsWith("…")).toBe(true);
    expect(out).toContain("needle");
  });

  it("marks a cut at the end", () => {
    const out = snippet(`pizza ${"z".repeat(300)}`, "pizza");
    expect(out.startsWith("pizza")).toBe(true);
    expect(out.endsWith("…")).toBe(true);
    expect(out.length).toBeLessThanOrEqual(161);
  });

  it("starts from the beginning when there is no match, and handles empty input", () => {
    expect(snippet("hello world", "zzz")).toBe("hello world");
    expect(snippet("", "pizza")).toBe("");
    expect(snippet(undefined, "pizza")).toBe("");
  });
});