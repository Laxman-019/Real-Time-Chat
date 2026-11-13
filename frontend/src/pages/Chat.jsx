import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import useChatSocket from "../hooks/useChatSocket";

export default function Chat() {
  const { user, logout } = useAuth();
  const [roomId, setRoomId] = useState(1);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");

  const { status, send } = useChatSocket(roomId, (event) => {
    if (event.type === "message") setMessages((prev) => [...prev, event.message]);
    if (event.type === "error") alert(event.detail);
  });

  const submit = (e) => {
    e.preventDefault();
    if (send(text)) setText("");
  };

  return (
    <div className="min-h-screen bg-gray-900 text-white p-6 max-w-xl mx-auto">
      <div className="flex justify-between items-center mb-4">
        <h1 className="text-xl font-bold">{user.username}</h1>
        <button onClick={logout} className="px-3 py-1 bg-red-600 rounded">Logout</button>
      </div>

      <div className="mb-4 flex gap-3 items-center">
        <label>Room ID</label>
        <input
          type="number"
          value={roomId}
          onChange={(e) => { setMessages([]); setRoomId(Number(e.target.value)); }}
          className="w-20 p-1 rounded bg-gray-700"
        />
        <span className="text-sm text-gray-400">status: {status}</span>
      </div>

      <div className="h-72 overflow-y-auto bg-gray-800 rounded p-3 space-y-2 mb-3">
        {messages.map((m) => (
          <div key={m.id}>
            <b>{m.sender.username}:</b> {m.text}
          </div>
        ))}
      </div>

      <form onSubmit={submit} className="flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={status !== "open"}
          placeholder="Type a message"
          className="flex-1 p-2 rounded bg-gray-700 disabled:opacity-50"
        />
        <button disabled={status !== "open"} className="px-4 bg-blue-600 rounded disabled:opacity-50">
          Send
        </button>
      </form>
    </div>
  );
}