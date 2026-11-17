import Avatar from "./Avatar";
import { isRoomOnline } from "../utils/rooms";

export default function Sidebar({ rooms, activeId, loading, user, onlineIds, onSelect, onNewChat, onLogout }) {
  return (
    <div className="flex flex-col h-full">
      <div className="p-4 flex items-center justify-between border-b border-gray-700">
        <div className="flex items-center gap-3">
          <Avatar name={user.username} />
          <span className="font-semibold">{user.username}</span>
        </div>
        <button onClick={onLogout} className="text-sm text-gray-400 hover:text-red-400">
          Logout
        </button>
      </div>

      <div className="p-3">
        <button
          onClick={onNewChat}
          className="w-full py-2 rounded bg-blue-600 hover:bg-blue-700 font-semibold"
        >
          + New chat
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading && <p className="p-4 text-gray-400 text-sm">Loading chats...</p>}

        {!loading && rooms.length === 0 && (
          <p className="p-4 text-gray-400 text-sm">No chats yet. Start one with "New chat".</p>
        )}

        {rooms.map((room) => {
          const last = room.last_message;
          const unread = room.unread_count || 0;
          const preview = last
            ? `${last.sender.id === user.id ? "You: " : ""}${last.text}`
            : "No messages yet";

          return (
            <button
              key={room.id}
              onClick={() => onSelect(room.id)}
              className={`w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-800 ${
                room.id === activeId ? "bg-gray-800" : ""
              }`}
            >
              <Avatar name={room.display_name || "?"} online={isRoomOnline(room, user.id, onlineIds)} />
              <div className="flex-1 min-w-0">
                <p className={`truncate ${unread > 0 ? "font-bold" : "font-medium"}`}>
                  {room.display_name}
                </p>
                <p className={`text-sm truncate ${unread > 0 ? "text-gray-200" : "text-gray-400"}`}>
                  {preview}
                </p>
              </div>
              {unread > 0 && (
                <span className="shrink-0 min-w-5 h-5 px-1.5 rounded-full bg-blue-600 text-xs font-semibold flex items-center justify-center">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}