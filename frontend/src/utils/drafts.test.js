import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadDrafts, saveDrafts, withDraft } from "./drafts";

describe("drafts storage", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("saves and loads drafts per user", () => {
    saveDrafts(1, { 5: "hello" });
    expect(loadDrafts(1)).toEqual({ 5: "hello" });
    expect(loadDrafts(2)).toEqual({});
  });

  it("removes the stored entry when no drafts are left", () => {
    saveDrafts(1, { 5: "hello" });
    saveDrafts(1, {});
    expect(localStorage.getItem("chat:drafts:1")).toBeNull();
  });

  it("ignores corrupt data", () => {
    localStorage.setItem("chat:drafts:1", "not json");
    expect(loadDrafts(1)).toEqual({});

    localStorage.setItem("chat:drafts:1", JSON.stringify(["a", "b"]));
    expect(loadDrafts(1)).toEqual({});
  });

  it("drops blank and non-text entries", () => {
    localStorage.setItem("chat:drafts:1", JSON.stringify({ 1: "ok", 2: "   ", 3: 5 }));
    expect(loadDrafts(1)).toEqual({ 1: "ok" });
  });

  it("survives unavailable storage", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });
    expect(() => saveDrafts(1, { 2: "x" })).not.toThrow();

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(loadDrafts(1)).toEqual({});
  });
});

describe("withDraft", () => {
  const base = { 1: "a" };

  it("adds and replaces a draft without changing the original", () => {
    expect(withDraft(base, 2, "b")).toEqual({ 1: "a", 2: "b" });
    expect(withDraft(base, 1, "new")).toEqual({ 1: "new" });
    expect(base).toEqual({ 1: "a" });
  });

  it("removes the draft when the text is blank", () => {
    expect(withDraft(base, 1, "")).toEqual({});
    expect(withDraft(base, 1, "   ")).toEqual({});
  });
});