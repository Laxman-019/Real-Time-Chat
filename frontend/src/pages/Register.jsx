import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const getError = (err) =>
  err.response?.data?.detail ||
  Object.values(err.response?.data || {}).flat().join(" ") ||
  "Something went wrong. Try again.";

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await register(form);
      navigate("/login");
    } catch (err) {
      setError(getError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    "w-full p-3 rounded bg-gray-700 text-white outline-none focus:ring-2 focus:ring-blue-500";

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-900 px-4">
      <form onSubmit={handleSubmit} className="w-full max-w-sm bg-gray-800 p-8 rounded-xl space-y-4">
        <h1 className="text-2xl font-bold text-white text-center">Create account</h1>

        {error && <p className="text-red-400 text-sm">{error}</p>}

        <input name="username" placeholder="Username" value={form.username} onChange={handleChange} required className={inputClass} />
        <input name="email" type="email" placeholder="Email" value={form.email} onChange={handleChange} required className={inputClass} />
        <input name="password" type="password" placeholder="Password" value={form.password} onChange={handleChange} required className={inputClass} />

        <button
          disabled={submitting}
          className="w-full p-3 rounded bg-blue-600 hover:bg-blue-700 text-white font-semibold disabled:opacity-50"
        >
          {submitting ? "Creating..." : "Register"}
        </button>

        <p className="text-gray-400 text-sm text-center">
          Already have an account? <Link to="/login" className="text-blue-400">Log in</Link>
        </p>
      </form>
    </div>
  );
}