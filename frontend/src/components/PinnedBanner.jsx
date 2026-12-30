import { useState } from "react";
import { attachmentLabel } from "../utils/media";

// Shows one pinned message at a time. Clicking it jumps to the message and moves on to the next pin.
export default function PinnedBanner({ pins, onJump, onUnpin }) {
  const [index, setIndex] = useState(0);
  if (pins.length === 0) return null;

  const position = index % pins.length;
  const current = pins[position];
  const sender = current.sender.display_name || current.sender.username;
  const label = current.text || attachmentLabel(current.attachment_type, current.attachment_name);

  const open = () => {
    onJump(current.id);
    setIndex((position + 1) % pins.length);
  };

  return (
    <div className="flex items-center gap-3 px-4 py-2 border-b border-gray-700 bg-gray-800/60">
      <span aria-hidden="true">📌</span>
      <button
        type="button"
        onClick={open}
        aria-label="Go to pinned message"
        className="flex-1 min-w-0 text-left"
      >
        <span className="block text-xs font-semibold text-blue-300">
          Pinned message{pins.length > 1 ? ` ${position + 1} of ${pins.length}` : ""}
        </span>
        <span className="block text-sm text-gray-300 truncate">
          {sender}: {label}
        </span>
      </button>
      <button
        type="button"
        onClick={() => onUnpin(current)}
        aria-label="Remove pin"
        title="Unpin"
        className="text-gray-400 hover:text-white text-xl"
      >
        ×
      </button>
    </div>
  );
}