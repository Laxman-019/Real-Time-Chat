const KEY = "chat:theme";   // keep in sync with the inline script in index.html

export const THEMES = ["dark", "light", "system"];

export function getThemePreference() {
  try {
    const stored = localStorage.getItem(KEY);
    return THEMES.includes(stored) ? stored : "dark";
  } catch {
    return "dark";
  }
}

export function resolveTheme(preference, prefersLight) {
  if (preference === "system") return prefersLight ? "light" : "dark";
  return preference === "light" ? "light" : "dark";
}

const queryLight = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: light)")
    : null;

export function applyTheme(preference = getThemePreference()) {
  const theme = resolveTheme(preference, Boolean(queryLight()?.matches));
  document.documentElement.dataset.theme = theme;
  return theme;
}

export function setThemePreference(preference) {
  if (!THEMES.includes(preference)) return;
  try {
    localStorage.setItem(KEY, preference);
  } catch {
    /* storage unavailable: the choice applies until the page is reloaded */
  }
  applyTheme(preference);
}

// Follows the operating system while the preference is "system", and follows
// changes made in another tab. Returns a function that stops watching.
export function watchTheme() {
  if (typeof window === "undefined") return () => {};

  const onStorage = (e) => {
    if (e.key === null || e.key === KEY) applyTheme();
  };
  window.addEventListener("storage", onStorage);

  const query = queryLight();
  const onSystemChange = () => {
    if (getThemePreference() === "system") applyTheme("system");
  };
  query?.addEventListener("change", onSystemChange);

  return () => {
    window.removeEventListener("storage", onStorage);
    query?.removeEventListener("change", onSystemChange);
  };
}