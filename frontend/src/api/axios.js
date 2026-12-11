import axios from "axios";

export const BASE_URL = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000/api";

export const api = axios.create({ baseURL: BASE_URL });


api.interceptors.request.use((config) => {
  const token = localStorage.getItem("access");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});


api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    const refresh = localStorage.getItem("refresh");

    if (error.response?.status === 401 && !original._retry && refresh) {
      original._retry = true;
      try {
        const { data } = await axios.post(`${BASE_URL}/auth/token/refresh/`, { refresh });
        localStorage.setItem("access", data.access);
        original.headers.Authorization = `Bearer ${data.access}`;
        return api(original);
      } catch {
        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        window.location.href = "/login";
      }
    }
    return Promise.reject(error);
  }
);

function isExpiring(token, bufferSeconds = 30) {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(payload));
    return exp * 1000 - Date.now() < bufferSeconds * 1000;
  } catch {
    return true;
  }
}

// Returns a usable access token, refreshing it if needed. Returns null if logged out.
export async function getValidAccessToken() {
  const token = localStorage.getItem("access");
  const refresh = localStorage.getItem("refresh");

  if (token && !isExpiring(token)) return token;
  if (!refresh) return null;

  try {
    const { data } = await axios.post(`${BASE_URL}/auth/token/refresh/`, { refresh });
    localStorage.setItem("access", data.access);
    return data.access;
  } catch {
    return null;
  }
}