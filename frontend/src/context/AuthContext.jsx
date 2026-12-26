import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { api, BASE_URL } from "../api/axios";
import { AuthContext } from "./auth";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  // Only "loading" if there is a token to verify
  const [loading, setLoading] = useState(() => Boolean(localStorage.getItem("access")));

  useEffect(() => {
    if (!localStorage.getItem("access")) return;
    api.get("/auth/me/")
      .then((res) => setUser(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const login = async (username, password) => {
    const { data } = await axios.post(`${BASE_URL}/auth/login/`, { username, password });
    localStorage.setItem("access", data.access);
    localStorage.setItem("refresh", data.refresh);
    const me = await api.get("/auth/me/");
    setUser(me.data);
  };

  const register = async (form) => {
    await axios.post(`${BASE_URL}/auth/register/`, form);
  };

  const logout = () => {
    localStorage.removeItem("access");
    localStorage.removeItem("refresh");
    setUser(null);
  };

  
  const refreshUser = useCallback(async () => {
    try {
      const { data } = await api.get("/auth/me/");
      setUser(data);
    } catch {
      /* keep the copy we already have */
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}