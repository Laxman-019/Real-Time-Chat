import { useEffect, useState } from "react";
import { createGroup, fetchUsers, startPrivateChat } from "../api/chat";
import Avatar from "./Avatar";

const getError = (err) =>
  err.response?.data?.detail ||
  Object.values(err.response?.data || {}).flat().join(" ") ||
  "Something went wrong. Try again.";

const shownName = (u) => u.display_name || u.username;

export default function NewChatModal({ onClose, onRoomReady }) {
  const [tab, setTab] = useState("private");
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [selected, setSelected] = useState(new Set());

  useEffect(() => {
    fetchUsers()
      .then(setUsers)
      .catch(() => setError("Could not load users."))
      .finally(() => setLoading(false));
  }, []);

  const startPrivate = async (userId) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      onRoomReady(await startPrivateChat(userId));
    } catch (err) {
      setError(getError(err));
      setBusy(false);
    }
  };

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const submitGroup = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onRoomReady(await createGroup(groupName.trim(), [...selected]));
    } catch (err) {
      setError(getError(err));
      setBusy(false);
    }
  };

  const tabClass = (name) =>
    `flex-1 py-2 text-sm font-semibold ${
      tab === name ? "border-b-2 border-blue-500 text-white" : "text-gray-400"
    }`;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4" onClick={onClose}>
      <div
        className="bg-gray-800 w-full max-w-md rounded-xl max-h-[80vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex border-b border-gray-700">
          <button className={tabClass("private")} onClick={() => setTab("private")}>Private chat</button>
          <button className={tabClass("group")} onClick={() => setTab("group")}>New group</button>
        </div>

        {error && <p className="px-4 pt-3 text-red-400 text-sm">{error}</p>}

        {tab === "group" ? (
          <form onSubmit={submitGroup} className="flex flex-col min-h-0">
            <input
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Group name"
              maxLength={100}
              className="m-4 p-3 rounded bg-gray-700 outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="flex-1 overflow-y-auto px-4">
              {users.map((u) => (
                <label key={u.id} className="flex items-center gap-3 py-2 cursor-pointer">
                  <input type="checkbox" checked={selected.has(u.id)} onChange={() => toggle(u.id)} />
                  <Avatar name={shownName(u)} src={u.avatar_url} size="w-8 h-8" />
                  <span>{shownName(u)}</span>
                  {u.display_name && <span className="text-xs text-gray-400">@{u.username}</span>}
                </label>
              ))}
            </div>
            <button
              disabled={busy || !groupName.trim() || selected.size === 0}
              className="m-4 py-2 rounded bg-blue-600 hover:bg-blue-700 font-semibold disabled:opacity-50"
            >
              {busy ? "Creating..." : `Create group (${selected.size} selected)`}
            </button>
          </form>
        ) : (
          <div className="flex-1 overflow-y-auto p-2">
            {loading && <p className="p-3 text-gray-400 text-sm">Loading users...</p>}
            {!loading && users.length === 0 && (
              <p className="p-3 text-gray-400 text-sm">No other users yet. Register another account to test.</p>
            )}
            {users.map((u) => (
              <button
                key={u.id}
                onClick={() => startPrivate(u.id)}
                disabled={busy}
                className="w-full flex items-center gap-3 p-3 rounded hover:bg-gray-700 text-left disabled:opacity-50"
              >
                <Avatar name={shownName(u)} src={u.avatar_url} />
                <span>{shownName(u)}</span>
                {u.display_name && <span className="text-xs text-gray-400">@{u.username}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}