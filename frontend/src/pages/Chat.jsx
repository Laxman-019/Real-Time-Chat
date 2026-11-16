import { useCallback, useEffect, useState } from "react";
import { fetchRooms } from "../api/chat";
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
  const { onlineIds, requestSnapshot } = usePresence();

  useEffect(() => {
    fetchRooms()
      .then((data) => setRooms([...data].sort(byRecent)))
      .finally(() => setLoading(false));
  }, []);

  const handleNewMessage = useCallback((roomId, message) => {
    setRooms((prev) => {
      const target = prev.find((r) => r.id === roomId);
      if (!target) return prev;
      return [{ ...target, last_message: message }, ...prev.filter((r) => r.id !== roomId)];
    });
  }, []);

  const handleRoomReady = (room) => {
    setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [room, ...prev]));
    setActiveId(room.id);
    setShowModal(false);
    requestSnapshot(); 
  };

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