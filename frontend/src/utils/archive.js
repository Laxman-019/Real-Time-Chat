export const isArchived = (room) => Boolean(room.archived_at);

// Splits chats into the main list and the archive, and totals the archive's unread messages
export function partitionRooms(rooms) {
  const active = [];
  const archived = [];
  for (const room of rooms) {
    (isArchived(room) ? archived : active).push(room);
  }
  const archivedUnread = archived.reduce((sum, room) => sum + (room.unread_count || 0), 0);
  return { active, archived, archivedUnread };
}
