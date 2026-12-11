import { useCallback, useEffect, useRef, useState } from "react";
import { getValidAccessToken } from "../api/axios";

const WS_BASE = import.meta.env.VITE_WS_URL ?? "ws://127.0.0.1:8000/ws";
const MAX_RETRIES = 8;

// path examples: "chat/1/" or "user/". Pass null to stay disconnected.
// status: "connecting" | "open" | "reconnecting" | "failed"
export default function useSocket(path, onEvent) {
  const [status, setStatus] = useState("connecting");
  const wsRef = useRef(null);
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (!path) return;

    let cancelled = false;
    let retries = 0;
    let timer = null;

    const connect = async () => {
      setStatus(retries === 0 ? "connecting" : "reconnecting");

      const token = await getValidAccessToken();
      if (cancelled) return;
      if (!token) {
        setStatus("failed");
        return;
      }

      const ws = new WebSocket(`${WS_BASE}/${path}?token=${token}`);
      wsRef.current = ws;

      ws.onopen = () => {
        retries = 0;
        setStatus("open");
      };

      ws.onmessage = (e) => {
        try {
          onEventRef.current(JSON.parse(e.data));
        } catch {
          /* ignore malformed frames */
        }
      };

      ws.onclose = () => {
        if (cancelled) return;
        if (retries >= MAX_RETRIES) {
          setStatus("failed");
          return;
        }
        const delay = Math.min(1000 * 2 ** retries, 15000);
        retries += 1;
        setStatus("reconnecting");
        timer = setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      wsRef.current?.close();
    };
  }, [path]);

  const sendJson = useCallback((payload) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(payload));
    return true;
  }, []);

  return { status, sendJson };
}