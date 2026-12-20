const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export default function MessageText({ text, mentions = [], myId }) {
  if (!mentions.length) return <>{text}</>;

  // Longest names first, so "@anna_lee" isn't cut short by "@anna"
  const names = [...mentions].sort((a, b) => b.username.length - a.username.length);
  const pattern = names.map((m) => escapeRegExp(m.username)).join("|");
  const re = new RegExp(`((?<![\\w@.+-])@(?:${pattern})(?![\\w@+-]))`, "gi");
  const byName = new Map(mentions.map((m) => [m.username.toLowerCase(), m]));

  return (
    <>
      {text.split(re).map((part, i) => {
        const who = part.startsWith("@") ? byName.get(part.slice(1).toLowerCase()) : null;
        if (!who) return <span key={i}>{part}</span>;
        return (
          <span
            key={i}
            className={`font-semibold rounded px-0.5 ${
              who.id === myId ? "bg-yellow-400/30 text-yellow-200" : "text-sky-200"
            }`}
          >
            {part}
          </span>
        );
      })}
    </>
  );
}