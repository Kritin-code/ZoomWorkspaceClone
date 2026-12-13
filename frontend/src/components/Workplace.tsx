"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, FileTextSparkles, NotepadText, Plus, VideoOff, Video } from "lucide-react";
import { api, message, session } from "@/lib/api";
import type { Meeting } from "@/lib/types";
import { browserZone, clock, displayDate, duration, meetingPath, zoned } from "@/lib/time";
import { useLoad } from "@/hooks/useLoad";
import Modal, { Alert } from "./Modal";
import Invitation from "./Invitation";
import Join from "./Join";
import Calendar from "./Calendar";
import ScheduleForm from "./Schedule";
import MeetingList from "./MeetingList";

type Dialog = "join" | "schedule" | "edit" | "details" | "cancel" | null;

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <div className="clock">
    <h1>{clock(now, browserZone())}</h1>
    {now.toLocaleDateString("en-US", {weekday: "long", month: "long", day: "numeric"})}
  </div>;
}

function Lists({select, query}: {select: (meeting: Meeting) => void; query: string}) {
  const {data, error} = useLoad(api.dashboard);
  if (error) return <Retry error={error}/>;
  if (!data) return <p role="status">Loading meetings…</p>;
  return <MeetingList data={data} select={select} zone={browserZone()} query={query}/>;
}

function Retry({error}: {error: string}) {
  return <div className="p-6 text-center"><Alert>{error}</Alert>
    <button className="btn mt-4" onClick={() => location.reload()}>Try again</button></div>;
}

export default function Workplace({page = "home"}: {page?: "home" | "calendar" | "join"}) {
  const params = useSearchParams();
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog>(page === "join" ? "join" : null);
  const [selected, setSelected] = useState<Meeting>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [day, setDay] = useState<string>();
  const [chosenZone, setChosenZone] = useState<string>();
  const {data: identity, error: sessionError} = useLoad(session);

  useEffect(() => {
    const refresh = () => setRevision(n => n + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  if (sessionError) return <Retry error={sessionError}/>;
  if (!identity) return <p role="status" className="p-8 muted">Loading Workplace…</p>;
  const zone = chosenZone || browserZone();
  const query = params.get("q")?.trim() || "";

  function open(next: Dialog) {
    setError("");
    setDialog(next);
  }
  function close() {
    open(null);
    if (page === "join") router.replace("/");
  }
  function select(m: Meeting) {
    setSelected(m);
    open("details");
  }
  function schedule(date?: string) {
    setDay(date);
    open("schedule");
  }
  function saved(m: Meeting) {
    setDay(zoned(m.scheduled_at!, zone).toPlainDate().toString());
    setRevision(n => n + 1);
    select(m);
  }
  async function run(action: "instant" | "start" | "cancel") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (action === "cancel") {
        await api.cancel(selected!.id);
        setRevision(n => n + 1);
        close();
        setBusy(false);
      } else {
        const {meeting} = await (action === "instant" ? api.instant() : api.start(selected!.id));
        router.push(meetingPath(meeting.id));
      }
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }

  return <>
    {page === "calendar" ? <Calendar key={day} zone={zone} setZone={setChosenZone} name={identity.display_name}
      select={select} schedule={schedule} revision={revision} focusDay={day}/> :
      <div className="home">
        <Clock/>
        <div className="quick">
          <button disabled={busy} onClick={() => run("instant")}><span><VideoOff/></span>
            <span>{busy && !dialog ? "Creating…" : "New meeting"} <ChevronDown size={16}/></span></button>
          <button onClick={() => { setSelected(undefined); open("join"); }} disabled={busy}><span><Plus/></span>Join</button>
          <button onClick={() => schedule()} disabled={busy}><span><b aria-hidden="true" className="date-tile">{new Date().getDate()}</b></span>Schedule</button>
        </div>
        {!dialog && <Alert>{error}</Alert>}
        <div className="shortcuts">
          <button title="Recordings unavailable" disabled><span><Video/></span>Recordings</button>
          <button title="Summaries unavailable" disabled><span><FileTextSparkles/></span>Summaries</button>
          <button title="My Notes unavailable" disabled><span><NotepadText/></span>My Notes</button>
        </div>
        <Lists key={revision} select={select} query={query}/>
        <p className="disclaimer">Unofficial educational clone · Not affiliated with Zoom</p>
      </div>}
    {dialog === "join" && <Join close={close} initial={page === "join" ? params.get("meeting") ?? "" : selected?.status === "active" ? selected.id : ""}/>}
    {(dialog === "schedule" || dialog === "edit") && <ScheduleForm meeting={dialog === "edit" ? selected : undefined}
      close={close} saved={saved} zone={zone} day={day}/>}
    {dialog === "details" && selected && <Modal title={selected.title} close={close} busy={busy}>
      <div className="details">
        <p className="capitalize font-semibold">{selected.status}</p>
        <p>{displayDate((selected.started_at || selected.scheduled_at)!, zone)} · {clock(new Date((selected.started_at || selected.scheduled_at)!), zone)} ({zone})</p>
        {selected.status === "scheduled" && <p>{duration(selected.duration_minutes!)}</p>}
        {selected.ended_at && <p>Ended {clock(new Date(selected.ended_at), zone)} · {Math.floor(selected.actual_seconds! / 60)} min {selected.actual_seconds! % 60} sec</p>}
        <p className="whitespace-pre-wrap">{selected.description}</p>
        <Invitation meeting={selected}/>
        <Alert>{error}</Alert>
      </div>
      {selected.status === "scheduled" && selected.is_host && <div className="actions">
        <button disabled={busy} className="btn danger-text mr-auto" onClick={() => open("cancel")}>Cancel meeting</button>
        <button disabled={busy} className="btn" onClick={() => open("edit")}>Edit</button>
        <button disabled={busy} className="btn primary" onClick={() => run("start")}>{busy ? "Starting…" : "Start"}</button>
      </div>}
      {selected.status === "active" && <div className="actions"><button className="btn primary" onClick={() => open("join")}>Rejoin</button></div>}
    </Modal>}
    {dialog === "cancel" && selected && <Modal title="Cancel meeting?" close={close} busy={busy}>
      <p className="break-words">“{selected.title}” will be removed from your calendar. The invitation will stop working.</p>
      <Alert>{error}</Alert>
      <div className="actions">
        <button className="btn" disabled={busy} onClick={() => open("details")}>Keep meeting</button>
        <button className="btn danger" disabled={busy} onClick={() => run("cancel")}>Cancel meeting</button>
      </div>
    </Modal>}
  </>;
}
