import { useEffect, useRef, useState } from "react";
import { api, ApiError, message } from "@/lib/api";
import type { Room } from "@/lib/types";

export function useRoom(id: string) {
  const live = useRef(false);
  const [room, setRoom] = useState<Room>();
  const [terminal, setTerminal] = useState("");
  const [network, setNetwork] = useState("");

  useEffect(() => {
    if (!id || terminal) return;
    let active = true;
    let fetching = false;
    let beating = false;
    function handle(error: unknown) {
      if (!active) return;
      if (error instanceof ApiError && [400, 403, 404, 409, 410].includes(error.status)) {
        setTerminal(error.status === 403 ? "Your visit has expired. Join again to return." : message(error));
      } else setNetwork(message(error));
    }
    async function refresh() {
      if (fetching || !active || live.current) return;
      fetching = true;
      try {
        const snapshot = await api.room(id);
        if (active) {
          setRoom(snapshot);
          setNetwork("");
        }
      } catch (err) { handle(err); }
      finally { fetching = false; }
    }
    async function heartbeat() {
      if (beating || !active) return;
      beating = true;
      try {
        await api.heartbeat(id);
        if (active) setNetwork("");
      }
      catch (err) { handle(err); }
      finally { beating = false; }
    }
    function visibleRefresh() {
      if (!document.hidden) refresh();
    }
    refresh();
    const poll = setInterval(visibleRefresh, 5000);
    const beat = setInterval(heartbeat, 30000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", visibleRefresh);
    return () => {
      active = false;
      clearInterval(poll);
      clearInterval(beat);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visibleRefresh);
    };
  }, [id, terminal]);
  return {live, room, terminal, network, setTerminal};
}
