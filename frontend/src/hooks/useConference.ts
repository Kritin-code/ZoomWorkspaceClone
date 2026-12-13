import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { signalingUrl } from "@/lib/api";
import { Mesh, type Remote, type Signal } from "@/lib/mesh";
import type { Participant } from "@/lib/types";

interface Devices {audio: boolean; video: boolean; sharing: boolean}

function outgoing(stream: MediaStream, display: MediaStreamTrack | null) {
  return new MediaStream(display ? [...stream.getAudioTracks(), display] : stream.getTracks());
}
export type Person = Participant & Partial<Devices> & {connection?: string | null};
export interface Chat {type: "chat"; sender: string; name: string; text: string; at: string}
type Frame = Chat | Signal
  | {type: "hello"; id: string; connection: string; ice: RTCIceServer[]}
  | {type: "roster"; participants: Person[]}
  | ({type: "media"; sender: string; connection: string} & Devices)
  | {type: "mute_all"; host: string}
  | {type: "error"; code: string}
  | {type: "removed" | "expired" | "ended" | "replaced"};

const terminalMessages = {
  ended: "Meeting ended.",
  removed: "The host removed you from this meeting.",
  expired: "Your visit has expired. Join again to return.",
  replaced: "This meeting is open in another tab.",
};

function mediaError(err: unknown) {
  if (!navigator.mediaDevices?.getUserMedia) return "Device access requires HTTPS or localhost and a supported browser.";
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError") return "Access denied. Allow the device in your browser settings and try again.";
    if (err.name === "NotFoundError") return "Device not found. Connect it or try Audio or Video separately.";
  }
  return "Could not start the device. Check whether another app is using it.";
}

