export const starredIdSet = (stars) => new Set(stars.map((s) => s.message.id));

// Puts a newly starred message at the top. Returns the same array if it is already there.
export function addStar(stars, message, starredAt = new Date().toISOString()) {
  if (stars.some((s) => s.message.id === message.id)) return stars;
  return [{ starred_at: starredAt, message }, ...stars];
}

export const removeStarById = (stars, messageId) =>
  stars.filter((s) => s.message.id !== messageId);

// A message was edited: keep the star, show the new text
export const replaceStarMessage = (stars, message) =>
  stars.map((s) => (s.message.id === message.id ? { ...s, message } : s));

// I left (or was removed from) a chat: its starred messages are no longer mine to see
export const removeStarsOfRoom = (stars, roomId) =>
  stars.filter((s) => s.message.room !== roomId);

// roomName is a function: room id -> name
export function filterStars(stars, query, roomName) {
  const q = query.trim().toLowerCase();
  if (!q) return stars;

  return stars.filter(({ message }) => {
    const content = (message.text || message.attachment_name || "").toLowerCase();
    const sender = (message.sender.display_name || message.sender.username || "").toLowerCase();
    const room = (roomName(message.room) || "").toLowerCase();
    return content.includes(q) || sender.includes(q) || room.includes(q);
  });
}