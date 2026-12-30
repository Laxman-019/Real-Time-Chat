import { describe, expect, it } from "vitest";
import { applyPins } from "./pins";

const msg = (id, pinned_at = null) => ({ id, text: `m${id}`, pinned_at });

describe("applyPins", () => {
  it("marks pinned messages and clears the rest", () => {
    const messages = [msg(1, "2026-12-20T10:00:00Z"), msg(2), msg(3)];
    const pins = [{ id: 3, pinned_at: "2026-12-21T10:00:00Z" }];

    const result = applyPins(messages, pins);
    expect(result.map((m) => m.pinned_at)).toEqual([null, null, "2026-12-21T10:00:00Z"]);
  });

  it("returns the same array when nothing changed", () => {
    const messages = [msg(1, "2026-12-20T10:00:00Z"), msg(2)];
    const pins = [{ id: 1, pinned_at: "2026-12-20T10:00:00Z" }];
    expect(applyPins(messages, pins)).toBe(messages);
  });

  it("does not modify the messages it was given", () => {
    const messages = [msg(1)];
    applyPins(messages, [{ id: 1, pinned_at: "2026-12-20T10:00:00Z" }]);
    expect(messages[0].pinned_at).toBeNull();
  });

  it("clears every pin when the list is empty and tolerates unknown ids", () => {
    const messages = [msg(1, "2026-12-20T10:00:00Z")];
    expect(applyPins(messages, [])[0].pinned_at).toBeNull();
    expect(applyPins(messages, [{ id: 99, pinned_at: "x" }])[0].pinned_at).toBeNull();
  });

  it("treats a missing pinned_at as unpinned", () => {
    const messages = [{ id: 1, text: "old payload" }];
    expect(applyPins(messages, [])).toBe(messages);
  });
});