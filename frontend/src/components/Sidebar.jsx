import { useState } from "react";
import { partitionRooms } from "../utils/archive";
import { attachmentLabel } from "../utils/media";
import { isRoomOnline, roomAvatarUrl } from "../utils/rooms";
import Avatar from "./Avatar";

function matches(room, q) {
  if ((room.display_name || "").toLowerCase().includes(q)) return true;
  if (room.members.some((m) => m.username.toLowerCase().includes(q))) return true;
  const last = room.last_message;
  return Boolean(last && !last.is_deleted && last.text.toLowerCase().includes(q));
}

export default function Sidebar({
  rooms, activeId, loading, user, onlineIds, permission, muted, receipts, notice, drafts = {},
  onSelect, onNewChat, onLogout, onEnableNotifications, onToggleMute, onToggleReceipts,
  onTogglePin, onToggleArchive = () => {}, onOpenProfile, onOpenSettings, onOpenStarred,
  renderMessageResults,
}) {
  const [query, setQuery] = useState("");
  const [viewArchived, setViewArchived] = useState(false);

  const q = query.trim().toLowerCase();
  const searching = q.length > 0;
  const { active, archived, archivedUnread } = partitionRooms(rooms);

  // Leave the archive view once nothing is archived any more, so a chat archived later
  // doesn't throw you straight into it
  if (viewArchived && archived.length === 0) setViewArchived(false);

  const showArchivedView = viewArchived && !searching;
  const visible = searching
    ? rooms.filter((r) => matches(r, q))   // searching covers archived chats too
    : showArchivedView
    ? archived
    : active;
  const myName = user.display_name || user.username;

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 flex items-center justify-between gap-2 border-b border-gray-700">
        <button
          onClick={onOpenProfile}
          title="Edit your profile"
          className="flex items-center gap-3 min-w-0 text-left hover:opacity-80"
        >
          <Avatar name={myName} src={user.avatar_url} />
          <span className="font-semibold truncate">{myName}</span>
        </button>
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={onOpenStarred}
            aria-label="Starred messages"
            title="Starred messages"
            className="text-gray-400 hover:text-yellow-300"
          >
            ⭐
          </button>
          <button
            onClick={onOpenSettings}
            aria-label="Settings"
            title="Settings"
            className="text-gray-400 hover:text-white"
          >
            ⚙
          </button>
          <button onClick={onLogout} className="text-sm text-gray-400 hover:text-red-400">
            Logout
          </button>
        </div>
      </div>

      <div className="p-3 space-y-2">
        <button
          onClick={onNewChat}
          className="w-full py-2 rounded bg-blue-600 hover:bg-blue-700 font-semibold"
        >
          + New chat
        </button>

        <div className="relative">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
            placeholder="Search chats"
            className="w-full p-2 pr-8 rounded bg-gray-800 text-sm outline-none focus:ring-2 focus:ring-blue-500"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
            >
              ×
            </button>
          )}
        </div>

        <div className="flex items-center justify-between text-xs text-gray-400">
          <button onClick={onToggleMute} className="hover:text-white">
            {muted ? "🔕 Sound off" : "🔔 Sound on"}
          </button>
          {permission === "default" && (
            <button onClick={onEnableNotifications} className="text-blue-400 hover:text-blue-300">
              Enable desktop alerts
            </button>
          )}
          {permission === "granted" && <span>Desktop alerts on</span>}
          {permission === "denied" && (
            <span title="Allow notifications for this site in your browser settings">
              Alerts blocked
            </span>
          )}
        </div>

        <button
          onClick={onToggleReceipts}
          title="When off, others can't see when you've read their messages"
          className="text-xs text-gray-400 hover:text-white"
        >
          {receipts ? "✓✓ Read receipts on" : "✓ Read receipts off"}
        </button>

        {notice && <p className="text-xs text-yellow-300">{notice}</p>}
      </div>

      <div className="flex-1 overflow-y-auto">
        {!loading && !searching && !showArchivedView && archived.length > 0 && (
          <button
            onClick={() => setViewArchived(true)}
            className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-800 border-b border-gray-800"
          >
            <span className="w-10 h-10 shrink-0 rounded-full bg-gray-700 flex items-center justify-center">
              📦
            </span>
            <span className="flex-1 font-medium">Archived chats</span>
            <span className="text-sm text-gray-400">{archived.length}</span>
            {archivedUnread > 0 && (
              <span className="shrink-0 min-w-5 h-5 px-1.5 rounded-full bg-gray-600 text-xs font-semibold flex items-center justify-center">
                {archivedUnread > 99 ? "99+" : archivedUnread}
              </span>
            )}
          </button>
        )}

        {showArchivedView && (
          <button
            onClick={() => setViewArchived(false)}
            className="w-full px-4 py-3 text-left text-sm text-blue-400 hover:bg-gray-800 border-b border-gray-800"
          >
            ← Back to chats
          </button>
        )}

        {loading && <p className="p-4 text-gray-400 text-sm">Loading chats...</p>}

        {!loading && rooms.length === 0 && (
          <p className="p-4 text-gray-400 text-sm">No chats yet. Start one with "New chat".</p>
        )}

        {!loading && !searching && !showArchivedView && active.length === 0 && archived.length > 0 && (
          <p className="p-4 text-gray-400 text-sm">All your chats are archived.</p>
        )}

        {!loading && searching && visible.length === 0 && (
          <p className="p-4 text-gray-400 text-sm">No chats match "{query.trim()}".</p>
        )}

        {visible.map((room) => {
          const last = room.last_message;
          const unread = room.unread_count || 0;
          const pinned = Boolean(room.pinned_at);
          const archivedRoom = Boolean(room.archived_at);
          const draft = (drafts[room.id] || "").trim();
          const lastBody = last
            ? last.text || attachmentLabel(last.attachment_type, last.attachment_name)
            : "";
          const preview = !last
            ? "No messages yet"
            : last.is_deleted
            ? "This message was deleted"
            : last.is_system
            ? last.text
            : `${last.sender.id === user.id ? "You: " : ""}${lastBody}`;

          return (
            <div
              key={room.id}
              className={`group relative hover:bg-gray-800 ${
                room.id === activeId ? "bg-gray-800" : ""
              }`}
            >
              <button
                onClick={() => onSelect(room.id)}
                className="w-full flex items-center gap-3 px-4 py-3 text-left"
              >
                <Avatar
                  name={room.display_name || "?"}
                  src={roomAvatarUrl(room, user.id)}
                  online={isRoomOnline(room, user.id, onlineIds)}
                />
                <div className="flex-1 min-w-0">
                  <p className={`truncate ${unread > 0 ? "font-bold" : "font-medium"}`}>
                    {room.display_name}
                    {room.is_muted && <span className="ml-1 text-xs text-gray-500">🔕</span>}
                    {searching && archivedRoom && (
                      <span className="ml-2 text-[10px] uppercase text-gray-500">Archived</span>
                    )}
                  </p>
                  <p className={`text-sm truncate ${unread > 0 ? "text-gray-200" : "text-gray-400"}`}>
                    {draft ? (
                      <>
                        <span className="text-red-400">Draft: </span>
                        {draft}
                      </>
                    ) : (
                      preview
                    )}
                  </p>
                </div>
                {pinned && (
                  <span className="shrink-0 text-xs" title="Pinned">
                    📌
                  </span>
                )}
                {room.has_mention && unread > 0 && (
                  <span
                    title="You were mentioned"
                    className="shrink-0 w-5 h-5 rounded-full bg-yellow-500 text-black text-xs font-bold flex items-center justify-center"
                  >
                    @
                  </span>
                )}
                {unread > 0 && (
                  <span
                    className={`shrink-0 min-w-5 h-5 px-1.5 rounded-full text-xs font-semibold flex items-center justify-center ${
                      room.is_muted ? "bg-gray-600" : "bg-blue-600"
                    }`}
                  >
                    {unread > 99 ? "99+" : unread}
                  </span>
                )}
              </button>

              {!archivedRoom && (
                <button
                  onClick={() => onTogglePin(room)}
                  aria-label={pinned ? "Unpin chat" : "Pin chat"}
                  title={pinned ? "Unpin chat" : "Pin chat"}
                  className="absolute top-1 right-2 px-1.5 rounded bg-gray-700 text-[10px] text-gray-300 hover:text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-60"
                >
                  {pinned ? "Unpin" : "Pin"}
                </button>
              )}
              <button
                onClick={() => onToggleArchive(room)}
                aria-label={archivedRoom ? "Unarchive chat" : "Archive chat"}
                title={archivedRoom ? "Unarchive chat" : "Archive chat"}
                className="absolute bottom-1 right-2 px-1.5 rounded bg-gray-700 text-[10px] text-gray-300 hover:text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-60"
              >
                {archivedRoom ? "Unarchive" : "Archive"}
              </button>
            </div>
          );
        })}

        {searching && renderMessageResults?.(query.trim())}
      </div>
    </div>
  );
}