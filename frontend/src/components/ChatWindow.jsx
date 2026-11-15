import {
  Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState,
} from "react";
import { fetchMessages } from "../api/chat";
import useChatSocket from "../hooks/useChatSocket";
import { dayKey, dayLabel } from "../utils/dates";
import Avatar from "./Avatar";
import MessageBubble from "./MessageBubble";

const NEAR_BOTTOM_PX = 120;
const TOP_TRIGGER_PX = 80;

export default function ChatWindow({ room, user, onBack, onNewMessage }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [unseen, setUnseen] = useState(0);

  const listRef = useRef(null);
  const inputRef = useRef(null);
  const pageRef = useRef(1);
  const nearBottomRef = useRef(true);
  const scrollActionRef = useRef(null);
  const prevPosRef = useRef({ height: 0, top: 0 });
  const loadingOlderRef = useRef(false);
  const hadDisconnectRef = useRef(false);

  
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
        const msg = event.message;
        if (msg.sender.id === user.id || nearBottomRef.current) {
          scrollActionRef.current = "bottom";
        } else {
          setUnseen((n) => n + 1);
        }
        addMessages([msg]);
        onNewMessage(room.id, msg);
      } else if (event.type === "error") {
        setError(event.detail);
      }
    },
    [addMessages, onNewMessage, room.id, user.id]
  );

  const { status, send } = useChatSocket(room.id, handleEvent);

 
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (scrollActionRef.current === "bottom") {
      el.scrollTop = el.scrollHeight;
      setUnseen(0);
    } else if (scrollActionRef.current === "preserve") {
      const { height, top } = prevPosRef.current;
      el.scrollTop = el.scrollHeight - height + top;
    }
    scrollActionRef.current = null;
  }, [messages]);


  useEffect(() => {
    let cancelled = false;
    pageRef.current = 1;
    fetchMessages(room.id, 1)
      .then((data) => {
        if (cancelled) return;
        scrollActionRef.current = "bottom";
        addMessages(data.results);
        setHasMore(Boolean(data.next));
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError("Could not load messages.");
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [room.id, addMessages]);

 
  const loadOlder = useCallback(async () => {
    const el = listRef.current;
    if (!el || loadingOlderRef.current || !hasMore) return;

    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const data = await fetchMessages(room.id, pageRef.current + 1);
      pageRef.current += 1;
      prevPosRef.current = { height: el.scrollHeight, top: el.scrollTop };
      scrollActionRef.current = "preserve";
      addMessages(data.results);
      setHasMore(Boolean(data.next));
    } catch {
      setError("Could not load older messages.");
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [room.id, hasMore, addMessages]);

  
  useEffect(() => {
    const el = listRef.current;
    if (!loading && hasMore && el && el.scrollHeight <= el.clientHeight) {
      loadOlder();
    }
  }, [messages, hasMore, loading, loadOlder]);

  // After a dropped connection comes back, fetch what we missed
  useEffect(() => {
    if (status === "reconnecting") hadDisconnectRef.current = true;

    if (status === "open" && hadDisconnectRef.current) {
      hadDisconnectRef.current = false;
      fetchMessages(room.id, 1)
        .then((data) => {
          if (nearBottomRef.current) scrollActionRef.current = "bottom";
          addMessages(data.results);
        })
        .catch(() => {});
    }
  }, [status, room.id, addMessages]);

  const handleScroll = () => {
    const el = listRef.current;
    nearBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    if (nearBottomRef.current) setUnseen(0);
    if (el.scrollTop < TOP_TRIGGER_PX) loadOlder();
  };

  const jumpToBottom = () => {
    const el = listRef.current;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

 
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [text]);

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (send(trimmed)) {
      setText("");
      setError("");
      requestAnimationFrame(() => inputRef.current?.focus());
    } else {
      setError("Not connected. Message not sent.");
    }
  };

  const handleKeyDown = (e) => {
   
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const topStrip = loading
    ? "Loading messages..."
    : loadingOlder
    ? "Loading older messages..."
    : !hasMore
    ? messages.length
      ? "Beginning of conversation"
      : ""
    : "";

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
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

      
      <div className="relative flex-1 min-h-0">
        <div
          ref={listRef}
          onScroll={handleScroll}
          className="h-full overflow-y-auto p-4 space-y-2"
        >
          <div className="h-6 text-xs text-gray-500 text-center">{topStrip}</div>

          {!loading && messages.length === 0 && (
            <p className="text-gray-400 text-sm text-center">No messages yet. Say hello!</p>
          )}

          {messages.map((m, i) => {
            const prev = messages[i - 1];
            const newDay = !prev || dayKey(prev.timestamp) !== dayKey(m.timestamp);
            const showSender =
              room.is_group && (newDay || prev.sender.id !== m.sender.id);

            return (
              <Fragment key={m.id}>
                {newDay && (
                  <div className="flex justify-center py-2">
                    <span className="text-xs bg-gray-800 text-gray-400 px-3 py-1 rounded-full">
                      {dayLabel(m.timestamp)}
                    </span>
                  </div>
                )}
                <MessageBubble
                  message={m}
                  isMine={m.sender.id === user.id}
                  showSender={showSender}
                />
              </Fragment>
            );
          })}
        </div>

        {unseen > 0 && (
          <button
            onClick={jumpToBottom}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-blue-600 hover:bg-blue-700 text-sm shadow-lg"
          >
            {unseen} new message{unseen > 1 ? "s" : ""} ↓
          </button>
        )}
      </div>

      {/* Input */}
      {error && <p className="px-4 text-red-400 text-sm">{error}</p>}
      <div className="p-3 border-t border-gray-700 flex items-end gap-2">
        <textarea
          ref={inputRef}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={status !== "open"}
          maxLength={2000}
          placeholder={status === "open" ? "Type a message (Shift+Enter for a new line)" : "Connecting..."}
          className="flex-1 p-3 rounded-2xl bg-gray-700 outline-none resize-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
        />
        <button
          onClick={submit}
          disabled={status !== "open" || !text.trim()}
          className="px-5 py-3 rounded-full bg-blue-600 hover:bg-blue-700 font-semibold disabled:opacity-50"
        >
          Send
        </button>
      </div>
    </div>
  );
}