"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import {
  CalendarDays, Captions, Ellipsis, Hand, Heart, Info, LayoutGrid, Link2, MessageSquare,
  Mic, MicOff, Video, OctagonX, Presentation, Settings, ShieldCheck, SquareArrowUp, Users, VideoOff, X,
} from "lucide-react";
import { api, message } from "@/lib/api";
import { initials } from "@/lib/time";
import { useRoom } from "@/hooks/useRoom";
import { reactions, useConference, type Person } from "@/hooks/useConference";
import RoomCanvas, { type ViewMode } from "./RoomCanvas";
import DeviceSettings from "./DeviceSettings";
import { ChatPanel, Devices, status } from "./RoomPanels";
import Invitation from "./Invitation";
import Modal, { Alert } from "./Modal";

type Panel = "Participants" | "Chat" | "Host tools";
type Popup = "info" | "end" | "media" | "more" | "react" | "settings" | null;

export default function MeetingRoom() {
  const query = useSearchParams();
  const id = query.get("id") || "";
  return <RoomView key={id} id={/^\d{11}$/.test(id) ? id : ""}/>;
}

function RoomView({id}: {id: string}) {
  const {room, terminal, network, setTerminal, live} = useRoom(id);
  const self = terminal ? undefined : room?.participants.find(p => p.is_self)?.id;
  const call = useConference(id, self, live, setTerminal);
  const [removing, setRemoving] = useState<Person>();
  const [popup, setPopup] = useState<Popup>("media");
  const [view, setView] = useState<ViewMode>("auto");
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

  const {meeting} = room;
  const audio = !!call.local?.getAudioTracks()[0]?.enabled;
  const video = !!call.local?.getVideoTracks()[0]?.enabled;
  const participants: Person[] = (call.roster || room.participants).map(p =>
    p.is_self ? {...p, audio, video, sharing: call.sharing} : p);
  const online = !!call.roster;
  const hand = !!participants.find(p => p.is_self)?.raised;
  const presenting = participants.some(p => p.sharing);
  const muteAll = <button disabled={!online || participants.length < 2}
    onClick={() => call.send({type: "mute_all"})}>Mute All</button>;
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
        <label className="view-choice"><LayoutGrid size={17}/>View
          <select aria-label="Meeting view" value={view === "presentation" && !presenting ? "auto" : view}
            onChange={e => setView(e.target.value as ViewMode)}>
            <option value="auto">Auto ({presenting ? "Presentation" : "Gallery"})</option>
            <option value="gallery">Gallery</option><option value="speaker">Speaker</option>
            <option value="presentation" disabled={!presenting}>Presentation</option>
          </select></label>
      </div>
      {network && <div role="alert" className="network">{network} Reconnecting…</div>}
      {call.reconnecting && <div className="network" role="status">Reconnecting to live audio, video and chat…</div>}
      {call.notice && <div className="network" role="status">{call.notice}
        <button aria-label="Dismiss" onClick={call.dismiss}><X size={16}/></button></div>}
      <RoomCanvas people={participants} call={call} view={view}/>
      <div className="toolbar">
        <div className="devices">
          <button onClick={() => call.toggle("audio")} disabled={call.pending} aria-pressed={audio}
            title={audio ? "Mute microphone" : "Turn on microphone"}>
            <span>{audio ? <Mic/> : <MicOff/>}</span>Audio</button>
          <button onClick={() => call.toggle("video")} disabled={call.pending} aria-pressed={video}
            title={video ? "Stop video" : "Start video"}>
            <span>{video ? <Video/> : <VideoOff/>}</span>Video</button>
        </div>
        <div className="tools">
          {panelButton("Participants", <Users/>)}
          {panelButton("Chat", <MessageSquare/>)}
          <button disabled={!online} onClick={() => setPopup("react")}><Heart/>React</button>
          <button disabled={!online} aria-pressed={hand} onClick={() => call.send({type:"hand", raised: !hand})}>
            <Hand/>{hand ? "Lower Hand" : "Raise Hand"}</button>
          <button className="share" aria-pressed={call.sharing} disabled={call.choosing || (!call.sharing && call.pending)}
            onClick={call.share}><SquareArrowUp/>{call.sharing ? "Stop Share" : "Share"}</button>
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
            <span>{p.display_name}{p.is_host && " (Host)"}{p.is_self && " · Me"}
              {!p.is_self && <small>{status(p, call.remote[p.connection || ""])}</small>}</span>
            <Devices person={p}/>
            {meeting.is_host && !p.is_self && <button className="remove" aria-label={"Remove " + p.display_name}
              disabled={!online} onClick={() => setRemoving(p)}>Remove</button>}
          </div>)}</div>
          <footer><button onClick={() => setPopup("info")}>Invite</button>
            {meeting.is_host && muteAll}
            <button onClick={() => setPopup("more")}>More</button></footer>
        </> : panel === "Chat" ? <ChatPanel messages={call.chat} online={online} send={call.send}/> :
          <div className="panel-content">
          <div className="moderation">{muteAll}
            <button onClick={() => setPanels(["Participants"])}>Manage participants</button></div>
          <p>Additional controls · Unavailable</p>
          {["Waiting room","Lock meeting","Unmute self","Start video","Chat","Rename self"].map(label =>
            <div key={label} className="fake-toggle">{label}<button disabled aria-label={label + " unavailable"}/></div>)}
        </div>}
      </section>)}
    </aside>}
    {popup === "info" && <Modal title="Meeting information" className="dark-dialog" close={() => setPopup(null)}>
      <div className="details"><h3>{meeting.title}</h3><Invitation meeting={meeting}/></div>
    </Modal>}
    {removing && <Modal title="Remove participant?" className="dark-dialog media" close={() => setRemoving(undefined)}>
      <p>Remove {removing.display_name} from this meeting? They can join again with the invitation.</p>
      <button className="btn danger mt-6" disabled={!online} onClick={() => {
        call.send({type: "remove", target: removing.id});
        setRemoving(undefined);
      }}>Remove participant</button>
    </Modal>}
    {popup === "media" && <Modal title="Audio and video" hiddenTitle className="dark-dialog media" close={() => setPopup(null)}>
      <div className="preview-art" aria-hidden="true">
        <Video/><Mic/><div>{["AL", "JD", "NS", "SK", "PM", "BJ"].map(name => <span key={name}>{name}</span>)}</div>
      </div>
      <h2>Do you want people to see you in the meeting?</h2>
      <p>You can turn off your microphone and camera anytime in the meeting.</p>
      <button className="btn primary mt-5" onClick={() => { setPopup(null); call.toggle("both"); }}>
        <Video size={20}/>Use microphone and camera</button>
      <button className="skip-media" onClick={() => setPopup(null)}>Continue without microphone and camera</button>
    </Modal>}
    {popup === "settings" && <DeviceSettings call={call} close={() => setPopup(null)}/>}
    {popup === "react" && <Modal title="Reactions" className="dark-dialog react-menu" close={() => setPopup(null)}>
      <div>{Object.entries(reactions).map(([emoji,label]) => <button aria-label={label} title={label} key={emoji}
        disabled={!online} onClick={() => {call.send({type:"reaction", emoji}); setPopup(null);}}>{emoji}</button>)}</div>
    </Modal>}
    {popup === "more" && <Modal title="More" className="dark-dialog more-menu" close={() => setPopup(null)}>
      <div className="extra-tools">
        <button disabled><Captions/>Captions</button>
        <button disabled><LayoutGrid/>Breakout Rooms</button>
        <button disabled><Presentation/>Whiteboards</button>
        <button onClick={() => setPopup("settings")}><Settings/>Settings</button>
        <button disabled><CalendarDays/>Scheduler</button>
      </div><p>Dimmed tools are unavailable in this demo.</p>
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
