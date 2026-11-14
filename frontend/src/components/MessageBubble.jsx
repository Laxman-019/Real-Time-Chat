export default function MessageBubble({ message, isMine, showSender }) {
  const time = new Date(message.timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[75%] px-3 py-2 rounded-2xl ${
          isMine ? "bg-blue-600 rounded-br-sm" : "bg-gray-700 rounded-bl-sm"
        }`}
      >
        {showSender && !isMine && (
          <p className="text-xs font-semibold text-blue-300 mb-0.5">{message.sender.username}</p>
        )}
        <p className="whitespace-pre-wrap wrap-words">{message.text}</p>
        <p className="text-[10px] text-gray-300/70 text-right mt-1">{time}</p>
      </div>
    </div>
  );
}