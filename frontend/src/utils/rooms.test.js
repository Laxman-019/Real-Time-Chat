import { describe, expect, it } from "vitest";
import { isRoomOnline } from "./rooms";

const privateRoom = { is_group: false, members: [{ id: 1 }, { id: 2 }] };

describe("isRoomOnline", () => {
  it("is true when the other person is online", () => {
    expect(isRoomOnline(privateRoom, 1, new Set([2]))).toBe(true);
  });

  it("is false when the other person is offline", () => {
    expect(isRoomOnline(privateRoom, 1, new Set())).toBe(false);
  });

  it("ignores my own presence", () => {
    expect(isRoomOnline(privateRoom, 1, new Set([1]))).toBe(false);
  });

  it("is never true for group chats", () => {
    const group = { is_group: true, members: [{ id: 1 }, { id: 2 }, { id: 3 }] };
    expect(isRoomOnline(group, 1, new Set([2, 3]))).toBe(false);
  });
});