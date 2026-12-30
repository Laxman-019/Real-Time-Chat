// Copies each message's pin state from the chat's current pinned list.
// Returns the same array when nothing changed, so React can skip a re-render.
export function applyPins(messages, pins) {
  const pinnedAt = new Map(pins.map((p) => [p.id, p.pinned_at]));
  let changed = false;

  const next = messages.map((m) => {
    const value = pinnedAt.get(m.id) ?? null;
    if ((m.pinned_at ?? null) === value) return m;
    changed = true;
    return { ...m, pinned_at: value };
  });

  return changed ? next : messages;
}