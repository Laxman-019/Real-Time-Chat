import { useEffect, useState } from "react";
import { dayLabel } from "../utils/dates";
import { attachmentLabel } from "../utils/media";
import { filterStars } from "../utils/stars";

export default function StarredModal({ stars, rooms, myId, onClose, onOpen, onUnstar }) {
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const roomName = (roomId) => rooms.find((r) => r.id === roomId)?.display_name || "Chat";
  const visible = filterStars(stars, query, roomName);

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Starred messages"
        className="bg-gray-800 w-full max-w-md rounded-xl max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-gray-700 flex items-center justify-between">
          <h2 className="font-semibold text-lg">Starred messages</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="text-gray-400 hover:text-white text-xl"
          >
            ×
          </button>
        </div>

        {stars.length > 0 && (
          <div className="p-3">
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search starred messages"
              className="w-full p-2 rounded bg-gray-700 text-sm outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          {stars.length === 0 && (
            <p className="p-6 text-sm text-gray-400 text-center">
              No starred messages yet.
              <span className="block mt-1 text-gray-500">
                Hover a message and click ☆ to save it here. Only you can see your stars.
              </span>
            </p>
          )}

          {stars.length > 0 && visible.length === 0 && (
            <p className="p-6 text-sm text-gray-400 text-center">
              No starred messages match "{query.trim()}".
            </p>
          )}

          {visible.map((star) => {
            const { message } = star;
            const mine = message.sender.id === myId;
            const sender = mine ? "You" : message.sender.display_name || message.sender.username;
            const content =
              message.text || attachmentLabel(message.attachment_type, message.attachment_name);

            return (
              <div
                key={message.id}
                className="flex items-start gap-2 px-4 py-3 border-b border-gray-700/60 hover:bg-gray-700/40"
              >
                <button
                  type="button"
                  onClick={() => onOpen(star)}
                  className="flex-1 min-w-0 text-left"
                >
                  <span className="block text-xs text-gray-400">
                    {roomName(message.room)} · {sender} · {dayLabel(message.timestamp)}
                  </span>
                  <span className="block text-sm line-clamp-2 break-words">{content}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onUnstar(message)}
                  aria-label="Unstar message"
                  title="Unstar"
                  className="shrink-0 text-yellow-400 hover:text-yellow-300"
                >
                  ★
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}