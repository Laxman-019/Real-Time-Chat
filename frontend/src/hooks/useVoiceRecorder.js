import { useCallback, useEffect, useRef, useState } from "react";

export const MAX_VOICE_SECONDS = 300;   // keep in sync with MAX_VOICE_SECONDS in backend/chat/uploads.py

const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/mp4",
];

export const voiceSupported = () =>
  typeof window !== "undefined" &&
  typeof window.MediaRecorder !== "undefined" &&
  Boolean(navigator.mediaDevices?.getUserMedia);

export function extensionFor(mimeType = "") {
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("mp4")) return "m4a";
  return "webm";
}

// onFinish({ blob, duration, mimeType }) runs when a recording ends (not when cancelled)
export default function useVoiceRecorder(onFinish) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");

  const onFinishRef = useRef(onFinish);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const startedAtRef = useRef(0);
  const timerRef = useRef(null);
  const cancelledRef = useRef(false);
  const startingRef = useRef(false);

  useEffect(() => {
    onFinishRef.current = onFinish;
  });

  const release = useCallback(() => {
    clearInterval(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
    setRecording(false);
    setElapsed(0);
  }, []);

  const stop = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, []);

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    stop();
  }, [stop]);

  const start = useCallback(async () => {
    if (recorderRef.current || startingRef.current) return;
    setError("");
    if (!voiceSupported()) {
      setError("Voice messages are not supported in this browser.");
      return;
    }

    startingRef.current = true;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      setError(
        err.name === "NotAllowedError"
          ? "Microphone access is blocked. Allow it in your browser settings."
          : "Could not access the microphone."
      );
      return;
    } finally {
      startingRef.current = false;
    }

    const mimeType = MIME_CANDIDATES.find((t) => MediaRecorder.isTypeSupported(t)) || "";
    let recorder;
    try {
      recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 32000,   // keeps 5 minutes well under the 5 MB upload limit
      });
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      setError("Voice recording is not supported in this browser.");
      return;
    }

    chunksRef.current = [];
    cancelledRef.current = false;

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };

    recorder.onstop = () => {
      const type = recorder.mimeType || mimeType || "audio/webm";
      const duration = Math.round((Date.now() - startedAtRef.current) / 1000);
      const blob = new Blob(chunksRef.current, { type });
      const cancelled = cancelledRef.current;
      release();
      if (!cancelled) onFinishRef.current?.({ blob, duration, mimeType: type });
    };

    streamRef.current = stream;
    recorderRef.current = recorder;
    startedAtRef.current = Date.now();
    recorder.start();
    setRecording(true);

    timerRef.current = setInterval(() => {
      const seconds = Math.floor((Date.now() - startedAtRef.current) / 1000);
      setElapsed(seconds);
      if (seconds >= MAX_VOICE_SECONDS) stop();   // auto-send at the limit
    }, 250);
  }, [release, stop]);

  // Leaving the chat mid-recording must turn the microphone off
  useEffect(
    () => () => {
      clearInterval(timerRef.current);
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        if (recorder.state !== "inactive") recorder.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
    },
    []
  );

  return { recording, elapsed, error, start, stop, cancel };
}