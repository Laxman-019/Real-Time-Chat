import { BASE_URL } from "../api/axios";

const ORIGIN = new URL(BASE_URL, window.location.origin).origin;


export const mediaUrl = (url) =>
  !url ? "" : /^https?:\/\//.test(url) ? url : `${ORIGIN}${url}`;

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