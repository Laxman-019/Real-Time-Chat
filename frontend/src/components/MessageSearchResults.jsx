import { useEffect, useState } from "react";
import { searchAllMessages } from "../api/chat";
import { dayLabel } from "../utils/dates";
import { groupByRoom, resultText, snippet } from "../utils/globalSearch";
import Highlight from "./Highlight";

const MIN_QUERY = 2;       // keep in sync with MIN_QUERY in backend/chat/views_search.py
const DEBOUNCE_MS = 300;

export default function MessageSearchResults({ query, rooms, myId, onOpen }) {
  const q = query.trim();
  const [result, setResult] = useState(null);   // { q, messages, hasMore } or { q, failed: true }

  useEffect(() => {
    if (q.length < MIN_QUERY) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchAllMessages(q)
        .then((data) => {
          if (!cancelled) setResult({ q, messages: data.results, hasMore: data.has_more });
        })
        .catch(() => {
          if (!cancelled) setResult({ q, failed: true });
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q]);

  if (q.length < MIN_QUERY) return null;

  // Results of an older query are never shown for a newer one
  const current = result && result.q === q ? result : null;
  const groups = current && !current.failed ? groupByRoom(current.messages) : [];

  return (
    <section aria-label="Message results" className="border-t border-gray-800">
      <h3 className="px-4 pt-3 pb-1 text-xs uppercase text-gray-400">Messages</h3>

      {!current && <p className="px-4 py-2 text-sm text-gray-400">Searching messages...</p>}
      {current?.failed && (
        <p role="alert" className="px-4 py-2 text-sm text-red-400">
          Could not search messages.
        </p>
      )}
      {current && !current.failed && groups.length === 0 && (
        <p className="px-4 py-2 text-sm text-gray-400">No messages found.</p>
      )}

      {groups.map((group) => {
        const room = rooms.find((r) => r.id === group.roomId);
        return (
          <div key={group.roomId}>
            <p className="px-4 pt-2 text-xs font-semibold text-blue-300 truncate">
              {room?.display_name || "Chat"}
              {room?.archived_at && (
                <span className="ml-2 text-[10px] uppercase text-gray-500">Archived</span>
              )}
            </p>
            {group.messages.map((message) => {
              const sender =
                message.sender.id === myId
                  ? "You"
                  : message.sender.display_name || message.sender.username;
              return (
                <button
                  key={message.id}
                  type="button"
                  onClick={() => onOpen(message)}
                  className="w-full text-left px-4 py-2 hover:bg-gray-800"
                >
                  <span className="block text-xs text-gray-400">
                    {sender} · {dayLabel(message.timestamp)}
                  </span>
                  <span className="block text-sm truncate">
                    <Highlight text={snippet(resultText(message, q), q)} query={q} />
                  </span>
                </button>
              );
            })}
          </div>
        );
      })}

      {current && !current.failed && current.hasMore && (
        <p className="px-4 py-2 text-xs text-gray-500">
          Showing the newest matches. Type more to narrow it down.
        </p>
      )}
    </section>
  );
}