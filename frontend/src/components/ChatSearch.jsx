import { useEffect, useState } from "react";
import { searchMessages } from "../api/chat";
import { dayLabel } from "../utils/dates";

function Highlight({ text, query }) {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return parts.map((part, i) =>
    part.toLowerCase() === query.toLowerCase() ? (
      <mark key={i} className="bg-yellow-400/40 text-white rounded px-0.5">
        {part}
      </mark>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}

export default function ChatSearch({ roomId, onPick, onClose }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const q = query.trim();

  useEffect(() => {
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      searchMessages(roomId, q)
        .then((data) => {
          if (!cancelled) setResults(data.results);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, roomId]);

  const shown = q.length < 2 ? [] : results;

  return (
    <div className="border-b border-gray-700 bg-gray-900">
      <div className="p-3 flex items-center gap-2">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onClose()}
          placeholder="Search in this chat"
          className="flex-1 p-2 rounded bg-gray-800 text-sm outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          onClick={onClose}
          aria-label="Close search"
          className="text-gray-400 hover:text-white text-xl px-2"
        >
          ×
        </button>
      </div>

      {q.length >= 2 && (
        <div className="max-h-64 overflow-y-auto border-t border-gray-800">
          {searching && shown.length === 0 && (
            <p className="p-3 text-sm text-gray-400">Searching...</p>
          )}
          {!searching && shown.length === 0 && (
            <p className="p-3 text-sm text-gray-400">No messages found.</p>
          )}
          {shown.map((m) => (
            <button
              key={m.id}
              onClick={() => onPick(m.id)}
              className="w-full text-left px-4 py-2 hover:bg-gray-800 border-b border-gray-800"
            >
              <p className="text-xs text-gray-400">
                {m.sender.username} · {dayLabel(m.timestamp)}
              </p>
              <p className="text-sm truncate">
                <Highlight text={m.text} query={q} />
              </p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}