"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import {
  CalendarDays, Captions, ChevronUp, Ellipsis, Heart, Info, LayoutGrid, Link2, MessageSquare,
  MicOff, OctagonX, Presentation, Settings, ShieldCheck, SquareArrowUp, Users, VideoOff, X,
} from "lucide-react";
import { api, message } from "@/lib/api";
import { initials } from "@/lib/time";
import { useRoom } from "@/hooks/useRoom";
import Invitation from "./Invitation";
import Modal, { Alert } from "./Modal";

type Panel = "Participants" | "Chat" | "Host tools";
type Popup = "info" | "end" | "media" | "more" | null;

export default function MeetingRoom() {
  const query = useSearchParams();
  const id = query.get("id") || "";
  return <RoomView key={id} id={/^\d{11}$/.test(id) ? id : ""}/>;
}

function RoomView({id}: {id: string}) {
  const {room, terminal, network, setTerminal} = useRoom(id);
  const [popup, setPopup] = useState<Popup>(null);
  const [panels, setPanels] = useState<Panel[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();

  function toggle(panel: Panel) {
    setPanels(open => open.includes(panel) ? open.filter(p => p !== panel) : [...open.slice(-1), panel]);
  }
  async function exit(end: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (end) await api.end(id);
      else await api.leave(id);
      setTerminal(end ? "Meeting ended." : "You left the meeting.");
      router.replace("/");
    } catch (err) {
      setBusy(false);
      setError(message(err));
    }
  }
  if (!id || terminal || !room) return <div className="room-state">
    <h1 role="status">{!id ? "Invalid meeting ID." : terminal || network || "Opening meeting…"}</h1>
    <div className="flex flex-wrap justify-center gap-3">
      <Link className="btn primary" href="/">Return home</Link>
      {terminal && !terminal.toLowerCase().includes("ended") &&
        <Link className="btn" href={"/join/?meeting=" + id}>Join again</Link>}
    </div>
  </div>;

  const {meeting, participants} = room;
  function panelButton(panel: Panel, icon: React.ReactNode) {
    return <button aria-pressed={panels.includes(panel)} onClick={() => toggle(panel)}>
      <span>{icon}{panel === "Participants" && <sup>{participants.length}</sup>}</span>{panel}</button>;
  }
  return <div className={"room" + (panels.length ? " has-panels" : "")}>
    <div className="room-center">
      <div className="room-head">
        <button onClick={() => setPopup("info")} title="Meeting information"><Info size={20}/><b>{meeting.title}</b></button>
        <button onClick={() => setPopup("info")}><Link2 size={18}/>Invite</button>
        {meeting.is_host && <span><ShieldCheck size={21}/>Host</span>}
        <LayoutGrid size={17}/>
      </div>
      {network && <div role="alert" className="network">{network} Reconnecting…</div>}
      <div className="canvas" style={{gridTemplateColumns:`repeat(${Math.ceil(Math.sqrt(participants.length))}, minmax(0,1fr))`}}>
        {participants.map(p => <div className="tile" key={p.id}>
          <div className="avatar">{initials(p.display_name)}</div>
          <div className="name-tag"><MicOff size={18}/><span>{p.display_name}{p.is_host && " (Host)"}{p.is_self && " · Me"}</span></div>
        </div>)}
      </div>
      <div className="toolbar">
        <div className="devices">
          <button onClick={() => setPopup("media")} title="Microphone unavailable"><span><MicOff/><ChevronUp size={12}/></span>Audio</button>
          <button onClick={() => setPopup("media")} title="Camera unavailable"><span><VideoOff/><ChevronUp size={12}/></span>Video</button>
        </div>
        <div className="tools">
          {panelButton("Participants", <Users/>)}
          {panelButton("Chat", <MessageSquare/>)}
          <button disabled title="Reactions unavailable"><Heart/>React</button>
          <button disabled title="Screen sharing unavailable"><SquareArrowUp/>Share</button>
          {meeting.is_host && panelButton("Host tools", <ShieldCheck/>)}
          <button onClick={() => setPopup("more")}><Ellipsis/>More</button>
        </div>
        <button className="exit" onClick={() => { setError(""); setPopup("end"); }}><OctagonX/>{meeting.is_host ? "End" : "Leave"}</button>
      </div>
    </div>
    {panels.length > 0 && <aside className="panels">
      {panels.map(panel => <section key={panel}>
        <header>{panel === "Participants" ? "Participants (" + participants.length + ")" : panel === "Chat" ? meeting.title : panel}
          <button aria-label={"Close " + panel} onClick={() => toggle(panel)}><X size={20}/></button>
        </header>
        {panel === "Participants" ? <>
          <div className="panel-content">{participants.map(p => <div className="person" key={p.id}>
            <b>{initials(p.display_name)}</b>
            <span>{p.display_name}{p.is_host && " (Host)"}{p.is_self && " · Me"}</span>
            <MicOff/><VideoOff/>
          </div>)}</div>
          <footer><button onClick={() => setPopup("info")}>Invite</button>
            {meeting.is_host && <button disabled title="Unavailable">Mute All</button>}
            <button onClick={() => setPopup("more")}>More</button></footer>
        </> : panel === "Chat" ? <>
          <div className="panel-content text-center">Live chat is unavailable in this version.</div>
          <div className="composer">To <b>Meeting Group Chat</b><textarea disabled placeholder="Messaging unavailable"/></div>
        </> : <div className="panel-content">
          <p>Meeting controls · Unavailable</p>
          {["Waiting room","Lock meeting","Unmute self","Start video","Chat","Rename self"].map(label =>
            <div key={label} className="fake-toggle">{label}<button disabled aria-label={label + " unavailable"}/></div>)}
        </div>}
      </section>)}
    </aside>}
    {popup === "info" && <Modal title="Meeting information" className="dark-dialog" close={() => setPopup(null)}>
      <div className="details"><h3>{meeting.title}</h3><Invitation meeting={meeting}/></div>
    </Modal>}
    {popup === "media" && <Modal title="Audio and video" className="dark-dialog media" close={() => setPopup(null)}>
      <div className="flex justify-center gap-6 py-8 text-blue-300"><MicOff size={56}/><VideoOff size={56}/></div>
      <p>Microphone and camera access is unavailable in this version.</p>
      <button className="btn primary mt-7" onClick={() => setPopup(null)}>Continue without microphone and camera</button>
    </Modal>}
    {popup === "more" && <Modal title="More" className="dark-dialog more-menu" close={() => setPopup(null)}>
      <div className="extra-tools">
        <button disabled><Captions/>Captions</button>
        <button disabled><LayoutGrid/>Breakout Rooms</button>
        <button disabled><Presentation/>Whiteboards</button>
        <button disabled><Settings/>Settings</button>
        <button disabled><CalendarDays/>Scheduler</button>
      </div><p>Unavailable in this version</p>
    </Modal>}
    {popup === "end" && <Modal title={meeting.is_host ? "End meeting" : "Leave meeting"} hiddenTitle
      busy={busy} className="dark-dialog end-menu" close={() => setPopup(null)}>
      <Alert>{error}</Alert>
      {meeting.is_host && <button className="btn danger" disabled={busy} onClick={() => exit(true)}>End Meeting for All</button>}
      <button className="btn" disabled={busy} onClick={() => exit(false)}>Leave Meeting</button>
      <button className="btn self-end mt-4" disabled={busy} onClick={() => setPopup(null)}>Cancel</button>
    </Modal>}
  </div>;
}
