export function isRoomOnline(room, myId, onlineIds) {
  if (room.is_group) return false;
  const other = room.members.find((m) => m.id !== myId);
  return Boolean(other && onlineIds.has(other.id));
}