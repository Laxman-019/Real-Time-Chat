import { useCallback, useEffect, useRef, useState } from "react";
import { fetchRoom, fetchRooms } from "../api/chat";
import ChatWindow from "../components/ChatWindow";
import NewChatModal from "../components/NewChatModal";
import Sidebar from "../components/Sidebar";
import { useAuth } from "../context/AuthContext";
import usePresence from "../hooks/usePresence";

const lastActivity = (room) => room.last_message?.timestamp || room.created_at;
const byRecent = (a, b) => new Date(lastActivity(b)) - new Date(lastActivity(a));

export default function Chat() {
  const { user, logout } = useAuth();
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState(null);
  const [showModal, setShowModal] = useState(false);

 
  const activeIdRef = useRef(null);
  const roomsRef = useRef([]);
  const fetchingRef = useRef(new Set());
  const snapshotRef = useRef(() => {});

  useEffect(() => { activeIdRef.current = activeId; }, [activeId]);
  useEffect(() => { roomsRef.current = rooms; }, [rooms]);

  const loadRooms = useCallback(
    () =>
      fetchRooms()
        .then((data) => setRooms([...data].sort(byRecent)))
        .catch(() => {}),
    []
  );

  useEffect(() => {
    loadRooms().finally(() => setLoading(false));
  }, [loadRooms]);


  const ensureRoom = useCallback(async (roomId) => {
    if (roomsRef.current.some((r) => r.id === roomId)) return;
    if (fetchingRef.current.has(roomId)) return;
    fetchingRef.current.add(roomId);
    try {
      const room = await fetchRoom(roomId);   
      setRooms((prev) =>
        prev.some((r) => r.id === room.id) ? prev : [room, ...prev].sort(byRecent)
      );
      snapshotRef.current();                 
    } catch {
      
    } finally {
      fetchingRef.current.delete(roomId);
    }
  }, []);

  const handleUserEvent = useCallback(
    (event) => {
      if (event.type === "room_created") {
        ensureRoom(event.room_id);
      } else if (event.type === "room_read") {
        setRooms((prev) =>
          prev.map((r) => (r.id === event.room_id ? { ...r, unread_count: event.unread_count } : r))
        );
      } else if (event.type === "room_message") {
        const msg = event.message;
        if (!roomsRef.current.some((r) => r.id === msg.room)) {
          ensureRoom(msg.room);
          return;
        }
        const fromMe = msg.sender.id === user.id;
        const watching =
          activeIdRef.current === msg.room && document.visibilityState === "visible";

        setRooms((prev) => {
          const target = prev.find((r) => r.id === msg.room);
          if (!target) return prev;
          const unread = fromMe || watching ? target.unread_count || 0 : (target.unread_count || 0) + 1;
          return [
            { ...target, last_message: msg, unread_count: unread },
            ...prev.filter((r) => r.id !== msg.room),
          ];
        });
      }
    },
    [ensureRoom, user.id]
  );

  const { onlineIds, requestSnapshot, status } = usePresence(handleUserEvent);

  useEffect(() => { snapshotRef.current = requestSnapshot; }, [requestSnapshot]);

  
  const prevStatus = useRef(status);
  useEffect(() => {
    if (status === "open" && prevStatus.current === "reconnecting") loadRooms();
    prevStatus.current = status;
  }, [status, loadRooms]);

  
  const handleNewMessage = useCallback((roomId, message) => {
    setRooms((prev) => {
      const target = prev.find((r) => r.id === roomId);
      if (!target) return prev;
      return [{ ...target, last_message: message }, ...prev.filter((r) => r.id !== roomId)];
    });
  }, []);

  const handleRead = useCallback((roomId, unreadCount) => {
    setRooms((prev) =>
      prev.map((r) => (r.id === roomId ? { ...r, unread_count: unreadCount } : r))
    );
  }, []);

  const handleRoomReady = (room) => {
    setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [room, ...prev]));
    setActiveId(room.id);
    setShowModal(false);
    requestSnapshot();
  };

  const totalUnread = rooms.reduce((n, r) => n + (r.unread_count || 0), 0);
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
          rooms={rooms}
          loading={loading}
          activeId={activeId}
          user={user}
          onlineIds={onlineIds}
          onSelect={setActiveId}
          onNewChat={() => setShowModal(true)}
          onLogout={logout}
        />
      </aside>

      <main className={`${activeRoom ? "flex" : "hidden md:flex"} flex-1 min-w-0 flex-col`}>
        {activeRoom ? (
          <ChatWindow
            key={activeRoom.id}
            room={activeRoom}
            user={user}
            onlineIds={onlineIds}
            onBack={() => setActiveId(null)}
            onNewMessage={handleNewMessage}
            onRead={handleRead}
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
    </div>
  );
}