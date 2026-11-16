import { useCallback } from "react";
import useSocket from "./useSocket";

export default function useChatSocket(roomId, onEvent) {
  const { status, sendJson } = useSocket(roomId ? `chat/${roomId}/` : null, onEvent);

  const send = useCallback((text) => sendJson({ text }), [sendJson]);
  const sendTyping = useCallback(() => sendJson({ type: "typing" }), [sendJson]);

  return { status, send, sendTyping };
}