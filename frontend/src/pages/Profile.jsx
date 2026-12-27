import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { fetchProfile, saveProfile } from "../api/profile";
import Avatar from "../components/Avatar";
import { useAuth } from "../context/auth";
import BlockedUsers from "../components/BlockedUsers";

const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];  
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const MAX_NAME = 50;   
const MAX_BIO = 200;

const getError = (err) =>
  err.response?.data?.detail ||
  Object.values(err.response?.data || {}).flat().join(" ") ||
  "Something went wrong. Try again.";

export default function Profile() {
  const { refreshUser } = useAuth();
  const fileInputRef = useRef(null);

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [file, setFile] = useState(null);       
  const [removed, setRemoved] = useState(false); 
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetchProfile()
      .then((data) => {
        if (cancelled) return;
        setProfile(data);
        setDisplayName(data.display_name);
        setBio(data.bio);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load your profile.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const previewUrl = useMemo(() => (file ? URL.createObjectURL(file) : ""), [file]);
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl]
  );

  const serverAvatar = profile?.avatar_url || "";
  const shownAvatar = file ? previewUrl : removed ? "" : serverAvatar;
  const dirty = Boolean(
    profile &&
      (displayName.trim() !== profile.display_name ||
        bio.trim() !== profile.bio ||
        file !== null ||
        removed)
  );

  const pickFile = (e) => {
    const picked = e.target.files?.[0];
    e.target.value = "";  
    if (!picked) return;
    if (!AVATAR_TYPES.includes(picked.type)) {
      setError("Only JPG, PNG and WebP photos are allowed.");
      return;
    }
    if (picked.size > MAX_AVATAR_BYTES) {
      setError("Photo is too large (max 2 MB).");
      return;
    }
    setError("");
    setSaved(false);
    setFile(picked);
    setRemoved(false);
  };

  const removePhoto = () => {
    setFile(null);
    setRemoved(Boolean(serverAvatar));
    setSaved(false);
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const updated = await saveProfile({
        displayName: displayName.trim(),
        bio: bio.trim(),
        avatarFile: file,
        removeAvatar: removed,
      });
      setProfile(updated);
      setDisplayName(updated.display_name);
      setBio(updated.bio);
      setFile(null);
      setRemoved(false);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
      await refreshUser();
    } catch (err) {
      setError(getError(err));
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    "w-full p-3 rounded bg-gray-700 text-white outline-none focus:ring-2 focus:ring-blue-500";

  return (
    <div className="min-h-screen bg-gray-900 text-white px-4 py-8">
      <div className="mx-auto w-full max-w-md bg-gray-800 rounded-xl p-6">
        <div className="flex items-center justify-between mb-5">
          <h1 className="text-xl font-bold">Your profile</h1>
          <Link to="/" className="text-sm text-blue-400 hover:text-blue-300">
            ← Back to chats
          </Link>
        </div>

        {loading && <p className="text-gray-400 text-sm">Loading profile...</p>}
        {!loading && !profile && (
          <p role="alert" className="text-red-400 text-sm">
            {error || "Could not load your profile."}
          </p>
        )}

        {profile && (
          <form onSubmit={submit} className="space-y-5">
            <div className="flex items-center gap-4">
              <Avatar
                name={displayName.trim() || profile.username}
                src={shownAvatar}
                size="w-20 h-20"
              />
              <div className="space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={pickFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-2 rounded bg-gray-700 hover:bg-gray-600 text-sm"
                >
                  Change photo
                </button>
                {shownAvatar && (
                  <button
                    type="button"
                    onClick={removePhoto}
                    className="block text-xs text-gray-400 hover:text-red-400"
                  >
                    Remove photo
                  </button>
                )}
                <p className="text-xs text-gray-500">JPG, PNG or WebP, up to 2 MB</p>
              </div>
            </div>

            <div>
              <label htmlFor="display-name" className="block text-sm text-gray-300 mb-1">
                Display name
              </label>
              <input
                id="display-name"
                value={displayName}
                maxLength={MAX_NAME}
                placeholder={profile.username}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  setSaved(false);
                }}
                className={inputClass}
              />
              <p className="mt-1 text-xs text-gray-500">
                {displayName.length}/{MAX_NAME} · shown instead of your username
              </p>
            </div>

            <div>
              <label htmlFor="bio" className="block text-sm text-gray-300 mb-1">
                Bio
              </label>
              <textarea
                id="bio"
                rows={3}
                value={bio}
                maxLength={MAX_BIO}
                onChange={(e) => {
                  setBio(e.target.value);
                  setSaved(false);
                }}
                className={`${inputClass} resize-none`}
              />
              <p className="mt-1 text-xs text-gray-500">
                {bio.length}/{MAX_BIO}
              </p>
            </div>

            <div className="text-sm text-gray-400">
              <p>@{profile.username}</p>
              <p>{profile.email}</p>
            </div>

            {error && (
              <p role="alert" className="text-red-400 text-sm">
                {error}
              </p>
            )}
            {saved && <p className="text-green-400 text-sm">Profile saved</p>}

            <button
              type="submit"
              disabled={!dirty || saving}
              className="w-full p-3 rounded bg-blue-600 hover:bg-blue-700 font-semibold disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save changes"}
            </button>
          </form>
        )}

        {profile && <BlockedUsers />}
      </div>
    </div>
  );
}