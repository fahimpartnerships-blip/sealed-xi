import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";

const TOKEN = "sxi-token";

export function useTable() {
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [booting, setBooting] = useState(() => Boolean(localStorage.getItem(TOKEN)));
  const socketRef = useRef(null);
  const skipRef = useRef(false);

  useEffect(() => {
    const socket = io({ transports: ["websocket", "polling"] });
    socketRef.current = socket;
    socket.on("state", (next) => {
      if (skipRef.current) return;
      setState(next);
      setBooting(false);
      setError("");
    });
    socket.on("connect", () => {
      const token = localStorage.getItem(TOKEN);
      if (!token) {
        setBooting(false);
        return;
      }
      socket.emit("resume", { token }, (res) => {
        if (!res?.ok) {
          localStorage.removeItem(TOKEN);
          setBooting(false);
        }
      });
    });
    return () => {
      socket.close();
    };
  }, []);

  function send(event, payload) {
    skipRef.current = false;
    return new Promise((resolve) => {
      const socket = socketRef.current;
      if (!socket?.connected) {
        setError("Still connecting. Try again in a second.");
        resolve({ ok: false });
        return;
      }
      socket.emit(event, payload ?? {}, (res) => {
        if (res?.token) localStorage.setItem(TOKEN, res.token);
        if (!res?.ok) setError(res?.error || "Something went wrong.");
        resolve(res || { ok: false });
      });
    });
  }

  function leave() {
    skipRef.current = true;
    localStorage.removeItem(TOKEN);
    socketRef.current?.emit("leave", {}, () => {});
    setState(null);
    setError("");
  }

  return { state, error, setError, booting, send, leave };
}
