import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, SendHorizontal, Video, VideoOff, Volume2 } from "lucide-react";
import type { Chat, Person } from "@/hooks/useConference";
import type { Remote } from "@/lib/mesh";
import { initials } from "@/lib/time";

export function status(person: Person, remote?: Remote) {
  if (person.is_self) return "Me";
  if (!person.connection) return "Offline";
  switch (remote?.status) {
    case "connected": return "Connected";
    case "failed": return "Connection failed";
    case "disconnected": return "Disconnected";
    default: return "Connecting…";
  }
}

export function Tile({person, stream, remote, retry}: {
  person: Person; stream?: MediaStream; remote?: Remote; retry: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  const state = status(person, remote);
  useEffect(() => {
    const element = video.current!;
    if (!stream) return;
    let active = true;
    element.srcObject = stream;
    element.play().then(() => { if (active) setBlocked(false); }).catch(err => {
      if (active && err.name === "NotAllowedError") setBlocked(true);
    });
    return () => {
      active = false;
      element.srcObject = null;
    };
  }, [stream]);
  const show = person.video && (person.is_self || remote?.status === "connected");
  return <div className="tile" data-status={state} data-self={person.is_self}>
    <video autoPlay playsInline muted={person.is_self} ref={video}
      aria-label={person.display_name} style={{opacity: show ? 1 : 0}}/>
    {!show && <div className="avatar">{initials(person.display_name)}</div>}
    {blocked && stream && <button className="playback" onClick={() =>
      video.current?.play().then(() => setBlocked(false)).catch(() => setBlocked(true))}>
      <Volume2 size={16}/>Play audio and video</button>}
    <div className="name-tag">
      {person.audio ? <Mic className="enabled" aria-label="Unmuted"/> : <MicOff aria-label="Muted"/>}
      <span>{person.display_name}{person.is_host && " (Host)"}{person.sharing && " · Sharing screen"}{state !== "Connected" && " · " + state}</span>
      {remote?.status === "failed" && <button onClick={retry}>Retry</button>}
    </div>
  </div>;
}

export function Devices({person}: {person: Person}) {
  return <>{person.audio ? <Mic aria-label="Unmuted" className="enabled"/> : <MicOff aria-label="Muted"/>}
    {person.video ? <Video aria-label="Video on" className="enabled"/> : <VideoOff aria-label="Video off"/>}</>;
}

export function ChatPanel({messages, online, send}: {
  messages: Chat[]; online: boolean; send: (data: object) => boolean;
}) {
  const [text, setText] = useState("");
  const history = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = history.current!;
    list.scrollTop = list.scrollHeight;
  }, [messages]);
  function submit() {
    if (online && text.trim() && text.length <= 1000 && send({type: "chat", text})) setText("");
  }
  return <>
    <div className="panel-content chat-history" role="log" aria-label="Meeting chat" ref={history}>
      {!messages.length && <p>Send a message to everyone in this meeting. Messages are not saved.</p>}
      {messages.map(m => <article key={m.sender + m.at}>
        <b>{m.name}</b> <time dateTime={m.at}>{new Date(m.at).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"})}</time>
        <div>{m.text}</div>
      </article>)}
    </div>
    <div className="composer">To <b>Meeting Group Chat</b>
      <textarea maxLength={1000} rows={2} aria-label="Message" value={text} onChange={e => setText(e.target.value)}
        placeholder={online ? "Type message here…" : "Connecting…"}
        onKeyDown={e => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}/>
      <div><small>{text.length}/1000</small>
        <button aria-label="Send message" disabled={!online || !text.trim()} onClick={submit}><SendHorizontal size={19}/></button>
      </div>
    </div>
  </>;
}
