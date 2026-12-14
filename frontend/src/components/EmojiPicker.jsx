import { useEffect } from "react";

const EMOJIS = [
  "😀", "😂", "🤣", "😊", "😍", "😘", "😎", "🤔",
  "😅", "😭", "😢", "😡", "👍", "👎", "👏", "🙏",
  "💪", "🙌", "👋", "🤝", "🔥", "✨", "🎉", "❤️",
  "💔", "💯", "✅", "❌", "👀", "🤷", "🙄", "😴",
  "🥳", "😬", "😇", "🤗", "😋", "🤩", "😏", "😱",
  "☕", "🍕", "🎂", "🎶", "📌", "🚀", "💡", "⭐",
];

export default function EmojiPicker({ onPick, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <div className="fixed inset-0 z-10" onClick={onClose} />
      <div
        role="dialog"
        aria-label="Emoji picker"
        className="absolute bottom-full left-3 mb-2 z-20 w-72 p-2 rounded-xl bg-gray-800 border border-gray-700 shadow-xl grid grid-cols-8 gap-1"
      >
        {EMOJIS.map((e) => (
          <button
            key={e}
            type="button"
            onClick={() => onPick(e)}
            aria-label={`Insert ${e}`}
            className="text-xl p-1 rounded hover:bg-gray-700"
          >
            {e}
          </button>
        ))}
      </div>
    </>
  );
}