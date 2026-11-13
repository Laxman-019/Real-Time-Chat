import { useCallback, useEffect, useRef, useState } from "react";
import { getValidAccessToken } from "../api/axios";

const WS_BASE = "ws://127.0.0.1:8000/ws/chat";
const MAX_RETRIES = 8;

// status: "connecting" | "open" | "reconnecting" | "failed"
export default function useChatSocket(roomId, onMessage) {
  const [status, setStatus] = useState("connecting");
  const wsRef = useRef(null);
  const onMessageRef = useRef(onMessage);

  // Always call the latest callback without reconnecting when it changes
  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    if (!roomId) return;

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

      const ws = new WebSocket(`${WS_BASE}/${roomId}/?token=${token}`);
      wsRef.current = ws;

      ws.onopen = () => {
        retries = 0;
        setStatus("open");
      };

      ws.onmessage = (e) => {
        try {
          onMessageRef.current(JSON.parse(e.data));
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
        const delay = Math.min(1000 * 2 ** retries, 15000); // 1s, 2s, 4s ... max 15s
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
  }, [roomId]);

  const send = useCallback((text) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify({ text }));
    return true;
  }, []);

  return { status, send };
}