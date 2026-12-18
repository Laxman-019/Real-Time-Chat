import { useCallback, useEffect, useRef, useState } from "react";
import useSocket from "./useSocket";

const HEARTBEAT_MS = 30000;
const NO_ONE = new Set();   // stable reference, so consumers don't re-render while disconnected

export default function usePresence(onEvent) {
  const [onlineIds, setOnlineIds] = useState(() => new Set());
  const [lastSeen, setLastSeen] = useState({});
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  const handleEvent = useCallback((event) => {
    if (event.type === "presence_snapshot") {
      setOnlineIds(new Set(event.online_ids));
    } else if (event.type === "presence") {
      setOnlineIds((prev) => {
        const next = new Set(prev);
        if (event.online) next.add(event.user_id);
        else next.delete(event.user_id);
        return next;
      });
      if (!event.online) {
        setLastSeen((prev) => ({ ...prev, [event.user_id]: new Date().toISOString() }));
      }
    } else if (event.type !== "pong") {
      onEventRef.current?.(event);
    }
  }, []);

  const { status, sendJson } = useSocket("user/", handleEvent);

  useEffect(() => {
    if (status !== "open") return;
    const id = setInterval(() => sendJson({ type: "ping" }), HEARTBEAT_MS);
    return () => clearInterval(id);
  }, [status, sendJson]);

  const requestSnapshot = useCallback(() => sendJson({ type: "snapshot" }), [sendJson]);

  return {
    onlineIds: status === "open" ? onlineIds : NO_ONE,
    lastSeen,
    requestSnapshot,
    status,
  };
}