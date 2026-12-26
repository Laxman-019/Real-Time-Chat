export function otherMember(room, myId) {
  if (room.is_group) return null;
  return room.members.find((m) => m.id !== myId) || null;
}

export function isRoomOnline(room, myId, onlineIds) {
  const other = otherMember(room, myId);
  return Boolean(other && onlineIds.has(other.id));
}


export const roomAvatarUrl = (room, myId) => otherMember(room, myId)?.avatar_url || "";