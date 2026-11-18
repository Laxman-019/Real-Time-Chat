export default function MessageBubble({ message, isMine, showSender, onDelete }) {
  const time = new Date(message.timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  const deleted = message.is_deleted;

  return (
    <div className={`group flex items-center gap-2 ${isMine ? "justify-end" : "justify-start"}`}>
      {isMine && !deleted && onDelete && (
        <button
          onClick={() => onDelete(message)}
          aria-label="Delete message"
          title="Delete for everyone"
          className="text-sm text-gray-500 hover:text-red-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-60"
        >
          🗑
        </button>
      )}

      <div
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
        <p className="whitespace-pre-wrap break-words">
          {deleted ? "This message was deleted" : message.text}
        </p>
        <p className="text-[10px] text-gray-300/70 text-right mt-1">{time}</p>
      </div>
    </div>
  );
}