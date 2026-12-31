import { describe, expect, it } from "vitest";
import {
  addStar, filterStars, removeStarById, removeStarsOfRoom, replaceStarMessage, starredIdSet,
} from "./stars";

const star = (id, room = 1, extra = {}) => ({
  starred_at: "2026-12-20T10:00:00Z",
  message: {
    id,
    room,
    text: `message ${id}`,
    attachment_name: "",
    sender: { id: 2, username: "anna", display_name: "" },
    ...extra,
  },
});

describe("starredIdSet", () => {
  it("collects the ids of the starred messages", () => {
    expect(starredIdSet([star(1), star(5)])).toEqual(new Set([1, 5]));
    expect(starredIdSet([])).toEqual(new Set());
  });
});

describe("addStar", () => {
  it("puts a new star first without touching the original list", () => {
    const stars = [star(1)];
    const next = addStar(stars, star(2).message, "2026-12-21T10:00:00Z");
    expect(next.map((s) => s.message.id)).toEqual([2, 1]);
    expect(next[0].starred_at).toBe("2026-12-21T10:00:00Z");
    expect(stars).toHaveLength(1);
  });

  it("returns the same array when the message is already starred", () => {
    const stars = [star(1)];
    expect(addStar(stars, star(1).message)).toBe(stars);
  });
});

describe("removing and replacing", () => {
  it("removes one star by message id", () => {
    expect(removeStarById([star(1), star(2)], 1).map((s) => s.message.id)).toEqual([2]);
  });

  it("removes every star of a chat I left", () => {
    const stars = [star(1, 10), star(2, 20), star(3, 10)];
    expect(removeStarsOfRoom(stars, 10).map((s) => s.message.id)).toEqual([2]);
  });

  it("shows the edited text but keeps the star", () => {
    const stars = [star(1), star(2)];
    const edited = { ...star(2).message, text: "fixed" };
    const next = replaceStarMessage(stars, edited);
    expect(next[1].message.text).toBe("fixed");
    expect(next[1].starred_at).toBe("2026-12-20T10:00:00Z");
    expect(next[0]).toBe(stars[0]);
  });
});

describe("filterStars", () => {
  const roomName = (id) => ({ 1: "Project Team", 2: "Mum" }[id]);
  const stars = [
    star(1, 1, { text: "Lunch at 1pm" }),
    star(2, 2, { text: "", attachment_name: "invoice.pdf" }),
    star(3, 1, { text: "Ship it", sender: { id: 3, username: "ben", display_name: "Benedict" } }),
  ];

  it("returns the same list for a blank search", () => {
    expect(filterStars(stars, "   ", roomName)).toBe(stars);
  });

  it("matches message text, file names, sender names and chat names, ignoring case", () => {
    const ids = (query) => filterStars(stars, query, roomName).map((s) => s.message.id);
    expect(ids("LUNCH")).toEqual([1]);
    expect(ids("invoice")).toEqual([2]);
    expect(ids("benedict")).toEqual([3]);
    expect(ids("project")).toEqual([1, 3]);
    expect(ids("mum")).toEqual([2]);
    expect(ids("zzz")).toEqual([]);
  });
});