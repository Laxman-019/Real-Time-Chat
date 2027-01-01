import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  archiveRoom, fetchRoom, fetchRooms, fetchSettings, fetchStars, pinRoom, starMessage,
  updateSettings,
} from "../api/chat";
import ChatWindow from "../components/ChatWindow";
import MessageSearchResults from "../components/MessageSearchResults";
import NewChatModal from "../components/NewChatModal";
import Sidebar from "../components/Sidebar";
import StarredModal from "../components/StarredModal";
import { useAuth } from "../context/auth";
import usePresence from "../hooks/usePresence";
import { loadDrafts, saveDrafts, withDraft } from "../utils/drafts";
import { attachmentLabel } from "../utils/media";
import {
  askPermission, getPermission, isMuted, playPing,
  setMuted as saveMuted, showNotification, unlockAudio,
} from "../utils/notify";
import {
  addStar, removeStarById, removeStarsOfRoom, replaceStarMessage, starredIdSet,
} from "../utils/stars";

const lastActivity = (room) => room.last_message?.timestamp || room.created_at;
const byRecent = (a, b) => new Date(lastActivity(b)) - new Date(lastActivity(a));

const MAX_PINNED = 3;   // keep in sync with MAX_PINNED in backend/chat/views_pin.py

// Pinned chats first (most recently pinned on top), then everything else by activity
const byPinnedThenRecent = (a, b) => {
  if (a.pinned_at && b.pinned_at) return new Date(b.pinned_at) - new Date(a.pinned_at);
  if (a.pinned_at) return -1;
  if (b.pinned_at) return 1;
  return byRecent(a, b);
};

