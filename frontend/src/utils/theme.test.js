import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyTheme, getThemePreference, resolveTheme, setThemePreference, watchTheme,
} from "./theme";

const KEY = "chat:theme";

// jsdom has no matchMedia, so tests install a controllable one
function mockSystemTheme(prefersLight) {
  const listeners = new Set();
  const query = {
    matches: prefersLight,
    addEventListener: (_type, fn) => listeners.add(fn),
    removeEventListener: (_type, fn) => listeners.delete(fn),
  };
  window.matchMedia = vi.fn(() => query);
  return { query, listeners, fire: () => listeners.forEach((fn) => fn()) };
}

describe("theme", () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    delete window.matchMedia;
  });

  it("defaults to dark and ignores invalid stored values", () => {
    expect(getThemePreference()).toBe("dark");
    localStorage.setItem(KEY, "purple");
    expect(getThemePreference()).toBe("dark");
  });

  it("resolves 'system' from the operating system preference", () => {
    expect(resolveTheme("dark", true)).toBe("dark");
    expect(resolveTheme("light", false)).toBe("light");
    expect(resolveTheme("system", true)).toBe("light");
    expect(resolveTheme("system", false)).toBe("dark");
  });

  it("applies the theme to the document and saves the choice", () => {
    setThemePreference("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem(KEY)).toBe("light");

    setThemePreference("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("ignores unknown preferences", () => {
    setThemePreference("light");
    setThemePreference("neon");
    expect(localStorage.getItem(KEY)).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("falls back to dark for 'system' when the browser can't tell", () => {
    expect(applyTheme("system")).toBe("dark");
  });

  it("uses the system theme when the preference is 'system'", () => {
    mockSystemTheme(true);
    localStorage.setItem(KEY, "system");
    expect(applyTheme()).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("follows the operating system only while the preference is 'system'", () => {
    const system = mockSystemTheme(false);
    localStorage.setItem(KEY, "system");
    applyTheme();
    const stop = watchTheme();

    system.query.matches = true;
    system.fire();
    expect(document.documentElement.dataset.theme).toBe("light");

    setThemePreference("dark");
    system.query.matches = false;
    system.query.matches = true;
    system.fire();
    expect(document.documentElement.dataset.theme).toBe("dark");   // a fixed choice wins

    stop();
    expect(system.listeners.size).toBe(0);
  });

  it("follows a theme change made in another tab", () => {
    const stop = watchTheme();
    localStorage.setItem(KEY, "light");
    window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
    expect(document.documentElement.dataset.theme).toBe("light");

    localStorage.setItem("something-else", "x");
    window.dispatchEvent(new StorageEvent("storage", { key: "something-else" }));
    expect(document.documentElement.dataset.theme).toBe("light");   // unrelated keys are ignored
    stop();
  });
});