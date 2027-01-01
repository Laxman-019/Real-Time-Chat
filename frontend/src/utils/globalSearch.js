// Groups results (newest first) by chat. Chats appear in order of their newest match.
export function groupByRoom(messages) {
  const groups = [];
  const byRoom = new Map();

  for (const message of messages) {
    let group = byRoom.get(message.room);
    if (!group) {
      group = { roomId: message.room, messages: [] };
      byRoom.set(message.room, group);
      groups.push(group);
    }
    group.messages.push(message);
  }
  return groups;
}

// The text that actually contains the match: the message text, otherwise the file name
export function resultText(message, query) {
  const q = query.trim().toLowerCase();
  if ((message.text || "").toLowerCase().includes(q)) return message.text;
  if ((message.attachment_name || "").toLowerCase().includes(q)) return message.attachment_name;
  return message.text || message.attachment_name || "";
}

// A short excerpt around the first match, with "…" where text was cut
export function snippet(text, query, radius = 40, max = 160) {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  const index = clean.toLowerCase().indexOf(query.trim().toLowerCase());
  const start = index > radius ? index - radius : 0;
  const body = clean.slice(start, start + max);
  return (start > 0 ? "…" : "") + body + (start + max < clean.length ? "…" : "");
}