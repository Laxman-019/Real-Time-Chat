import { describe, expect, it } from "vitest";
import { isRoomOnline, otherMember, roomAvatarUrl } from "./rooms";

const privateRoom = {
  is_group: false,
  members: [{ id: 1 }, { id: 2, avatar_url: "/media/avatars/b.png" }],
};
const group = { is_group: true, members: [{ id: 1 }, { id: 2 }, { id: 3 }] };

describe("otherMember", () => {
  it("returns the other person in a private chat", () => {
    expect(otherMember(privateRoom, 1).id).toBe(2);
  });

  it("returns null for groups", () => {
    expect(otherMember(group, 1)).toBeNull();
  });
});

describe("roomAvatarUrl", () => {
  it("uses the other person's photo in private chats", () => {
    expect(roomAvatarUrl(privateRoom, 1)).toBe("/media/avatars/b.png");
  });

  it("is empty when there is no photo or the chat is a group", () => {
    expect(roomAvatarUrl(privateRoom, 2)).toBe("");
    expect(roomAvatarUrl(group, 1)).toBe("");
  });
});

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
    expect(isRoomOnline(group, 1, new Set([2, 3]))).toBe(false);
  });
});