export function useConference(id: string, self: string | undefined, live: RefObject<boolean>,
  finish: (reason: string) => void) {
  const [roster, setRoster] = useState<Person[]>();
  const [remote, setRemote] = useState<Record<string, Remote>>({});
  const [chat, setChat] = useState<Chat[]>([]);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const restoreCamera = useRef(false);
  const display = useRef<MediaStreamTrack | null>(null);
  const [sharing, setSharing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [local, setLocal] = useState<MediaStream>();
  const [reconnecting, setReconnecting] = useState(false);
  const devices = useRef<MediaStream | null>(null);
  const mesh = useRef<Mesh | null>(null);
  const socket = useRef<WebSocket | null>(null);
  const request = useRef(0);
  const lastMute = useRef(0);

  const send = useCallback((data: object) => {
    if (!socket.current || socket.current.readyState !== WebSocket.OPEN) return false;
    socket.current.send(JSON.stringify(data));
    return true;
  }, []);

  const announce = useCallback((stream: MediaStream) => {
    send({type: "media", sharing: !!display.current, audio: !!stream.getAudioTracks()[0]?.enabled, video: !!stream.getVideoTracks()[0]?.enabled});
  }, [send]);

  const publish = useCallback(() => {
    const stream = devices.current;
    if (!stream) return;
    const preview = outgoing(stream, display.current);
    setLocal(preview);
    mesh.current?.publish(preview);
    announce(preview);
  }, [announce]);

  useEffect(() => {
    if (!self) return;
    let disposed = false;
    let retry: ReturnType<typeof setTimeout>;
    let delay = 1000;
    const stream = devices.current = new MediaStream();

    function connect() {
      let ws: WebSocket;
      try {
        ws = socket.current = new WebSocket(signalingUrl(id));
      } catch {
        setNotice("Live calls and chat require WebSockets. Attendance is still available.");
        return;
      }
      ws.onmessage = event => {
        if (disposed || ws !== socket.current) return;
        const data: Frame = JSON.parse(event.data);
        switch (data.type) {
          case "hello":
            if (data.id !== self) return finish(terminalMessages.expired);
            if (typeof RTCPeerConnection !== "undefined") {
              mesh.current = new Mesh(data.connection, data.ice, send, setRemote);
            } else setNotice("This browser does not support live calls.");
            if (stream.getTracks().length || display.current) announce(outgoing(stream, display.current));
            break;
          case "roster":
            live.current = true;
            delay = 1000;
            setReconnecting(false);
            setRoster(data.participants);
            try {
              mesh.current?.sync(data.participants.flatMap(p => p.connection || []), outgoing(stream, display.current));
            } catch {
              setNotice("Could not start the peer connection. Check browser and ICE settings.");
            }
            break;
          case "offer": case "answer": case "ice":
            mesh.current?.receive(data);
            break;
          case "media":
            setRoster(list => list?.map(p => p.connection === data.connection
              ? {...p, audio: data.audio, video: data.video, sharing: data.sharing} : p));
            break;
          case "chat":
            setChat(list => [...list.slice(-199), data]);
            break;
          case "mute_all":
            if (data.host !== self) {
              lastMute.current++;
              stream.getAudioTracks().forEach(track => { track.enabled = false; });
              publish();
              setNotice("The host muted everyone. You can unmute yourself.");
            } else setNotice("Mute request sent to everyone else.");
            break;
          case "error":
            if (data.code !== "peer_unavailable") setNotice("Could not perform that action. Check your role or try again.");
            break;
          default:
            finish(terminalMessages[data.type]);
        }
      };
      ws.onclose = () => {
        if (disposed) return;
        live.current = false;
        mesh.current?.close();
        mesh.current = null;
        setRemote({});
        setRoster(undefined);
        setReconnecting(true);
        retry = setTimeout(connect, delay);
        delay = Math.min(10000, delay * 2);
      };
    }

    // Defer opening until after a possible Strict Mode mount/cleanup pair.
    retry = setTimeout(connect, 0);
    function dispose() {
      disposed = true;
      request.current++;
      live.current = false;
      clearTimeout(retry);
      socket.current?.close();
      socket.current = null;
      mesh.current?.close();
      mesh.current = null;
      display.current?.stop();
      display.current = null;
      stream.getTracks().forEach(t => t.stop());
      devices.current = null;
    }
    function restore(event: PageTransitionEvent) {
      // A cached history entry contains stopped tracks and a closed socket.
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", restore);
    window.addEventListener("pagehide", dispose);
    return () => {
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("pagehide", dispose);
      dispose();
    };
  }, [id, self, finish, live, announce, publish, send]);

  async function toggle(kind: "audio" | "video" | "both") {
    const stream = devices.current;
    if (!stream || pending) return;
    setNotice("");
    const existing = stream.getTracks().find(t => t.kind === kind);
    if (existing) {
      existing.enabled = !existing.enabled;
      publish();
      return;
    }
    const ticket = ++request.current;
    const mute = lastMute.current;
    setPending(true);
    try {
      const input = await navigator.mediaDevices.getUserMedia({
        audio: kind !== "video", video: kind !== "audio" && {width: {ideal: 640}, height: {ideal: 360}},
      });
      for (const track of input.getTracks()) {
        if (ticket !== request.current) {
          track.stop();
          continue;
        }
        if (track.kind === "audio" && mute !== lastMute.current) track.enabled = false;
        stream.addTrack(track);
        track.onended = () => {
          stream.removeTrack(track);
          publish();
          setNotice("A device disconnected. Use the toolbar to retry.");
        };
      }
      if (ticket === request.current) publish();
    } catch (err) {
      if (ticket === request.current) setNotice(mediaError(err));
    } finally {
      if (ticket === request.current) setPending(false);
    }
  }

  function stopSharing(track: MediaStreamTrack) {
    if (display.current !== track) return;
    display.current = null;
    const camera = devices.current?.getVideoTracks()[0];
    if (camera) camera.enabled = restoreCamera.current;
    setSharing(false);
    publish();
  }

  async function share() {
    const stream = devices.current;
    if (!stream || choosing) return;
    setNotice("");
    if (display.current) {
      const track = display.current;
      track.stop();
      stopSharing(track);
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setNotice("Screen sharing is unavailable in this browser.");
      return;
    }
    setChoosing(true);
    try {
      const capture = await navigator.mediaDevices.getDisplayMedia({video: true, audio: false});
      if (devices.current !== stream) {
        capture.getTracks().forEach(track => track.stop());
        return;
      }
      const track = capture.getVideoTracks()[0];
      const camera = stream.getVideoTracks()[0];
      restoreCamera.current = !!camera?.enabled;
      if (camera) camera.enabled = false;
      display.current = track;
      track.onended = () => stopSharing(track);
      setSharing(true);
      publish();
    } catch {
      setNotice("Screen sharing cancelled or unavailable. Your camera settings are unchanged.");
    } finally {
      setChoosing(false);
    }
  }

  return {roster, remote, local, chat, notice, pending, reconnecting, send, toggle, sharing, choosing, share,
    dismiss: () => setNotice(""), reconnect: () => socket.current?.close()};
}
