import {
  Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState,
} from "react";
import { deleteMessage, editMessage, fetchMessages, fetchRoom, markRead } from "../api/chat";
import useChatSocket from "../hooks/useChatSocket";
import { dayKey, dayLabel } from "../utils/dates";
import Avatar from "./Avatar";
import MessageBubble from "./MessageBubble";
import { isRoomOnline } from "../utils/rooms";

const NEAR_BOTTOM_PX = 120;
const TOP_TRIGGER_PX = 80;

export default function ChatWindow({ room, user, onlineIds, onBack, onNewMessage, onRead }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [unseen, setUnseen] = useState(0);
  const [typing, setTyping] = useState({});
  const [atBottom, setAtBottom] = useState(true);
  const [reads, setReads] = useState(() => room.read_state || {});
  const lastMarkedRef = useRef(0);
  const typingTimers = useRef({});
  const lastTypingSent = useRef(0);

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

  const clearTyping = useCallback((userId) => {
    clearTimeout(typingTimers.current[userId]);
    delete typingTimers.current[userId];
    setTyping((prev) => {
      if (!(userId in prev)) return prev;
      const next = { ...prev };
      delete next[userId];
      return next;
    });
  }, []);

  const markTyping = useCallback(
    (who) => {
      setTyping((prev) => ({ ...prev, [who.id]: who.username }));
      clearTimeout(typingTimers.current[who.id]);
      typingTimers.current[who.id] = setTimeout(() => clearTyping(who.id), 4000);
    },
    [clearTyping]
  );

  useEffect(() => {
    const timers = typingTimers.current;
    return () => Object.values(timers).forEach(clearTimeout);
  }, []);

  const markDeleted = useCallback((messageId) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, text: "", is_deleted: true } : m))
    );
  }, []);

  const loadReads = useCallback(() => {
    return fetchRoom(room.id)
      .then((fresh) => setReads(fresh.read_state || {}))
      .catch(() => {});
  }, [room.id]);

  // The room object in the sidebar can be stale, so get fresh read positions
  useEffect(() => {
    loadReads();
  }, [loadReads]);

  // Live events
  const handleEvent = useCallback(
    (event) => {
      if (event.type === "message") {
        const msg = event.message;
        clearTyping(msg.sender.id);
        if (msg.sender.id === user.id || nearBottomRef.current) {
          scrollActionRef.current = "bottom";
        } else {
          setUnseen((n) => n + 1);
        }
        addMessages([msg]);
        onNewMessage(room.id, msg);
      } else if (event.type === "typing") {
        markTyping(event.user);
      } else if (event.type === "message_deleted") {
        markDeleted(event.message_id);
      } else if (event.type === "message_edited") {
        addMessages([event.message]); // merges by id, so it replaces the old version
      } else if (event.type === "read_receipt") {
        setReads((prev) => {
          const current = prev[event.user_id] || 0;
          return event.last_read_id > current
            ? { ...prev, [event.user_id]: event.last_read_id }
            : prev;
        });
      } else if (event.type === "error") {
        setError(event.detail);
      }
    },
    [addMessages, onNewMessage, room.id, user.id, clearTyping, markTyping, markDeleted]
  );

  const { status, send, sendTyping } = useChatSocket(room.id, handleEvent);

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

  useEffect(() => {
    if (status === "reconnecting") hadDisconnectRef.current = true;

    if (status === "open" && hadDisconnectRef.current) {
      hadDisconnectRef.current = false;
      loadReads();
      fetchMessages(room.id, 1)
        .then((data) => {
          if (nearBottomRef.current) scrollActionRef.current = "bottom";
          addMessages(data.results);
        })
        .catch(() => {});
    }
  }, [status, room.id, addMessages, loadReads]);

  const handleScroll = () => {
    const el = listRef.current;
    nearBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    setAtBottom(nearBottomRef.current);
    if (nearBottomRef.current) setUnseen(0);
    if (el.scrollTop < TOP_TRIGGER_PX) loadOlder();
  };

  const jumpToBottom = () => {
    const el = listRef.current;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  const latestId = messages.length ? messages[messages.length - 1].id : 0;

  useEffect(() => {
    if (loading || !latestId) return;

    const tryMark = () => {
      if (document.visibilityState !== "visible") return;
      if (!atBottom) return;
      if (lastMarkedRef.current >= latestId) return;

      lastMarkedRef.current = latestId;
      markRead(room.id, latestId)
        .then((data) => onRead(room.id, data.unread_count))
        .catch(() => {
          lastMarkedRef.current = 0;
        });
    };

    const timer = setTimeout(tryMark, 400);
    document.addEventListener("visibilitychange", tryMark);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tryMark);
    };
  }, [latestId, loading, atBottom, room.id, onRead]);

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
      lastTypingSent.current = 0;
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

  const handleChange = (e) => {
    const value = e.target.value;
    setText(value);

    if (value.trim() && Date.now() - lastTypingSent.current > 2000) {
      lastTypingSent.current = Date.now();
      sendTyping();
    }
  };

  const names = Object.values(typing);
  const typingText =
    names.length === 0
      ? ""
      : names.length === 1
      ? `${names[0]} is typing...`
      : names.length === 2
      ? `${names[0]} and ${names[1]} are typing...`
      : "Several people are typing...";

  const othersOnline = room.members.filter(
    (m) => m.id !== user.id && onlineIds.has(m.id)
  ).length;
  const subtitle = room.is_group
    ? `${room.members.length} members · ${othersOnline} online`
    : othersOnline > 0
    ? "Online"
    : "Offline";

  const handleDelete = async (message) => {
    if (!window.confirm("Delete this message for everyone?")) return;
    try {
      await deleteMessage(message.id);
      markDeleted(message.id);   // the broadcast does this too, which is harmless
      setError("");
    } catch {
      setError("Could not delete the message.");
    }
  };

  const handleEdit = async (message, newText) => {
    try {
      const updated = await editMessage(message.id, newText);
      addMessages([updated]);
      setError("");
      return true;
    } catch (err) {
      setError(err.response?.data?.detail || "Could not edit the message.");
      return false;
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

  const otherMembers = room.members.filter((m) => m.id !== user.id);
  const seenByFor = (messageId) =>
    otherMembers
      .filter((m) => (reads[m.id] || 0) >= messageId)
      .map((m) => m.username);

  let lastMineId = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].sender.id === user.id && !messages[i].is_deleted) {
      lastMineId = messages[i].id;
      break;
    }
  }

  return (
    <div className="flex flex-col h-full">

      <div className="p-4 flex items-center gap-3 border-b border-gray-700">
        <button onClick={onBack} className="md:hidden text-xl pr-1" aria-label="Back">←</button>
        <Avatar name={room.display_name || "?"} online={isRoomOnline(room, user.id, onlineIds)} />
        <div>
          <p className="font-semibold">{room.display_name}</p>
          <p className="text-xs text-gray-400">{subtitle}</p>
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
                  seenBy={m.sender.id === user.id && !m.is_deleted ? seenByFor(m.id) : null}
                  showSeenLabel={room.is_group && m.id === lastMineId}
                  onDelete={handleDelete}
                  onEdit={handleEdit}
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

      <div className="h-5 px-4 text-xs text-gray-400 italic">{typingText}</div>
      {error && <p className="px-4 text-red-400 text-sm">{error}</p>}
      <div className="p-3 border-t border-gray-700 flex items-end gap-2">
        <textarea
          ref={inputRef}
          rows={1}
          value={text}
          onChange={handleChange}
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