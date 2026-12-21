import { BASE_URL } from "../api/axios";

const ORIGIN = new URL(BASE_URL, window.location.origin).origin;

export const mediaUrl = (url) =>
  !url ? "" : /^https?:\/\//.test(url) ? url : `${ORIGIN}${url}`;

// File picker types (voice messages come from the recorder, not the picker)
export const ALLOWED_TYPES = [
  "image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf",
];
export const MAX_BYTES = 5 * 1024 * 1024;

export function formatSize(bytes) {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(seconds || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

// One-line description of an attachment, for previews and quoted replies
export const attachmentLabel = (type, name) =>
  type?.startsWith("image/")
    ? "📷 Photo"
    : type?.startsWith("audio/")
    ? "🎤 Voice message"
    : `📎 ${name || "File"}`;