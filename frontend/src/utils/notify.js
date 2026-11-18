const MUTE_KEY = "chat:muted";

export function isMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setMuted(value) {
  try {
    localStorage.setItem(MUTE_KEY, value ? "1" : "0");
  } catch {
    /* storage unavailable: preference just won't persist */
  }
}

// ---- Permission ----
export const notificationsSupported = () => typeof window !== "undefined" && "Notification" in window;

export const getPermission = () =>
  notificationsSupported() ? Notification.permission : "unsupported";

// Must be called from a click handler, or browsers ignore it
export async function askPermission() {
  if (!notificationsSupported()) return "unsupported";
  return Notification.requestPermission();
}

export function showNotification({ title, body, tag, onClick }) {
  if (!notificationsSupported() || Notification.permission !== "granted") return;
  try {
    const n = new Notification(title, { body, tag });   // same tag = replaces, doesn't stack
    n.onclick = () => {
      window.focus();
      onClick?.();
      n.close();
    };
  } catch {
    /* some mobile browsers throw here; they need a service worker */
  }
}

// ---- Sound (generated, so there is no audio file to ship) ----
let audioCtx = null;

function getCtx() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  return audioCtx;
}

// Browsers only allow audio after a user gesture, so call this from click/key handlers
export function unlockAudio() {
  const ctx = getCtx();
  if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
}

export function playPing() {
  if (!audioCtx || audioCtx.state !== "running") return;   // not unlocked yet: stay silent
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  osc.type = "sine";
  osc.frequency.setValueAtTime(880, now);
  osc.frequency.setValueAtTime(660, now + 0.12);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.15, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);

  osc.connect(gain).connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.3);
}