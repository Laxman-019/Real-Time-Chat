import { useState } from "react";
import {
  addGroupMembers, fetchUsers, leaveGroup, removeGroupMember, renameGroup,
} from "../api/chat";
import Avatar from "./Avatar";

const getError = (err) =>
  err.response?.data?.detail ||
  Object.values(err.response?.data || {}).flat().join(" ") ||
  "Something went wrong. Try again.";

export default function GroupInfoModal({ room, user, onlineIds, onClose, onRoomChanged, onLeft }) {
  const isAdmin = room.created_by === user.id;
  const [name, setName] = useState(room.name);
  const [editingName, setEditingName] = useState(false);
  const [adding, setAdding] = useState(false);
  const [candidates, setCandidates] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      return await fn();
    } catch (err) {
      setError(getError(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const startRename = () => {
    setName(room.name);
    setEditingName(true);
  };

  const saveName = async () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === room.name) {
      setEditingName(false);
      return;
    }
    const updated = await run(() => renameGroup(room.id, trimmed));
    if (updated) {
      onRoomChanged(updated);
      setEditingName(false);
    }
  };

  const openAdd = async () => {
    setAdding(true);
    setError("");
    try {
      const users = await fetchUsers();
      const memberIds = new Set(room.members.map((m) => m.id));
      setCandidates(users.filter((u) => !memberIds.has(u.id)));
    } catch {
      setError("Could not load users.");
    }
  };

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const submitAdd = async () => {
    const updated = await run(() => addGroupMembers(room.id, [...selected]));
    if (updated) {
      onRoomChanged(updated);
      setAdding(false);
      setSelected(new Set());
    }
  };

  const remove = async (member) => {
    if (!window.confirm(`Remove ${member.username} from the group?`)) return;
    const updated = await run(() => removeGroupMember(room.id, member.id));
    if (updated) onRoomChanged(updated);
  };

  const leave = async () => {
    if (!window.confirm("Leave this group?")) return;
    const ok = await run(async () => {
      await leaveGroup(room.id);
      return true;
    });
    if (ok) {
      onLeft(room.id);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 px-4"
      onClick={onClose}
    >
      <div
        className="bg-gray-800 w-full max-w-md rounded-xl max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-gray-700 flex items-center justify-between gap-3">
          {editingName ? (
            <input
              autoFocus
              value={name}
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveName();
                if (e.key === "Escape") setEditingName(false);
              }}
              className="flex-1 p-2 rounded bg-gray-700 outline-none focus:ring-2 focus:ring-blue-500"
            />
          ) : (
            <h2 className="font-semibold text-lg truncate">{room.name}</h2>
          )}
          {isAdmin &&
            (editingName ? (
              <button
                onClick={saveName}
                disabled={busy}
                className="text-sm text-blue-400 hover:text-blue-300 disabled:opacity-50"
              >
                Save
              </button>
            ) : (
              <button onClick={startRename} className="text-sm text-blue-400 hover:text-blue-300">
                Rename
              </button>
            ))}
        </div>

        {error && <p className="px-4 pt-3 text-red-400 text-sm">{error}</p>}

        <div className="flex-1 overflow-y-auto">
          <p className="px-4 pt-3 pb-1 text-xs uppercase text-gray-400">
            {room.members.length} members
          </p>
          {room.members.map((m) => (
            <div key={m.id} className="flex items-center gap-3 px-4 py-2">
              <Avatar
                name={m.display_name || m.username}
                src={m.avatar_url}
                size="w-9 h-9"
                online={onlineIds.has(m.id)}
              />
              <div className="flex-1 min-w-0">
                <p className="truncate">
                  {m.display_name || m.username}
                  {m.id === user.id && " (you)"}
                </p>
                {m.id === room.created_by && <p className="text-xs text-blue-300">Admin</p>}
              </div>
              {isAdmin && m.id !== user.id && (
                <button
                  onClick={() => remove(m)}
                  disabled={busy}
                  className="text-xs text-gray-400 hover:text-red-400 disabled:opacity-50"
                >
                  Remove
                </button>
              )}
            </div>
          ))}

          {adding && (
            <div className="border-t border-gray-700 mt-2">
              <p className="px-4 pt-3 pb-1 text-xs uppercase text-gray-400">Add people</p>
              {candidates.length === 0 && (
                <p className="px-4 py-2 text-sm text-gray-400">No one else to add.</p>
              )}
              {candidates.map((u) => (
                <label key={u.id} className="flex items-center gap-3 px-4 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selected.has(u.id)}
                    onChange={() => toggle(u.id)}
                  />
                  <Avatar name={u.display_name || u.username} src={u.avatar_url} size="w-8 h-8" />
                  <span>{u.display_name || u.username}</span>
                </label>
              ))}
              <div className="p-3 flex gap-2">
                <button
                  onClick={submitAdd}
                  disabled={busy || selected.size === 0}
                  className="px-3 py-2 rounded bg-blue-600 hover:bg-blue-700 text-sm font-semibold disabled:opacity-50"
                >
                  Add ({selected.size})
                </button>
                <button
                  onClick={() => {
                    setAdding(false);
                    setSelected(new Set());
                  }}
                  className="px-3 py-2 rounded bg-gray-700 hover:bg-gray-600 text-sm"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="p-3 border-t border-gray-700 flex gap-2">
          {isAdmin && !adding && (
            <button
              onClick={openAdd}
              className="px-3 py-2 rounded bg-blue-600 hover:bg-blue-700 text-sm font-semibold"
            >
              + Add members
            </button>
          )}
          <button
            onClick={leave}
            disabled={busy}
            className="px-3 py-2 rounded bg-gray-700 hover:bg-gray-600 text-sm text-red-400 disabled:opacity-50"
          >
            Leave group
          </button>
          <button
            onClick={onClose}
            className="ml-auto px-3 py-2 rounded bg-gray-700 hover:bg-gray-600 text-sm"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}