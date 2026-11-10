import { useAuth } from "../context/AuthContext";
import { FaHandPaper } from "react-icons/fa";

export default function Chat() {
  const { user, logout } = useAuth();

  return (
    <div className="min-h-screen bg-gray-900 text-white p-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          Hello, {user.username} <FaHandPaper className="text-yellow-400" />
        </h1>
        <button onClick={logout} className="px-4 py-2 bg-red-600 hover:bg-red-700 rounded">
          Logout
        </button>
      </div>
      <p className="mt-6 text-gray-400">Chat UI coming soon.</p>
    </div>
  );
}