export default function Chat() {
  const { user, logout, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [permission, setPermission] = useState(getPermission);
  const [muted, setMutedState] = useState(isMuted);
  const [receipts, setReceipts] = useState(true);
  const [notice, setNotice] = useState("");
  const [drafts, setDrafts] = useState(() => loadDrafts(user.id));
  const [stars, setStars] = useState([]);
  const [showStarred, setShowStarred] = useState(false);
  const [jumpTarget, setJumpTarget] = useState(null);   // { roomId, id }: scroll here once the chat opens

  const activeIdRef = useRef(null);
  const roomsRef = useRef([]);
  const starsRef = useRef([]);
  const pendingRef = useRef(new Map());
  const snapshotRef = useRef(() => {});

  useEffect(() => { activeIdRef.current = activeId; }, [activeId]);
  useEffect(() => { roomsRef.current = rooms; }, [rooms]);
  useEffect(() => { starsRef.current = stars; }, [stars]);

  // Keep drafts in localStorage so they survive a reload
  useEffect(() => { saveDrafts(user.id, drafts); }, [drafts, user.id]);

  // Browsers only allow sound after a user gesture
  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const loadRooms = useCallback(
    () =>
      fetchRooms()
        .then((data) => setRooms([...data].sort(byRecent)))
        .catch(() => {}),
    []
  );

  const loadStars = useCallback(
    () =>
      fetchStars()
        .then((data) => setStars(data.stars))
        .catch(() => {}),
    []
  );

  useEffect(() => {
    loadRooms().finally(() => setLoading(false));
    loadStars();
  }, [loadRooms, loadStars]);

  // Resolves to the room, fetching it if we don't know it yet.
  // Concurrent calls for the same room share one request.
  const ensureRoom = useCallback((roomId) => {
    const known = roomsRef.current.find((r) => r.id === roomId);
    if (known) return Promise.resolve(known);
    if (pendingRef.current.has(roomId)) return pendingRef.current.get(roomId);

    const promise = fetchRoom(roomId)
      .then((room) => {
        setRooms((prev) =>
          prev.some((r) => r.id === room.id) ? prev : [room, ...prev].sort(byRecent)
        );
        snapshotRef.current();   // new room, possibly new contacts' presence
        return room;
      })
      .catch(() => null)
      .finally(() => pendingRef.current.delete(roomId));

    pendingRef.current.set(roomId, promise);
    return promise;
  }, []);

  // Sound and popup for a message from someone else
  const announce = useCallback(
    (msg, room) => {
      if (isMuted()) return;

      // A muted chat stays silent unless you're mentioned
      const mentioned = (msg.mentions || []).some((m) => m.id === user.id);
      if (room.is_muted && !mentioned) return;

      const looking = document.visibilityState === "visible" && document.hasFocus();
      if (looking && activeIdRef.current === room.id) return;   // you're reading it right now

      playPing();

      if (!looking) {
        const text = msg.text || attachmentLabel(msg.attachment_type, msg.attachment_name);
        const body = text.length > 100 ? `${text.slice(0, 100)}…` : text;
        showNotification({
          title: mentioned
            ? `${msg.sender.username} mentioned you in ${room.display_name}`
            : room.is_group
            ? `${msg.sender.username} in ${room.display_name}`
            : msg.sender.username,
          body,
          tag: `room-${room.id}`,
          onClick: () => setActiveId(room.id),
        });
      }
    },
    [user.id]
  );

  const handleDraftChange = useCallback((roomId, value) => {
    setDrafts((prev) => withDraft(prev, roomId, value));
  }, []);

  const handleUserEvent = useCallback(
    (event) => {
      if (event.type === "room_created") {
        ensureRoom(event.room_id);
      } else if (event.type === "account_deleted") {
        logout();   // this account was deleted in another tab
      } else if (event.type === "block_changed") {
        loadRooms();   // is_blocked and last seen come from the server
        snapshotRef.current();   // presence is hidden or restored between the two people
      } else if (event.type === "profile_updated") {
        loadRooms();   // the server computes private chat names and photos
        if (event.user_id === user.id) refreshUser();
      } else if (event.type === "star_changed") {
        // Another tab of mine starred or unstarred something
        if (!event.starred) {
          setStars((prev) => removeStarById(prev, event.message_id));
        } else if (!starsRef.current.some((s) => s.message.id === event.message_id)) {
          loadStars();
        }
      } else if (event.type === "room_muted") {
        setRooms((prev) =>
          prev.map((r) => (r.id === event.room_id ? { ...r, is_muted: event.is_muted } : r))
        );
      } else if (event.type === "room_pinned") {
        setRooms((prev) =>
          prev.map((r) => (r.id === event.room_id ? { ...r, pinned_at: event.pinned_at } : r))
        );
      } else if (event.type === "room_archived") {
        setRooms((prev) =>
          prev.map((r) => (r.id === event.room_id ? { ...r, archived_at: event.archived_at } : r))
        );
      } else if (event.type === "room_updated") {
        fetchRoom(event.room_id)
          .then((fresh) =>
            setRooms((prev) =>
              prev.some((r) => r.id === fresh.id)
                ? prev.map((r) => (r.id === fresh.id ? fresh : r))
                : [fresh, ...prev].sort(byRecent)
            )
          )
          .catch(() => {});
        snapshotRef.current();
      } else if (event.type === "room_removed") {
        setRooms((prev) => prev.filter((r) => r.id !== event.room_id));
        setActiveId((cur) => (cur === event.room_id ? null : cur));
        setDrafts((prev) => withDraft(prev, event.room_id, ""));
        setStars((prev) => removeStarsOfRoom(prev, event.room_id));
      } else if (event.type === "room_read") {
        setRooms((prev) =>
          prev.map((r) =>
            r.id === event.room_id
              ? {
                  ...r,
                  unread_count: event.unread_count,
                  has_mention: event.unread_count > 0 ? r.has_mention : false,
                }
              : r
          )
        );
      } else if (event.type === "room_message_deleted") {
        setStars((prev) => removeStarById(prev, event.message_id));
        // Server is the source of truth for the new preview and unread count
        fetchRoom(event.room_id)
          .then((fresh) =>
            setRooms((prev) => prev.map((r) => (r.id === fresh.id ? fresh : r)))
          )
          .catch(() => {});
      } else if (event.type === "room_message_edited") {
        const edited = event.message;
        setStars((prev) => replaceStarMessage(prev, edited));
        setRooms((prev) =>
          prev.map((r) => (r.last_message?.id === edited.id ? { ...r, last_message: edited } : r))
        );
      } else if (event.type === "room_message") {
        const msg = event.message;
        const fromMe = msg.sender.id === user.id;
        const room = roomsRef.current.find((r) => r.id === msg.room);

        if (!room) {
          // Unknown room: its unread_count from the server already includes this message
          ensureRoom(msg.room).then((fetched) => {
            if (fetched && !fromMe && !msg.is_system) announce(msg, fetched);
          });
          return;
        }

        const watching =
          activeIdRef.current === msg.room && document.visibilityState === "visible";
        const mentionsMe =
          !fromMe && !watching && (msg.mentions || []).some((m) => m.id === user.id);

        setRooms((prev) => {
          const target = prev.find((r) => r.id === msg.room);
          if (!target) return prev;
          const unread =
            fromMe || watching || msg.is_system
              ? target.unread_count || 0
              : (target.unread_count || 0) + 1;
          return [
            {
              ...target,
              last_message: msg,
              unread_count: unread,
              has_mention: Boolean(target.has_mention) || mentionsMe,
            },
            ...prev.filter((r) => r.id !== msg.room),
          ];
        });

        if (!fromMe && !msg.is_system) announce(msg, room);
      }
    },
    [ensureRoom, announce, loadRooms, loadStars, refreshUser, logout, user.id]
  );

  const { onlineIds, lastSeen, requestSnapshot, status } = usePresence(handleUserEvent);

  useEffect(() => { snapshotRef.current = requestSnapshot; }, [requestSnapshot]);

  const prevStatus = useRef(status);
  useEffect(() => {
    if (status === "open" && prevStatus.current === "reconnecting") {
      loadRooms();
      loadStars();
    }
    prevStatus.current = status;
  }, [status, loadRooms, loadStars]);

  const handleNewMessage = useCallback((roomId, message) => {
    setRooms((prev) => {
      const target = prev.find((r) => r.id === roomId);
      if (!target) return prev;
      return [{ ...target, last_message: message }, ...prev.filter((r) => r.id !== roomId)];
    });
  }, []);

  const handleRead = useCallback((roomId, unreadCount, hasMention) => {
    setRooms((prev) =>
      prev.map((r) =>
        r.id === roomId
          ? {
              ...r,
              unread_count: unreadCount,
              has_mention: hasMention ?? (unreadCount > 0 && r.has_mention),
            }
          : r
      )
    );
  }, []);

  const handleRoomChanged = useCallback((fresh) => {
    setRooms((prev) => prev.map((r) => (r.id === fresh.id ? fresh : r)));
  }, []);

  const handleLeft = useCallback((roomId) => {
    setRooms((prev) => prev.filter((r) => r.id !== roomId));
    setActiveId(null);
    setDrafts((prev) => withDraft(prev, roomId, ""));
    setStars((prev) => removeStarsOfRoom(prev, roomId));
  }, []);

  const handleMuteChange = useCallback((roomId, muted) => {
    setRooms((prev) => prev.map((r) => (r.id === roomId ? { ...r, is_muted: muted } : r)));
  }, []);

  const handleBlockChange = useCallback((userId, blocked) => {
    setRooms((prev) =>
      prev.map((r) =>
        !r.is_group && r.members.some((m) => m.id === userId) ? { ...r, is_blocked: blocked } : r
      )
    );
  }, []);

  const handleRoomReady = (room) => {
    setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [room, ...prev]));
    setActiveId(room.id);
    setShowModal(false);
    requestSnapshot();
  };

  const enableNotifications = () => askPermission().then(setPermission);

  const toggleMute = () => {
    const next = !muted;
    saveMuted(next);
    setMutedState(next);
  };

  useEffect(() => {
    fetchSettings()
      .then((s) => setReceipts(s.send_receipts))
      .catch(() => {});
  }, []);

  const toggleReceipts = () => {
    const next = !receipts;
    setReceipts(next);   // optimistic; roll back if the server refuses
    updateSettings({ send_receipts: next }).catch(() => setReceipts(!next));
  };

  const sortedRooms = useMemo(() => [...rooms].sort(byPinnedThenRecent), [rooms]);
  const starredIds = useMemo(() => starredIdSet(stars), [stars]);

  const flash = useCallback((text) => {
    setNotice(text);
    setTimeout(() => setNotice(""), 3000);
  }, []);

  const togglePin = useCallback(
    async (room) => {
      const pinning = !room.pinned_at;
      if (pinning && roomsRef.current.filter((r) => r.pinned_at).length >= MAX_PINNED) {
        flash(`You can pin at most ${MAX_PINNED} chats.`);
        return;
      }
      const setPinned = (value) =>
        setRooms((prev) => prev.map((r) => (r.id === room.id ? { ...r, pinned_at: value } : r)));

      setPinned(pinning ? new Date().toISOString() : null);   // optimistic
      try {
        const data = await pinRoom(room.id, pinning);
        setPinned(data.pinned_at);
      } catch (err) {
        setPinned(room.pinned_at);   // roll back
        flash(err.response?.data?.detail || "Could not change the pin.");
      }
    },
    [flash]
  );

  const toggleArchive = useCallback(
    async (room) => {
      const archiving = !room.archived_at;
      const patch = (changes) =>
        setRooms((prev) => prev.map((r) => (r.id === room.id ? { ...r, ...changes } : r)));

      // optimistic; an archived chat is also unpinned, and closes if it was open
      patch(archiving ? { archived_at: new Date().toISOString(), pinned_at: null } : { archived_at: null });
      if (archiving && activeIdRef.current === room.id) setActiveId(null);

      try {
        const data = await archiveRoom(room.id, archiving);
        patch({ archived_at: data.archived_at });
      } catch (err) {
        patch({ archived_at: room.archived_at, pinned_at: room.pinned_at });   // roll back
        flash(err.response?.data?.detail || "Could not change the archive.");
      }
    },
    [flash]
  );

  // Stars are private to me; the list updates at once and the server confirms
  const toggleStar = useCallback(
    async (message) => {
      const starring = !starsRef.current.some((s) => s.message.id === message.id);
      setStars((prev) => (starring ? addStar(prev, message) : removeStarById(prev, message.id)));
      try {
        await starMessage(message.id, starring);
      } catch (err) {
        loadStars();   // put the list back the way the server has it
        flash(err.response?.data?.detail || "Could not change the star.");
      }
    },
    [loadStars, flash]
  );

  const selectRoom = useCallback((roomId) => {
    setJumpTarget(null);
    setActiveId(roomId);
  }, []);

  // Opens a chat and scrolls to one of its messages (used by the starred list and by search)
  const openMessage = useCallback((roomId, messageId) => {
    setActiveId(roomId);
    setJumpTarget({ roomId, id: messageId });
  }, []);

  const openStar = (star) => {
    setShowStarred(false);
    openMessage(star.message.room, star.message.id);
  };

  const handleJumpHandled = useCallback(() => setJumpTarget(null), []);

  // Muted and archived chats don't count towards the tab title
  const totalUnread = rooms.reduce(
    (n, r) => (r.is_muted || r.archived_at ? n : n + (r.unread_count || 0)),
    0
  );
  useEffect(() => {
    document.title = totalUnread > 0 ? `(${totalUnread}) Chat` : "Chat";
  }, [totalUnread]);

  const activeRoom = rooms.find((r) => r.id === activeId);

  return (
    <div className="h-dvh flex bg-gray-900 text-white">
      <aside
        className={`${activeRoom ? "hidden md:flex" : "flex"} w-full md:w-80 shrink-0 flex-col border-r border-gray-700`}
      >
        <Sidebar
          rooms={sortedRooms}
          loading={loading}
          activeId={activeId}
          user={user}
          onlineIds={onlineIds}
          permission={permission}
          muted={muted}
          receipts={receipts}
          notice={notice}
          drafts={drafts}
          onSelect={selectRoom}
          onNewChat={() => setShowModal(true)}
          onLogout={logout}
          onEnableNotifications={enableNotifications}
          onToggleMute={toggleMute}
          onToggleReceipts={toggleReceipts}
          onTogglePin={togglePin}
          onToggleArchive={toggleArchive}
          onOpenProfile={() => navigate("/profile")}
          onOpenSettings={() => navigate("/settings")}
          onOpenStarred={() => setShowStarred(true)}
          renderMessageResults={(query) => (
            <MessageSearchResults
              query={query}
              rooms={sortedRooms}
              myId={user.id}
              onOpen={(message) => openMessage(message.room, message.id)}
            />
          )}
        />
      </aside>

      <main className={`${activeRoom ? "flex" : "hidden md:flex"} flex-1 min-w-0 flex-col`}>
        {activeRoom ? (
          <ChatWindow
            key={activeRoom.id}
            room={activeRoom}
            rooms={sortedRooms}
            user={user}
            onlineIds={onlineIds}
            lastSeen={lastSeen}
            draft={drafts[activeRoom.id] || ""}
            onDraftChange={handleDraftChange}
            onBack={() => setActiveId(null)}
            onNewMessage={handleNewMessage}
            onRead={handleRead}
            onRoomChanged={handleRoomChanged}
            onLeft={handleLeft}
            onMuteChange={handleMuteChange}
            onBlockChange={handleBlockChange}
            starredIds={starredIds}
            onToggleStar={toggleStar}
            jumpTarget={jumpTarget && jumpTarget.roomId === activeRoom.id ? jumpTarget : null}
            onJumpHandled={handleJumpHandled}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center text-gray-500">
            Select a chat or start a new one
          </div>
        )}
      </main>

      {showModal && (
        <NewChatModal onClose={() => setShowModal(false)} onRoomReady={handleRoomReady} />
      )}

      {showStarred && (
        <StarredModal
          stars={stars}
          rooms={rooms}
          myId={user.id}
          onClose={() => setShowStarred(false)}
          onOpen={openStar}
          onUnstar={toggleStar}
        />
      )}
    </div>
  );
}