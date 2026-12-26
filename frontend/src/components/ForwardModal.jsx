import { useState } from "react";
import { forwardMessage } from "../api/chat";
import { attachmentLabel } from "../utils/media";
import Avatar from "./Avatar";
import { roomAvatarUrl } from "../utils/rooms";

const MAX_TARGETS = 5;   

const getError = (err) =>
  err.response?.data?.detail ||
  Object.values(err.response?.data || {}).flat().join(" ") ||
  "Something went wrong. Try again.";

export default function ForwardModal({ message, rooms, myId, onClose, onDone }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const q = query.trim().toLowerCase();
  const visible = q
    ? rooms.filter((r) => (r.display_name || "").toLowerCase().includes(q))
    : rooms;

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_TARGETS) next.add(id);
      return next;
    });

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await forwardMessage(message.id, [...selected]);
      onDone(selected.size);
    } catch (err) {
      setError(getError(err));
      setBusy(false);
    }
  };

  const preview =
    message.text || attachmentLabel(message.attachment_type, message.attachment_name);

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4"
      onClick={onClose}
    >
      <div
        className="bg-gray-800 w-full max-w-md rounded-xl max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-gray-700">
          <h2 className="font-semibold text-lg">Forward message</h2>
          <p className="mt-1 text-sm text-gray-400 truncate border-l-4 border-blue-500 pl-2">
            {preview}
          </p>
        </div>

        <div className="p-3">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats"
            className="w-full p-2 rounded bg-gray-700 text-sm outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {error && <p className="px-4 pb-2 text-red-400 text-sm">{error}</p>}

        <div className="flex-1 overflow-y-auto">
          {visible.length === 0 && (
            <p className="px-4 py-3 text-sm text-gray-400">No chats found.</p>
          )}
          {visible.map((r) => (
            <label key={r.id} className="flex items-center gap-3 px-4 py-2 cursor-pointer hover:bg-gray-700">
              <input
                type="checkbox"
                checked={selected.has(r.id)}
                onChange={() => toggle(r.id)}
              />
              <Avatar name={r.display_name || "?"} src={roomAvatarUrl(r, myId)} size="w-9 h-9" />
              <span className="truncate">{r.display_name}</span>
            </label>
          ))}
        </div>

        <div className="p-3 border-t border-gray-700 flex items-center gap-2">
          <span className="text-xs text-gray-400">
            {selected.size}/{MAX_TARGETS} selected
          </span>
          <button
            onClick={onClose}
            className="ml-auto px-3 py-2 rounded bg-gray-700 hover:bg-gray-600 text-sm"
          >
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={busy || selected.size === 0}
            className="px-4 py-2 rounded bg-blue-600 hover:bg-blue-700 text-sm font-semibold disabled:opacity-50"
          >
            {busy ? "Sending..." : "Forward"}
          </button>
        </div>
      </div>
    </div>
  );
}