import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { changePassword, deleteAccount } from "../api/account";
import { useAuth } from "../context/auth";
import { getThemePreference, setThemePreference } from "../utils/theme";

const THEME_OPTIONS = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "system", label: "System" },
];

const getError = (err) =>
  err.response?.data?.detail ||
  Object.values(err.response?.data || {}).flat().join(" ") ||
  "Something went wrong. Try again.";

const inputClass =
  "w-full p-3 rounded bg-gray-700 text-white outline-none focus:ring-2 focus:ring-blue-500";

export default function Settings() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [theme, setTheme] = useState(getThemePreference);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwDone, setPwDone] = useState(false);

  const [deleting, setDeleting] = useState(false);   // the confirmation form is open
  const [typedName, setTypedName] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [delBusy, setDelBusy] = useState(false);
  const [delError, setDelError] = useState("");

  const pickTheme = (value) => {
    setTheme(value);
    setThemePreference(value);
  };

  const editPassword = (setter) => (e) => {
    setter(e.target.value);
    setPwDone(false);
  };

  const submitPassword = async (e) => {
    e.preventDefault();
    setPwDone(false);
    if (next !== confirm) {
      setPwError("The new passwords don't match.");
      return;
    }
    if (next === current) {
      setPwError("Choose a password different from your current one.");
      return;
    }
    setPwBusy(true);
    setPwError("");
    try {
      await changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      setPwDone(true);
    } catch (err) {
      setPwError(getError(err));
    } finally {
      setPwBusy(false);
    }
  };

  const canDelete = typedName.trim() === user.username && deletePassword.length > 0 && !delBusy;

  const submitDelete = async (e) => {
    e.preventDefault();
    if (!canDelete) return;
    setDelBusy(true);
    setDelError("");
    try {
      await deleteAccount(deletePassword);
      logout();
      navigate("/login", { replace: true });
    } catch (err) {
      setDelError(getError(err));
      setDelBusy(false);
    }
  };

  const closeDelete = () => {
    setDeleting(false);
    setTypedName("");
    setDeletePassword("");
    setDelError("");
  };

  return (
    <div className="min-h-screen bg-gray-900 text-white px-4 py-8">
      <div className="mx-auto w-full max-w-md bg-gray-800 rounded-xl p-6 space-y-8">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold">Settings</h1>
          <Link to="/" className="text-sm text-blue-400 hover:text-blue-300">
            ← Back to chats
          </Link>
        </div>

        <section>
          <h2 className="font-semibold mb-3">Appearance</h2>
          <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
            {THEME_OPTIONS.map((option) => (
              <label
                key={option.value}
                className={`cursor-pointer text-center py-2 rounded border text-sm ${
                  theme === option.value
                    ? "border-blue-500 bg-blue-600/20"
                    : "border-gray-700 hover:bg-gray-700"
                }`}
              >
                <input
                  type="radio"
                  name="theme"
                  value={option.value}
                  checked={theme === option.value}
                  onChange={() => pickTheme(option.value)}
                  className="sr-only"
                />
                {option.label}
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-gray-500">
            "System" follows your device. The choice is saved in this browser.
          </p>
        </section>

        <section className="pt-6 border-t border-gray-700">
          <h2 className="font-semibold mb-3">Change password</h2>
          <form onSubmit={submitPassword} className="space-y-3">
            <div>
              <label htmlFor="current-password" className="block text-sm text-gray-300 mb-1">
                Current password
              </label>
              <input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={editPassword(setCurrent)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="new-password" className="block text-sm text-gray-300 mb-1">
                New password
              </label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={editPassword(setNext)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="confirm-password" className="block text-sm text-gray-300 mb-1">
                Confirm new password
              </label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={editPassword(setConfirm)}
                className={inputClass}
              />
            </div>

            {pwError && (
              <p role="alert" className="text-red-400 text-sm">
                {pwError}
              </p>
            )}
            {pwDone && <p className="text-green-400 text-sm">Password changed.</p>}

            <button
              type="submit"
              disabled={pwBusy || !current || !next || !confirm}
              className="w-full p-3 rounded bg-blue-600 hover:bg-blue-700 font-semibold disabled:opacity-50"
            >
              {pwBusy ? "Changing..." : "Change password"}
            </button>
            <p className="text-xs text-gray-500">
              Other devices where you're signed in stay signed in until their session expires.
            </p>
          </form>
        </section>

        <section className="pt-6 border-t border-gray-700">
          <h2 className="font-semibold mb-1 text-red-400">Delete account</h2>
          <p className="text-sm text-gray-400 mb-3">
            Permanently deletes your profile, your messages, the files you sent and your private
            chats. In groups you leave, and your messages are removed. This can't be undone.
          </p>

          {!deleting ? (
            <button
              type="button"
              onClick={() => setDeleting(true)}
              className="px-4 py-2 rounded border border-red-500/50 text-red-400 hover:bg-red-500/10 text-sm"
            >
              Delete my account…
            </button>
          ) : (
            <form onSubmit={submitDelete} className="space-y-3">
              <div>
                <label htmlFor="confirm-username" className="block text-sm text-gray-300 mb-1">
                  Type your username ({user.username}) to confirm
                </label>
                <input
                  id="confirm-username"
                  autoComplete="off"
                  value={typedName}
                  onChange={(e) => setTypedName(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="delete-password" className="block text-sm text-gray-300 mb-1">
                  Confirm with your password
                </label>
                <input
                  id="delete-password"
                  type="password"
                  autoComplete="current-password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  className={inputClass}
                />
              </div>

              {delError && (
                <p role="alert" className="text-red-400 text-sm">
                  {delError}
                </p>
              )}

              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={!canDelete}
                  className="px-4 py-2 rounded bg-red-600 hover:bg-red-700 text-[#fff] text-sm font-semibold disabled:opacity-50"
                >
                  {delBusy ? "Deleting..." : "Delete account permanently"}
                </button>
                <button
                  type="button"
                  onClick={closeDelete}
                  disabled={delBusy}
                  className="px-4 py-2 rounded bg-gray-700 hover:bg-gray-600 text-sm"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}