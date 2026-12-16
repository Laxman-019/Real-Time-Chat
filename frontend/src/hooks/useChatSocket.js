import { useCallback } from "react";
import useSocket from "./useSocket";

export default function useChatSocket(roomId, onEvent) {
  const { status, sendJson } = useSocket(roomId ? `chat/${roomId}/` : null, onEvent);

  const send = useCallback(
    (text, replyTo = null) => sendJson(replyTo ? { text, reply_to: replyTo } : { text }),
    [sendJson]
  );
  const sendTyping = useCallback(() => sendJson({ type: "typing" }), [sendJson]);

  return { status, send, sendTyping };
}