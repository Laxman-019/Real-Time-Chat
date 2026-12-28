const key = (userId) => `chat:drafts:${userId}`;

// Drafts live in localStorage, one entry per signed-in user: { [roomId]: "text" }
export function loadDrafts(userId) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key(userId)) || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const clean = {};
    for (const [roomId, text] of Object.entries(parsed)) {
      if (typeof text === "string" && text.trim()) clean[roomId] = text;
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveDrafts(userId, drafts) {
  try {
    if (Object.keys(drafts).length === 0) localStorage.removeItem(key(userId));
    else localStorage.setItem(key(userId), JSON.stringify(drafts));
  } catch {
    /* storage unavailable: drafts just won't survive a reload */
  }
}

// Returns a new drafts object with this room's draft set, or removed when it is blank
export function withDraft(drafts, roomId, text) {
  const next = { ...drafts };
  if (text.trim()) next[roomId] = text;
  else delete next[roomId];
  return next;
}