import { useRef, useState } from "react";
import { formatDuration } from "../utils/media";

let activeAudio = null;   // only one voice message plays at a time

export default function VoicePlayer({ src, duration }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [failed, setFailed] = useState(false);

  const total = duration || 0;
  const pct = total > 0 ? Math.min(100, (current / total) * 100) : 0;

  const toggle = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      if (activeAudio && activeAudio !== el) activeAudio.pause();
      activeAudio = el;
      el.play().catch(() => setFailed(true));
    } else {
      el.pause();
    }
  };

  return (
    <div className="flex items-center gap-3 min-w-[210px] py-1">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onError={() => setFailed(true)}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause voice message" : "Play voice message"}
        className="w-9 h-9 shrink-0 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center"
      >
        {playing ? "⏸" : "▶"}
      </button>
      <div className="flex-1 min-w-0">
        <div className="h-1.5 rounded bg-white/20 overflow-hidden">
          <div className="h-full bg-white/80" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-[11px] opacity-70 mt-1">
          {failed
            ? "Can't play this audio"
            : total > 0
            ? `${formatDuration(current)} / ${formatDuration(total)}`
            : formatDuration(current)}
        </p>
      </div>
    </div>
  );
}