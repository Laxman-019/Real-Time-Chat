const COLORS = ["bg-blue-600", "bg-green-600", "bg-purple-600", "bg-pink-600", "bg-orange-600", "bg-teal-600"];

export default function Avatar({ name = "?", size = "w-10 h-10", online = false }) {
  const color = COLORS[(name.charCodeAt(0) || 0) % COLORS.length];
  return (
    <div className="relative shrink-0">
      <div className={`${size} ${color} rounded-full flex items-center justify-center font-semibold text-white`}>
        {name.charAt(0).toUpperCase()}
      </div>
      {online && (
        <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-green-500 border-2 border-gray-900" />
      )}
    </div>
  );
}