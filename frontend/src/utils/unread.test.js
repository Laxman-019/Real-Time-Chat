import { describe, expect, it } from "vitest";
import { countUnread, firstUnreadId, reachesReadPosition } from "./unread";

const msg = (id, senderId, extra = {}) => ({
  id,
  sender: { id: senderId },
  is_deleted: false,
  is_system: false,
  ...extra,
});

// I am user 1. Message 4 was deleted, message 5 is a system message.
const history = [
  msg(1, 2),
  msg(2, 1),
  msg(3, 2),
  msg(4, 2, { is_deleted: true }),
  msg(5, 2, { is_system: true }),
  msg(6, 2),
];

describe("firstUnreadId", () => {
  it("finds the first message from someone else after my read position", () => {
    expect(firstUnreadId(history, 1, 1)).toBe(3);   // message 2 is mine
  });

  it("skips deleted and system messages", () => {
    expect(firstUnreadId(history, 3, 1)).toBe(6);
  });

  it("is null when everything is read or the position is unknown", () => {
    expect(firstUnreadId(history, 6, 1)).toBeNull();
    expect(firstUnreadId(history, null, 1)).toBeNull();
    expect(firstUnreadId([], 0, 1)).toBeNull();
  });
});

describe("countUnread", () => {
  it("counts only other people's visible messages", () => {
    expect(countUnread(history, 0, 1)).toBe(3);   // 1, 3 and 6
    expect(countUnread(history, 1, 1)).toBe(2);   // 3 and 6
    expect(countUnread(history, 6, 1)).toBe(0);
  });

  it("is zero when the position is unknown", () => {
    expect(countUnread(history, null, 1)).toBe(0);
  });
});

describe("reachesReadPosition", () => {
  it("is true when the whole history is loaded", () => {
    expect(reachesReadPosition([msg(10, 2)], 5, false)).toBe(true);
  });

  it("is false when older pages exist and nothing loaded reaches the read position", () => {
    expect(reachesReadPosition([msg(10, 2), msg(11, 2)], 5, true)).toBe(false);
  });

  it("is true when a loaded message is at or before the read position", () => {
    expect(reachesReadPosition([msg(4, 2), msg(10, 2)], 5, true)).toBe(true);
    expect(reachesReadPosition([msg(5, 2), msg(10, 2)], 5, true)).toBe(true);
  });

  it("is false when the position is unknown", () => {
    expect(reachesReadPosition([msg(1, 2)], null, false)).toBe(false);
  });
});