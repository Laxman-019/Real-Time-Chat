import { useState } from "react";
import { QUICK_REACTIONS } from "../utils/reactions";
import { attachmentLabel, formatSize, mediaUrl } from "../utils/media";
import Avatar from "./Avatar";
import MessageText from "./MessageText";
import VoicePlayer from "./VoicePlayer";

export default function MessageBubble({
  message, isMine, isGroup, myId, showSender, starred = false, onDelete, onEdit, onReply, onReact,
  onForward, onPin, onStar, onJumpTo, seenBy, showSeenLabel, onMediaLoad,
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);

  const time = new Date(message.timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  const deleted = message.is_deleted;
  const canAct = isMine && !deleted;
  const hasAttachment = !deleted && Boolean(message.attachment_url);
  const isImage = hasAttachment && message.attachment_type?.startsWith("image/");
  const isAudio = hasAttachment && message.attachment_type?.startsWith("audio/");
  const fileUrl = hasAttachment ? mediaUrl(message.attachment_url) : "";
  const reply = message.reply_to;
  const reactions = message.reactions || [];
  const senderName = message.sender.display_name || message.sender.username;
  const pinned = Boolean(message.pinned_at) && !deleted;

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
    <div className="relative flex items-center gap-1">
      {onReact && (
        <button
          onClick={() => setPicking((v) => !v)}
          aria-label="React"
          title="React"
          className={actionBtn}
        >
          😊
        </button>
      )}
      {onReply && (
        <button onClick={() => onReply(message)} aria-label="Reply" title="Reply" className={actionBtn}>
          ↩
        </button>
      )}
      {onForward && (
        <button
          onClick={() => onForward(message)}
          aria-label="Forward"
          title="Forward"
          className={actionBtn}
        >
          ↪
        </button>
      )}
      {onPin && (
        <button
          onClick={() => onPin(message)}
          aria-label={pinned ? "Unpin message" : "Pin message"}
          title={pinned ? "Unpin message" : "Pin message"}
          className={actionBtn}
        >
          📌
        </button>
      )}
      {onStar && (
        <button
          onClick={() => onStar(message)}
          aria-label={starred ? "Unstar message" : "Star message"}
          title={starred ? "Unstar message" : "Star message"}
          className={actionBtn}
        >
          {starred ? "★" : "☆"}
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
      {picking && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setPicking(false)} />
          <div
            className={`absolute bottom-full mb-1 z-20 flex gap-1 p-1 rounded-full bg-gray-800 border border-gray-700 shadow-xl ${
              isMine ? "right-0" : "left-0"
            }`}
          >
            {QUICK_REACTIONS.map((e) => (
              <button
                key={e}
                onClick={() => {
                  setPicking(false);
                  onReact(message, e);
                }}
                className="text-xl px-1 rounded hover:bg-gray-700"
              >
                {e}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className={`group flex items-center gap-2 ${isMine ? "justify-end" : "justify-start"}`}>
      {isMine && actions}

      {isGroup && !isMine && (
        <div className="self-start shrink-0 mt-1">
          {showSender ? (
            <Avatar name={senderName} src={message.sender.avatar_url} size="w-7 h-7" />
          ) : (
            <div className="w-7" />
          )}
        </div>
      )}

      <div className={`max-w-[75%] flex flex-col ${isMine ? "items-end" : "items-start"}`}>
        <div
          id={`msg-${message.id}`}
          className={`px-3 py-2 rounded-2xl ${
            deleted
              ? "border border-gray-700 text-gray-400 italic"
              : isMine
              ? "bg-blue-600 rounded-br-sm"
              : "bg-gray-700 rounded-bl-sm"
          }`}
        >
          {showSender && !isMine && (
            <p className="text-xs font-semibold text-blue-300 mb-0.5">{senderName}</p>
          )}

          {message.is_forwarded && !deleted && (
            <p className="text-xs italic opacity-70 mb-0.5">↪ Forwarded</p>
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
                  : reply.text || attachmentLabel(reply.attachment_type, reply.attachment_name)}
              </span>
            </button>
          )}

          {hasAttachment &&
            (isAudio ? (
              <div className="mb-1">
                <VoicePlayer src={fileUrl} duration={message.attachment_duration} />
              </div>
            ) : isImage ? (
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
                {deleted ? (
                  "This message was deleted"
                ) : (
                  <MessageText text={message.text} mentions={message.mentions} myId={myId} />
                )}
              </p>
            )
          )}

          <p className="text-[10px] text-gray-300/70 text-right mt-1">
            {pinned && <span title="Pinned message">📌 </span>}
            {starred && !deleted && <span title="Starred message">★ </span>}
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

        {reactions.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {reactions.map((r) => {
              const mine = r.user_ids.includes(myId);
              return (
                <button
                  key={r.emoji}
                  onClick={() => onReact?.(message, r.emoji)}
                  className={`px-2 py-0.5 rounded-full text-xs border ${
                    mine ? "bg-blue-600/40 border-blue-400" : "bg-gray-800 border-gray-700"
                  }`}
                >
                  {r.emoji} {r.count}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {!isMine && actions}
    </div>
  );
}