import {
  Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from "react";
import {
  deleteMessage, editMessage, fetchMessages, fetchPins, fetchRoom, markRead, muteRoom,
  pinMessage, reactToMessage, uploadAttachment,
} from "../api/chat";
import { blockUser, unblockUser } from "../api/blocks";
import {
  ALLOWED_TYPES, MAX_BYTES, attachmentLabel, formatDuration, formatSize,
} from "../utils/media";
import useChatSocket from "../hooks/useChatSocket";
import useVoiceRecorder, { extensionFor, voiceSupported } from "../hooks/useVoiceRecorder";
import { dayKey, dayLabel, lastSeenLabel } from "../utils/dates";
import { applyPins } from "../utils/pins";
import { isRoomOnline, roomAvatarUrl } from "../utils/rooms";
import { countUnread, firstUnreadId, reachesReadPosition } from "../utils/unread";
import EmojiPicker from "./EmojiPicker";
import Avatar from "./Avatar";
import MessageBubble from "./MessageBubble";
import GroupInfoModal from "./GroupInfoModal";
import ChatSearch from "./ChatSearch";
import ForwardModal from "./ForwardModal";
import PinnedBanner from "./PinnedBanner";

const NEAR_BOTTOM_PX = 120;
const TOP_TRIGGER_PX = 80;
const MAX_INITIAL_PAGES = 10;   // while looking for the first unread message (about 300 messages)
const UNREAD_CONTEXT_PX = 48;   // a little history stays visible above the divider
const NO_STARS = new Set();

export default function ChatWindow({
  room, rooms = [], user, onlineIds, lastSeen = {}, draft = "", onDraftChange, onBack,
  onNewMessage, onRead, onRoomChanged, onLeft, onMuteChange, onBlockChange,
  starredIds = NO_STARS, onToggleStar, jumpTarget = null, onJumpHandled,
}) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState(draft);   // starts from the saved draft for this chat
  const [unseen, setUnseen] = useState(0);
  const [typing, setTyping] = useState({});
  const [atBottom, setAtBottom] = useState(true);
  const [reads, setReads] = useState(() => room.read_state || {});
  const [unread, setUnread] = useState(null);   // { baseline, count } for the "new messages" divider
  const [pins, setPins] = useState([]);          // the chat's pinned messages, newest pin first
  const lastMarkedRef = useRef(0);
  const typingTimers = useRef({});
  const lastTypingSent = useRef(0);
  const [pendingFile, setPendingFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showEmoji, setShowEmoji] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [showInfo, setShowInfo] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [forwarding, setForwarding] = useState(null);
  const [notice, setNotice] = useState("");
  const [mention, setMention] = useState(null);   // { start, query, index } while typing "@..."
  const fileInputRef = useRef(null);

  const listRef = useRef(null);
  const inputRef = useRef(null);
  const pageRef = useRef(1);
  const nearBottomRef = useRef(true);
  const scrollActionRef = useRef(null);
  const prevPosRef = useRef({ height: 0, top: 0 });
  const loadingOlderRef = useRef(false);
  const hadDisconnectRef = useRef(false);

  // Every change to the message box also updates the saved draft
  const updateText = (value) => {
    setText(value);
    onDraftChange?.(room.id, value);
  };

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
      prev.map((m) =>
        m.id === messageId ? { ...m, text: "", is_deleted: true, pinned_at: null } : m
      )
    );
    setPins((prev) => prev.filter((p) => p.id !== messageId));   // a deleted message can't stay pinned
  }, []);

  const loadReads = useCallback(() => {
    return fetchRoom(room.id)
      .then((fresh) => setReads(fresh.read_state || {}))
      .catch(() => {});
  }, [room.id]);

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
        setPins((prev) => prev.map((p) => (p.id === event.message.id ? event.message : p)));
      } else if (event.type === "message_reacted") {
        setMessages((prev) =>
          prev.map((m) => (m.id === event.message_id ? { ...m, reactions: event.reactions } : m))
        );
      } else if (event.type === "pins_changed") {
        setPins(event.pins);
        setMessages((prev) => applyPins(prev, event.pins));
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

  // After new content renders: jump to the bottom, to the unread divider, or keep the scroll position
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (scrollActionRef.current === "bottom") {
      el.scrollTop = el.scrollHeight;
      setUnseen(0);
    } else if (scrollActionRef.current === "unread") {
      const divider = el.querySelector("[data-unread-divider]");
      if (divider) {
        const offset = divider.getBoundingClientRect().top - el.getBoundingClientRect().top;
        el.scrollTop += offset - UNREAD_CONTEXT_PX;
      } else {
        el.scrollTop = el.scrollHeight;
      }
    } else if (scrollActionRef.current === "preserve") {
      const { height, top } = prevPosRef.current;
      el.scrollTop = el.scrollHeight - height + top;
    }
    scrollActionRef.current = null;
  }, [messages]);

  // Opening a chat: load the latest messages, my read position and the pins together, then reach
  // back far enough to find the first unread message
  useEffect(() => {
    let cancelled = false;
    pageRef.current = 1;

    const load = async () => {
      const [first, fresh, pinData] = await Promise.all([
        fetchMessages(room.id, 1),
        fetchRoom(room.id).catch(() => null),
        fetchPins(room.id).catch(() => null),
      ]);
      const baseline = fresh ? fresh.my_last_read_id : null;

      let page = 1;
      let all = first.results;
      let more = Boolean(first.next);
      while (
        baseline != null &&
        !reachesReadPosition(all, baseline, more) &&
        page < MAX_INITIAL_PAGES
      ) {
        const older = await fetchMessages(room.id, page + 1);
        page += 1;
        all = all.concat(older.results);
        more = Boolean(older.next);
      }
      return { all, more, page, fresh, baseline, pinData };
    };

    load()
      .then(({ all, more, page, fresh, baseline, pinData }) => {
        if (cancelled) return;
        const found = reachesReadPosition(all, baseline, more);
        const count = found ? countUnread(all, baseline, user.id) : 0;

        pageRef.current = page;
        if (fresh) setReads(fresh.read_state || {});
        if (pinData) setPins(pinData.pins);
        setUnread(count > 0 ? { baseline, count } : null);
        scrollActionRef.current = count > 0 ? "unread" : "bottom";
        addMessages(all);
        setHasMore(more);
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
  }, [room.id, user.id, addMessages]);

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

  const scrollToMessage = useCallback((id) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) return false;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("ring-2", "ring-yellow-400");
    setTimeout(() => el.classList.remove("ring-2", "ring-yellow-400"), 1500);
    return true;
  }, []);

  // Scrolls to a message; if it isn't loaded yet, pulls older pages until it appears
  const jumpToMessage = useCallback(
    async (id) => {
      if (scrollToMessage(id)) return;
      if (loadingOlderRef.current) return;
      loadingOlderRef.current = true;
      try {
        for (let i = 0; i < 20; i++) {
          const data = await fetchMessages(room.id, pageRef.current + 1);
          pageRef.current += 1;
          scrollActionRef.current = null;   // don't let "preserve scroll" fight the jump
          addMessages(data.results);
          setHasMore(Boolean(data.next));
          await new Promise((resolve) => setTimeout(resolve, 60));   // let React render
          if (scrollToMessage(id)) return;
          if (!data.next) break;
        }
        setError("That message is too far back to load.");
      } catch {
        setError("Could not load older messages.");
      } finally {
        loadingOlderRef.current = false;
      }
    },
    [room.id, addMessages, scrollToMessage]
  );

  useEffect(() => {
    const el = listRef.current;
    if (!loading && hasMore && el && el.scrollHeight <= el.clientHeight) {
      loadOlder();
    }
  }, [messages, hasMore, loading, loadOlder]);

  // Opened from the starred list: once the chat has loaded, scroll to that message
  useEffect(() => {
    if (loading || !jumpTarget) return;
    const timer = setTimeout(() => {
      jumpToMessage(jumpTarget.id);
      onJumpHandled?.();
    }, 150);
    return () => clearTimeout(timer);
  }, [loading, jumpTarget, jumpToMessage, onJumpHandled]);

  useEffect(() => {
    if (status === "reconnecting") hadDisconnectRef.current = true;

    if (status === "open" && hadDisconnectRef.current) {
      hadDisconnectRef.current = false;
      loadReads();
      fetchPins(room.id)
        .then((data) => {
          setPins(data.pins);
          setMessages((prev) => applyPins(prev, data.pins));
        })
        .catch(() => {});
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

  // The divider sits above the first message that was unread when the chat was opened
  const dividerId = useMemo(
    () => (unread ? firstUnreadId(messages, unread.baseline, user.id) : null),
    [messages, unread, user.id]
  );

  useEffect(() => {
    if (loading || !latestId) return;

    const tryMark = () => {
      if (document.visibilityState !== "visible") return;
      if (!atBottom) return;
      if (lastMarkedRef.current >= latestId) return;

      lastMarkedRef.current = latestId;
      markRead(room.id, latestId)
        .then((data) => onRead(room.id, data.unread_count, data.has_mention))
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

  const mentionCandidates = mention
    ? room.members
        .filter(
          (m) =>
            m.id !== user.id && m.username.toLowerCase().includes(mention.query.toLowerCase())
        )
        .slice(0, 5)
    : [];

  const updateMention = (value, caret) => {
    if (!room.is_group) return;
    const match = value.slice(0, caret).match(/(?:^|\s)@([^\s@]*)$/);
    setMention(
      match ? { start: caret - match[1].length - 1, query: match[1], index: 0 } : null
    );
  };

  const pickMention = (member) => {
    const el = inputRef.current;
    const caret = el?.selectionStart ?? text.length;
    const start = mention.start;
    const insert = `@${member.username} `;
    updateText((text.slice(0, start) + insert + text.slice(caret)).slice(0, 2000));
    setMention(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + insert.length, start + insert.length);
    });
  };

  const submit = () => {
    if (uploading) return;
    if (pendingFile) {
      sendAttachment();
      return;
    }

    const trimmed = text.trim();
    if (!trimmed) return;
    if (send(trimmed, replyTo?.id)) {
      updateText("");
      setMention(null);
      setReplyTo(null);
      lastTypingSent.current = 0;
      setError("");
      requestAnimationFrame(() => inputRef.current?.focus());
    } else {
      setError("Not connected. Message not sent.");
    }
  };

  const handleKeyDown = (e) => {
    if (mention && mentionCandidates.length > 0 && !e.nativeEvent.isComposing) {
      const count = mentionCandidates.length;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMention({ ...mention, index: (mention.index + 1) % count });
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMention({ ...mention, index: (mention.index - 1 + count) % count });
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pickMention(mentionCandidates[mention.index]);
        return;
      }
      if (e.key === "Escape") {
        setMention(null);
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const handleChange = (e) => {
    const value = e.target.value;
    updateText(value);
    updateMention(value, e.target.selectionStart);

    if (value.trim() && Date.now() - lastTypingSent.current > 2000) {
      lastTypingSent.current = Date.now();
      sendTyping();
    }
  };

  const insertEmoji = (emoji) => {
    const el = inputRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    updateText((text.slice(0, start) + emoji + text.slice(end)).slice(0, 2000));
    requestAnimationFrame(() => {
      el?.focus();
      const pos = start + emoji.length;
      el?.setSelectionRange(pos, pos);
    });
  };

  const previewUrl = useMemo(
    () =>
      pendingFile && pendingFile.type.startsWith("image/")
        ? URL.createObjectURL(pendingFile)
        : "",
    [pendingFile]
  );
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl]
  );

  // Images load after render and change the height, so keep the view pinned to the bottom
  const handleMediaLoad = useCallback(() => {
    const el = listRef.current;
    if (el && nearBottomRef.current) el.scrollTop = el.scrollHeight;
  }, []);

  const handleFilePick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";   // lets the user pick the same file again later
    if (!file) return;
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("Only JPG, PNG, GIF, WebP images and PDF files are allowed.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("File is too large (max 5 MB).");
      return;
    }
    setError("");
    setPendingFile(file);
    inputRef.current?.focus();
  };

  const sendAttachment = async () => {
    setUploading(true);
    setProgress(0);
    setError("");
    try {
      const msg = await uploadAttachment(
        room.id, pendingFile, text.trim(), setProgress, replyTo?.id
      );
      scrollActionRef.current = "bottom";
      addMessages([msg]);   // the socket event brings it too; merging by id makes that harmless
      onNewMessage(room.id, msg);
      setPendingFile(null);
      setReplyTo(null);
      updateText("");
      lastTypingSent.current = 0;
    } catch (err) {
      setError(err.response?.data?.detail || "Could not upload the file.");
    } finally {
      setUploading(false);
    }
  };

  const sendVoice = async ({ blob, duration, mimeType }) => {
    if (duration < 1 || blob.size === 0) {
      setError("Recording was too short.");
      return;
    }
    if (blob.size > MAX_BYTES) {
      setError("Voice message is too large (max 5 MB).");
      return;
    }
    const file = new File([blob], `voice-${Date.now()}.${extensionFor(mimeType)}`, {
      type: mimeType,
    });
    setUploading(true);
    setProgress(0);
    setError("");
    try {
      const msg = await uploadAttachment(room.id, file, "", setProgress, replyTo?.id, duration);
      scrollActionRef.current = "bottom";
      addMessages([msg]);   // the socket event brings it too; merging by id is harmless
      onNewMessage(room.id, msg);
      setReplyTo(null);
    } catch (err) {
      setError(err.response?.data?.detail || "Could not send the voice message.");
    } finally {
      setUploading(false);
    }
  };

  const recorder = useVoiceRecorder(sendVoice);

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
  const other = room.is_group ? null : room.members.find((m) => m.id !== user.id);
  const subtitle = room.is_group
    ? `${room.members.length} members · ${othersOnline} online`
    : othersOnline > 0
    ? "Online"
    : lastSeenLabel(other ? lastSeen[other.id] || other.last_seen : null);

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
      setPins((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setError("");
      return true;
    } catch (err) {
      setError(err.response?.data?.detail || "Could not edit the message.");
      return false;
    }
  };

  const handleReact = async (message, emoji) => {
    try {
      const updated = await reactToMessage(message.id, emoji);
      addMessages([updated]);   // the socket event carries the same data; merging by id is harmless
      setError("");
    } catch {
      setError("Could not react to the message.");
    }
  };

  // Pins or unpins a message for everyone in the chat
  const handlePin = async (message) => {
    const pinning = !message.pinned_at;
    try {
      const data = await pinMessage(message.id, pinning);
      setPins(data.pins);
      setMessages((prev) => applyPins(prev, data.pins));   // the socket event says the same
      setError("");
    } catch (err) {
      setError(err.response?.data?.detail || "Could not change the pin.");
    }
  };

  const toggleMute = async () => {
    const next = !room.is_muted;
    onMuteChange(room.id, next);   // optimistic; roll back if the server refuses
    try {
      await muteRoom(room.id, next);
    } catch {
      onMuteChange(room.id, !next);
      setError("Could not change the mute setting.");
    }
  };

  const toggleBlock = async () => {
    if (!other) return;
    const blocking = !room.is_blocked;
    const name = other.display_name || other.username;
    if (
      blocking &&
      !window.confirm(`Block ${name}? They won't be able to message you or see when you're online.`)
    ) {
      return;
    }
    try {
      if (blocking) await blockUser(other.id);
      else await unblockUser(other.id);
      onBlockChange(other.id, blocking);
      setError("");
    } catch {
      setError(blocking ? "Could not block this person." : "Could not unblock this person.");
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
    if (messages[i].sender.id === user.id && !messages[i].is_deleted && !messages[i].is_system) {
      lastMineId = messages[i].id;
      break;
    }
  }

  return (
    <div className="flex flex-col h-full">

      <div className="p-4 flex items-center gap-3 border-b border-gray-700">
        <button onClick={onBack} className="md:hidden text-xl pr-1" aria-label="Back">←</button>
        <Avatar
          name={room.display_name || "?"}
          src={roomAvatarUrl(room, user.id)}
          online={isRoomOnline(room, user.id, onlineIds)}
        />
        <button
          type="button"
          onClick={() => room.is_group && setShowInfo(true)}
          className={`text-left ${room.is_group ? "cursor-pointer hover:opacity-80" : "cursor-default"}`}
        >
          <p className="font-semibold">{room.display_name}</p>
          <p className="text-xs text-gray-400">{subtitle}</p>
        </button>
        <button
          onClick={() => setShowSearch((v) => !v)}
          aria-label="Search messages"
          title="Search"
          className="ml-auto px-2 py-1 rounded hover:bg-gray-800"
        >
          🔍
        </button>
        <button
          onClick={toggleMute}
          aria-label={room.is_muted ? "Unmute chat" : "Mute chat"}
          title={room.is_muted ? "Unmute notifications" : "Mute notifications"}
          className="px-2 py-1 rounded hover:bg-gray-800"
        >
          {room.is_muted ? "🔕" : "🔔"}
        </button>
        {other && (
          <button
            onClick={toggleBlock}
            aria-label={room.is_blocked ? "Unblock user" : "Block user"}
            title={room.is_blocked ? "Unblock this person" : "Block this person"}
            className="px-2 py-1 rounded hover:bg-gray-800"
          >
            {room.is_blocked ? "✅" : "🚫"}
          </button>
        )}
      </div>

      {showSearch && (
        <ChatSearch
          roomId={room.id}
          onClose={() => setShowSearch(false)}
          onPick={(id) => {
            setShowSearch(false);
            jumpToMessage(id);
          }}
        />
      )}

      {status !== "open" && (
        <div className="px-4 py-1 text-xs bg-yellow-600/30 text-yellow-300">
          {status === "failed" ? "Connection lost. Refresh the page." : "Connecting..."}
        </div>
      )}

      <PinnedBanner pins={pins} onJump={jumpToMessage} onUnpin={handlePin} />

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
            const prevBubble = prev && !prev.is_system ? prev : null;
            const showSender =
              room.is_group && (newDay || !prevBubble || prevBubble.sender.id !== m.sender.id);

            return (
              <Fragment key={m.id}>
                {newDay && (
                  <div className="flex justify-center py-2">
                    <span className="text-xs bg-gray-800 text-gray-400 px-3 py-1 rounded-full">
                      {dayLabel(m.timestamp)}
                    </span>
                  </div>
                )}
                {m.id === dividerId && unread && (
                  <div data-unread-divider role="separator" className="flex items-center gap-3 py-2">
                    <span className="flex-1 h-px bg-blue-500/40" />
                    <span className="text-xs font-semibold text-blue-300">
                      {unread.count} new message{unread.count > 1 ? "s" : ""}
                    </span>
                    <span className="flex-1 h-px bg-blue-500/40" />
                  </div>
                )}
                {m.is_system ? (
                  <div className="flex justify-center py-1">
                    <span className="text-xs text-gray-400 bg-gray-800/60 px-3 py-1 rounded-full">
                      {m.text}
                    </span>
                  </div>
                ) : (
                  <MessageBubble
                    message={m}
                    isMine={m.sender.id === user.id}
                    isGroup={room.is_group}
                    myId={user.id}
                    showSender={showSender}
                    starred={starredIds.has(m.id)}
                    seenBy={m.sender.id === user.id && !m.is_deleted ? seenByFor(m.id) : null}
                    showSeenLabel={room.is_group && m.id === lastMineId}
                    onDelete={handleDelete}
                    onEdit={handleEdit}
                    onReply={(msg) => {
                      setReplyTo(msg);
                      inputRef.current?.focus();
                    }}
                    onReact={handleReact}
                    onForward={setForwarding}
                    onPin={handlePin}
                    onStar={onToggleStar}
                    onJumpTo={jumpToMessage}
                    onMediaLoad={handleMediaLoad}
                  />
                )}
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

      <div className="h-5 px-4 text-xs text-gray-400 italic" aria-live="polite">{typingText}</div>
      {(error || recorder.error) && (
        <p role="alert" className="px-4 text-red-400 text-sm">{error || recorder.error}</p>
      )}
      {notice && <p className="px-4 text-green-400 text-sm">{notice}</p>}

      {replyTo && (
        <div className="px-3 pt-3 border-t border-gray-700 flex items-center gap-3">
          <div className="flex-1 min-w-0 border-l-4 border-blue-500 pl-3">
            <p className="text-xs font-semibold text-blue-300">
              Replying to {replyTo.sender.id === user.id ? "yourself" : replyTo.sender.username}
            </p>
            <p className="text-sm text-gray-300 truncate">
              {replyTo.text ||
                (replyTo.attachment_type
                  ? attachmentLabel(replyTo.attachment_type, replyTo.attachment_name)
                  : "")}
            </p>
          </div>
          <button
            onClick={() => setReplyTo(null)}
            aria-label="Cancel reply"
            className="text-gray-400 hover:text-white text-xl"
          >
            ×
          </button>
        </div>
      )}

      {pendingFile && (
        <div className="px-3 pt-3 border-t border-gray-700 flex items-center gap-3">
          {previewUrl ? (
            <img src={previewUrl} alt="" className="w-14 h-14 rounded object-cover" />
          ) : (
            <div className="w-14 h-14 rounded bg-gray-700 flex items-center justify-center text-2xl">
              📄
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="truncate text-sm">{pendingFile.name}</p>
            <p className="text-xs text-gray-400">
              {uploading ? `Uploading ${progress}%` : formatSize(pendingFile.size)}
            </p>
            {uploading && (
              <div className="mt-1 h-1 rounded bg-gray-700 overflow-hidden">
                <div className="h-full bg-blue-500 transition-all" style={{ width: `${progress}%` }} />
              </div>
            )}
          </div>
          <button
            onClick={() => setPendingFile(null)}
            disabled={uploading}
            aria-label="Remove attachment"
            className="text-gray-400 hover:text-white text-xl disabled:opacity-50"
          >
            ×
          </button>
        </div>
      )}

      {room.is_blocked ? (
        <div className="p-4 border-t border-gray-700 flex items-center justify-between gap-3 text-sm text-gray-300">
          <span>
            You blocked {other?.display_name || other?.username}. You can't exchange messages.
          </span>
          <button
            onClick={toggleBlock}
            className="shrink-0 px-3 py-2 rounded bg-gray-700 hover:bg-gray-600"
          >
            Unblock
          </button>
        </div>
      ) : recorder.recording ? (
        <div className="p-3 flex items-center gap-3 border-t border-gray-700">
          <span className="w-3 h-3 rounded-full bg-red-500 animate-pulse" />
          <span className="font-mono text-sm">{formatDuration(recorder.elapsed)}</span>
          <span className="text-xs text-gray-400">Recording… (max 5:00)</span>
          <button
            onClick={recorder.cancel}
            aria-label="Discard recording"
            title="Discard"
            className="ml-auto px-3 py-3 rounded-full bg-gray-700 hover:bg-gray-600"
          >
            🗑
          </button>
          <button
            onClick={recorder.stop}
            className="px-5 py-3 rounded-full bg-blue-600 hover:bg-blue-700 font-semibold"
          >
            Send
          </button>
        </div>
      ) : (
        <div className={`relative p-3 flex items-end gap-2 ${pendingFile || replyTo ? "" : "border-t border-gray-700"}`}>
          {showEmoji && (
            <EmojiPicker onPick={insertEmoji} onClose={() => setShowEmoji(false)} />
          )}
          {mention && mentionCandidates.length > 0 && (
            <div
              role="listbox"
              className="absolute bottom-full left-3 mb-2 z-20 w-64 rounded-xl bg-gray-800 border border-gray-700 shadow-xl overflow-hidden"
            >
              {mentionCandidates.map((m, i) => (
                <button
                  key={m.id}
                  type="button"
                  role="option"
                  aria-selected={i === mention.index}
                  onMouseDown={(e) => {
                    e.preventDefault();   // keep focus in the textarea
                    pickMention(m);
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-left ${
                    i === mention.index ? "bg-gray-700" : "hover:bg-gray-700"
                  }`}
                >
                  <Avatar name={m.username} src={m.avatar_url} size="w-6 h-6" />
                  <span className="truncate">{m.username}</span>
                </button>
              ))}
            </div>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp,application/pdf"
            onChange={handleFilePick}
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={status !== "open" || uploading}
            aria-label="Attach a file"
            title="Attach image or PDF"
            className="px-3 py-3 rounded-full bg-gray-700 hover:bg-gray-600 disabled:opacity-50"
          >
            📎
          </button>
          <button
            type="button"
            onClick={() => setShowEmoji((v) => !v)}
            disabled={status !== "open" || uploading}
            aria-label="Insert emoji"
            title="Emoji"
            className="px-3 py-3 rounded-full bg-gray-700 hover:bg-gray-600 disabled:opacity-50"
          >
            😊
          </button>
          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            disabled={status !== "open" || uploading}
            maxLength={2000}
            placeholder={
              status !== "open"
                ? "Connecting..."
                : pendingFile
                ? "Add a caption (optional)"
                : "Type a message (Shift+Enter for a new line)"
            }
            className="flex-1 p-3 rounded-2xl bg-gray-700 outline-none resize-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
          />
          {!text.trim() && !pendingFile && voiceSupported() ? (
            <button
              onClick={recorder.start}
              disabled={status !== "open" || uploading}
              aria-label="Record a voice message"
              title="Record a voice message"
              className="px-5 py-3 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50"
            >
              {uploading ? "..." : "🎤"}
            </button>
          ) : (
            <button
              onClick={submit}
              disabled={status !== "open" || uploading || (!text.trim() && !pendingFile)}
              className="px-5 py-3 rounded-full bg-blue-600 hover:bg-blue-700 font-semibold disabled:opacity-50"
            >
              {uploading ? "..." : "Send"}
            </button>
          )}
        </div>
      )}

      {showInfo && (
        <GroupInfoModal
          room={room}
          user={user}
          onlineIds={onlineIds}
          onClose={() => setShowInfo(false)}
          onRoomChanged={onRoomChanged}
          onLeft={onLeft}
        />
      )}

      {forwarding && (
        <ForwardModal
          message={forwarding}
          rooms={rooms}
          myId={user.id}
          onClose={() => setForwarding(null)}
          onDone={(count) => {
            setForwarding(null);
            setNotice(`Forwarded to ${count} chat${count > 1 ? "s" : ""}`);
            setTimeout(() => setNotice(""), 3000);
          }}
        />
      )}
    </div>
  );
}