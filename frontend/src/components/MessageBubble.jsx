import { useState } from "react";
import { formatSize, mediaUrl } from "../utils/media";

export default function MessageBubble({
  message, isMine, myId, showSender, onDelete, onEdit, onReply, onJumpTo,
  seenBy, showSeenLabel, onMediaLoad,
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const time = new Date(message.timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  const deleted = message.is_deleted;
  const canAct = isMine && !deleted;
  const hasAttachment = !deleted && Boolean(message.attachment_url);
  const isImage = hasAttachment && message.attachment_type?.startsWith("image/");
  const fileUrl = hasAttachment ? mediaUrl(message.attachment_url) : "";
  const reply = message.reply_to;

  const startEdit = () => {
    setDraft(message.text);
    setEditing(true);
  };

  const save = async () => {
    const trimmed = draft.trim();
    if (!trimmed || trimmed === message.text) {
      setEditing(false);
      return;
    }
    setSaving(true);
    const ok = await onEdit(message, trimmed);
    setSaving(false);
    if (ok) setEditing(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      save();
    } else if (e.key === "Escape") {
      setEditing(false);
    }
  };

  const actionBtn =
    "text-sm text-gray-500 hover:text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-60";

  const actions = !deleted && !editing && (
    <div className="flex items-center gap-1">
      {onReply && (
        <button onClick={() => onReply(message)} aria-label="Reply" title="Reply" className={actionBtn}>
          ↩
        </button>
      )}
      {canAct && onEdit && !hasAttachment && (
        <button onClick={startEdit} aria-label="Edit message" title="Edit" className={actionBtn}>
          ✎
        </button>
      )}
      {canAct && onDelete && (
        <button
          onClick={() => onDelete(message)}
          aria-label="Delete message"
          title="Delete for everyone"
          className={`${actionBtn} hover:!text-red-400`}
        >
          🗑
        </button>
      )}
    </div>
  );

  return (
    <div className={`group flex items-center gap-2 ${isMine ? "justify-end" : "justify-start"}`}>
      {isMine && actions}

      <div
        id={`msg-${message.id}`}
        className={`max-w-[75%] px-3 py-2 rounded-2xl ${
          deleted
            ? "border border-gray-700 text-gray-400 italic"
            : isMine
            ? "bg-blue-600 rounded-br-sm"
            : "bg-gray-700 rounded-bl-sm"
        }`}
      >
        {showSender && !isMine && (
          <p className="text-xs font-semibold text-blue-300 mb-0.5">{message.sender.username}</p>
        )}

        {reply && !deleted && (
          <button
            type="button"
            onClick={() => onJumpTo?.(reply.id)}
            className="block w-full text-left mb-1 px-2 py-1 rounded border-l-4 border-blue-300/70 bg-black/20 hover:bg-black/30"
          >
            <span className="block text-xs font-semibold text-blue-200">
              {reply.sender.id === myId ? "You" : reply.sender.username}
            </span>
            <span className="block text-sm opacity-80 truncate">
              {reply.is_deleted
                ? "Message deleted"
                : reply.text ||
                  (reply.attachment_type?.startsWith("image/")
                    ? "📷 Photo"
                    : `📎 ${reply.attachment_name || "File"}`)}
            </span>
          </button>
        )}

        {hasAttachment &&
          (isImage ? (
            <a href={fileUrl} target="_blank" rel="noreferrer" className="block mb-1">
              <img
                src={fileUrl}
                alt={message.attachment_name}
                loading="lazy"
                onLoad={onMediaLoad}
                className="rounded-lg max-h-64 max-w-full object-cover"
              />
            </a>
          ) : (
            <a
              href={fileUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2 p-2 mb-1 rounded-lg bg-black/20 hover:bg-black/30"
            >
              <span className="text-2xl">📄</span>
              <span className="min-w-0">
                <span className="block truncate text-sm">{message.attachment_name}</span>
                <span className="block text-xs opacity-70">
                  {formatSize(message.attachment_size)}
                </span>
              </span>
            </a>
          ))}

        {editing ? (
          <div className="space-y-2">
            <textarea
              autoFocus
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              maxLength={2000}
              className="w-full p-2 rounded bg-blue-800 text-white outline-none resize-none"
            />
            <div className="flex justify-end gap-2 text-xs">
              <button onClick={() => setEditing(false)} className="text-gray-200 hover:text-white">
                Cancel
              </button>
              <button
                onClick={save}
                disabled={saving || !draft.trim()}
                className="px-2 py-1 rounded bg-white/20 hover:bg-white/30 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        ) : (
          (deleted || message.text) && (
            <p className="whitespace-pre-wrap break-words">
              {deleted ? "This message was deleted" : message.text}
            </p>
          )
        )}

        <p className="text-[10px] text-gray-300/70 text-right mt-1">
          {message.edited_at && !deleted && "edited · "}
          {time}
          {isMine && !deleted && seenBy && (
            <span
              title={seenBy.length ? `Seen by ${seenBy.join(", ")}` : "Sent"}
              className={seenBy.length ? "ml-1 text-sky-200" : "ml-1"}
            >
              {seenBy.length ? "✓✓" : "✓"}
            </span>
          )}
        </p>
        {showSeenLabel && seenBy && seenBy.length > 0 && (
          <p className="text-[10px] text-sky-200 text-right">
            Seen by {seenBy.length <= 2 ? seenBy.join(", ") : `${seenBy.length} people`}
          </p>
        )}
      </div>

      {!isMine && actions}
    </div>
  );
}