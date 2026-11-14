const COLORS = ["bg-blue-600", "bg-green-600", "bg-purple-600", "bg-pink-600", "bg-orange-600", "bg-teal-600"];

export default function Avatar({ name = "?", size = "w-10 h-10" }) {
  const color = COLORS[(name.charCodeAt(0) || 0) % COLORS.length];
  return (
    <div className={`${size} ${color} rounded-full flex items-center justify-center font-semibold text-white shrink-0`}>
      {name.charAt(0).toUpperCase()}
    </div>
  );
}