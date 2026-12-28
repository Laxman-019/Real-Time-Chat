const isUnreadFromOthers = (m, baseline, myId) =>
  m.id > baseline && m.sender.id !== myId && !m.is_deleted && !m.is_system;

// First message I haven't read yet. `messages` must be sorted oldest to newest.
export function firstUnreadId(messages, baseline, myId) {
  if (baseline == null) return null;
  const found = messages.find((m) => isUnreadFromOthers(m, baseline, myId));
  return found ? found.id : null;
}

export function countUnread(messages, baseline, myId) {
  if (baseline == null) return 0;
  return messages.filter((m) => isUnreadFromOthers(m, baseline, myId)).length;
}

// True when the loaded messages reach back to my read position, so the first
// unread message is known to be among them (or the whole history is loaded)
export function reachesReadPosition(messages, baseline, hasMore) {
  if (baseline == null) return false;
  if (!hasMore) return true;
  return messages.some((m) => m.id <= baseline);
}