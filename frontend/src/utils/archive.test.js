import { describe, expect, it } from "vitest";
import { isArchived, partitionRooms } from "./archive";

const room = (id, extra = {}) => ({ id, unread_count: 0, archived_at: null, ...extra });

describe("partitionRooms", () => {
  it("splits active and archived chats and keeps their order", () => {
    const rooms = [
      room(1),
      room(2, { archived_at: "2026-12-20T10:00:00Z" }),
      room(3),
      room(4, { archived_at: "2026-12-21T10:00:00Z" }),
    ];
    const { active, archived } = partitionRooms(rooms);
    expect(active.map((r) => r.id)).toEqual([1, 3]);
    expect(archived.map((r) => r.id)).toEqual([2, 4]);
  });

  it("totals the unread messages of archived chats only", () => {
    const { archivedUnread } = partitionRooms([
      room(1, { unread_count: 9 }),
      room(2, { archived_at: "x", unread_count: 3 }),
      room(3, { archived_at: "x", unread_count: 4 }),
      room(4, { archived_at: "x" }),
    ]);
    expect(archivedUnread).toBe(7);
  });

  it("handles an empty list and rooms without the field", () => {
    expect(partitionRooms([])).toEqual({ active: [], archived: [], archivedUnread: 0 });
    expect(partitionRooms([{ id: 1 }]).active).toHaveLength(1);
  });
});

describe("isArchived", () => {
  it("is true only when archived_at is set", () => {
    expect(isArchived({ archived_at: "2026-12-20T10:00:00Z" })).toBe(true);
    expect(isArchived({ archived_at: null })).toBe(false);
    expect(isArchived({})).toBe(false);
  });
});