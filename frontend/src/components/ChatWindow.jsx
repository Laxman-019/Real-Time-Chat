import { useCallback, useEffect, useState } from "react";
import { fetchMessages } from "../api/chat";
import useChatSocket from "../hooks/useChatSocket";
import Avatar from "./Avatar";
import MessageBubble from "./MessageBubble";

export default function ChatWindow({ room, user, onBack, onNewMessage }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [text, setText] = useState("");


  const addMessages = useCallback((incoming) => {
    setMessages((prev) => {
      const byId = new Map(prev.map((m) => [m.id, m]));
      incoming.forEach((m) => byId.set(m.id, m));
      return [...byId.values()].sort((a, b) => a.id - b.id);
    });
  }, []);

  const handleEvent = useCallback(
    (event) => {
      if (event.type === "message") {
        addMessages([event.message]);
        onNewMessage(room.id, event.message);
      } else if (event.type === "error") {
        setError(event.detail);
      }
    },
    [addMessages, onNewMessage, room.id]
  );

  const { status, send } = useChatSocket(room.id, handleEvent);

  
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchMessages(room.id)
      .then((data) => !cancelled && addMessages(data.results))
      .catch(() => !cancelled && setError("Could not load messages."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [room.id, addMessages]);

  const submit = (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    if (send(trimmed)) {
      setText("");
      setError("");
    } else {
      setError("Not connected. Message not sent.");
    }
  };

  return (
    <div className="flex flex-col h-full">
   
      <div className="p-4 flex items-center gap-3 border-b border-gray-700">
        <button onClick={onBack} className="md:hidden text-xl pr-1" aria-label="Back">←</button>
        <Avatar name={room.display_name || "?"} />
        <div>
          <p className="font-semibold">{room.display_name}</p>
          {room.is_group && (
            <p className="text-xs text-gray-400">{room.members.length} members</p>
          )}
        </div>
      </div>

      {status !== "open" && (
        <div className="px-4 py-1 text-xs bg-yellow-600/30 text-yellow-300">
          {status === "failed" ? "Connection lost. Refresh the page." : "Connecting..."}
        </div>
      )}

    
      <div className="flex-1 overflow-y-auto p-4 space-y-2">
        {loading && <p className="text-gray-400 text-sm text-center">Loading messages...</p>}
        {!loading && messages.length === 0 && (
          <p className="text-gray-400 text-sm text-center">No messages yet. Say hello!</p>
        )}
        {messages.map((m) => (
          <MessageBubble
            key={m.id}
            message={m}
            isMine={m.sender.id === user.id}
            showSender={room.is_group}
          />
        ))}
      </div>

      {/* Input */}
      {error && <p className="px-4 text-red-400 text-sm">{error}</p>}
      <form onSubmit={submit} className="p-3 border-t border-gray-700 flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={status !== "open"}
          maxLength={2000}
          placeholder={status === "open" ? "Type a message" : "Connecting..."}
          className="flex-1 p-3 rounded-full bg-gray-700 outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
        />
        <button
          disabled={status !== "open" || !text.trim()}
          className="px-5 rounded-full bg-blue-600 hover:bg-blue-700 font-semibold disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </div>
  );
}