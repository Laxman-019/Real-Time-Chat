import { useEffect, useState } from "react";
import { fetchBlocks, unblockUser } from "../api/blocks";
import Avatar from "./Avatar";

export default function BlockedUsers() {
  const [blocked, setBlocked] = useState(null);   // null while loading
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetchBlocks()
      .then((data) => {
        if (!cancelled) setBlocked(data);
      })
      .catch(() => {
        if (!cancelled) {
          setBlocked([]);
          setError("Could not load blocked users.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const unblock = async (person) => {
    setBusyId(person.id);
    setError("");
    try {
      await unblockUser(person.id);
      setBlocked((prev) => prev.filter((p) => p.id !== person.id));
    } catch {
      setError("Could not unblock this person.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="mt-8 pt-6 border-t border-gray-700">
      <h2 className="font-semibold mb-1">Blocked users</h2>
      <p className="text-xs text-gray-500 mb-3">
        Blocked people can't message you or see when you're online.
      </p>

      {blocked === null && <p className="text-sm text-gray-400">Loading...</p>}
      {blocked && blocked.length === 0 && !error && (
        <p className="text-sm text-gray-400">You haven't blocked anyone.</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-400 mb-2">
          {error}
        </p>
      )}

      {blocked && blocked.length > 0 && (
        <ul className="space-y-2">
          {blocked.map((person) => (
            <li key={person.id} className="flex items-center gap-3">
              <Avatar
                name={person.display_name || person.username}
                src={person.avatar_url}
                size="w-9 h-9"
              />
              <div className="flex-1 min-w-0">
                <p className="truncate">{person.display_name || person.username}</p>
                {person.display_name && (
                  <p className="text-xs text-gray-400 truncate">@{person.username}</p>
                )}
              </div>
              <button
                onClick={() => unblock(person)}
                disabled={busyId === person.id}
                className="px-3 py-1 rounded bg-gray-700 hover:bg-gray-600 text-sm disabled:opacity-50"
              >
                Unblock
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}