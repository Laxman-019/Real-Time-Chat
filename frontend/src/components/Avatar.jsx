import { useState } from "react";
import { mediaUrl } from "../utils/media";

const COLORS = ["bg-blue-600", "bg-green-600", "bg-purple-600", "bg-pink-600", "bg-orange-600", "bg-teal-600"];

function Photo({ src }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      src={src}
      alt=""
      onError={() => setFailed(true)}
      className="absolute inset-0 w-full h-full object-cover"
    />
  );
}

export default function Avatar({ name = "?", src = "", size = "w-10 h-10", online = false }) {
  const label = name || "?";
  const color = COLORS[(label.charCodeAt(0) || 0) % COLORS.length];
  const url = src ? (src.startsWith("blob:") ? src : mediaUrl(src)) : "";

  return (
    <div className="relative shrink-0">
      <div
        className={`relative overflow-hidden ${size} ${color} rounded-full flex items-center justify-center font-semibold text-[#fff]`}
      >
        {label.charAt(0).toUpperCase()}
        {url && <Photo key={url} src={url} />}
      </div>
      {online && (
        <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-green-500 border-2 border-gray-900" />
      )}
    </div>
  );
}