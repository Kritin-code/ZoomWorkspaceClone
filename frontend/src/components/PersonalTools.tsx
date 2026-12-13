import { useState } from "react";
import { Check, Clock, FileText, NotebookPen, Plus, Trash2, Users } from "lucide-react";
import { api, message } from "@/lib/api";
import { useLoad } from "@/hooks/useLoad";
import { clock, browserZone, displayDate } from "@/lib/time";
import AccountPanel from "./AccountPanel";
import Modal, { Alert } from "./Modal";

type Close = {close: () => void};

interface Note {id: string; title: string; content: string; updated: number}

function loadNotes(storageKey: string): Note[] {
  const rows: unknown = JSON.parse(localStorage.getItem(storageKey) || "[]");
  if (!Array.isArray(rows) || rows.some(n => !n || typeof n.id !== "string" || typeof n.title !== "string"
    || typeof n.content !== "string" || !Number.isFinite(n.updated))) {
    throw new Error("Could not read these notes.");
  }
  return rows;
}

export function Notes({close, username}: Close & {username: string | null}) {
  const storageKey = "workplace.notes.v1" + (username ? "." + username : "");
  const [initial] = useState(() => {
    try { return loadNotes(storageKey); } catch { return null; }
  });
  const [notes, setNotes] = useState(initial ?? []);
  const [note, setNote] = useState<Note>();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  function list() {
    setNote(undefined);
    setDeleting(false);
    setError("");
  }
  function save(remove: boolean) {
    if (!note) return;
    try {
      const rows = loadNotes(storageKey).filter(n => n.id !== note.id);
      if (!remove) rows.unshift({...note, title: note.title.trim() || "Untitled note", updated: Date.now()});
      localStorage.setItem(storageKey, JSON.stringify(rows));
      setNotes(rows);
      list();
    } catch {
      setError("Could not save changes. Check this browser’s local storage.");
    }
  }
  return <Modal title="My Notes" close={close} className="personal">
    <p className="muted">Notes stay in this browser profile on this device.</p>
    <Alert>{initial ? error : "Local storage is unavailable or your notes could not be read."}</Alert>
    {!note ? <>
      <div className="notes-list">
        {notes.map(n => <button key={n.id} onClick={() => setNote(n)}>
          <FileText/><span><strong>{n.title}</strong><small>{n.content || "No text"}</small></span>
          <time>{new Date(n.updated).toLocaleDateString()}</time>
        </button>)}
        {initial && !notes.length && <div className="empty-tool"><NotebookPen/>Write down a question or follow-up for your meeting.</div>}
      </div>
      <div className="actions"><button className="btn primary" disabled={!initial}
        onClick={() => setNote({id: crypto.randomUUID(), title: "", content: "", updated: 0})}><Plus/>New note</button></div>
    </> : deleting ? <>
      <p className="mt-5 break-words">Delete “{note.title}” from this browser?</p>
      <div className="actions"><button className="btn" onClick={() => setDeleting(false)}>Cancel</button>
        <button className="btn danger" onClick={() => save(true)}>Confirm delete</button></div>
    </> : <form className="tool-form" onSubmit={e => {e.preventDefault(); save(false);}}>
      <label>Note title<input maxLength={150} value={note.title} onChange={e => setNote({...note,title:e.target.value})}/></label>
      <label>Note text<textarea rows={7} maxLength={20000} value={note.content}
        onChange={e => setNote({...note,content:e.target.value})}/></label>
      <div className="actions">
        {!!note.updated && <button type="button" className="btn danger-text mr-auto" onClick={() => setDeleting(true)}><Trash2 size={16}/>Delete</button>}
        <button type="button" className="btn" onClick={list}>Cancel</button>
        <button className="btn primary" disabled={!note.title.trim() && !note.content.trim()}>Save note</button>
      </div>
    </form>}
  </Modal>;
}

export function Summaries({close}: Close) {
  const {data,error} = useLoad(api.summaries);
  const zone = browserZone();
  return <Modal title="Meeting summaries" close={close} className="personal">
    <p className="muted">Each account or guest session counts once per meeting. Rejoining adds a visit.</p>
    <Alert>{error}</Alert>
    {!error && !data && <p role="status">Loading summaries…</p>}
    {data && !data.summaries.length && <div className="empty-tool"><Clock/>Your first summary will appear after a meeting ends.</div>}
    {data?.summaries.map(m => <article key={m.id} className="summary-item">
      <h3>{m.title} {m.is_demo && <small>Sample</small>}</h3>
      <p>{displayDate(m.started_at!, zone)} · {clock(new Date(m.started_at!), zone)} · Ended</p>
      <div><span><Clock size={17}/>{Math.floor(m.actual_seconds! / 60)} min {m.actual_seconds! % 60} sec</span>
        <span><Users size={17}/>{m.attendee_count} {m.attendee_count === 1 ? "attendee" : "attendees"} · {m.visit_count} {m.visit_count === 1 ? "visit" : "visits"}</span></div>
    </article>)}
  </Modal>;
}

export function Profile({name, username, saved, close, openAdmin}: Close & {
  username: string | null;
  name: string; saved: (name: string) => void; openAdmin: () => void;
}) {
  const [value,setValue] = useState(name);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  return <Modal title="Profile" close={close} busy={busy} className="personal">
    <p className="muted">Use this name for future meetings {username ? "on your account" : "in this browser session"}. Your current meeting and history keep their original names.</p>
    <form className="tool-form" onSubmit={async e => {
      e.preventDefault();
      setBusy(true);
      try { saved((await api.profile(value.trim())).display_name); }
      catch (err) { setError(message(err)); setBusy(false); }
    }}>
      <label>Display name<input value={value} required maxLength={80} onChange={e => setValue(e.target.value)}/></label>
      <Alert>{error}</Alert>
      <div className="actions"><button type="button" disabled={busy} className="btn plain mr-auto" onClick={openAdmin}>Admin Center</button>
        <button className="btn primary" disabled={busy || !value.trim()}><Check size={17}/>Save profile</button></div>
    </form>
    <AccountPanel username={username}/>
  </Modal>;
}

const descriptions: Record<string, string> = {
  "Discover products": "Explore Home and Calendar to schedule and join meetings. External Zoom products are outside this educational demo.",
  Pricing: "This demo has no paid plans or billing. All available meeting tools are included.",
  Download: "Meetings run in this browser. A desktop installer is unavailable.",
  Upgrade: "This educational demo has no subscriptions or paid upgrades.",
  Notifications: "System notifications are unavailable. Check Home and Calendar for upcoming meetings.",
  Chat: "Start or join a meeting and choose Chat in the toolbar. Group chat is temporary. Direct messaging is unavailable.",
  Contacts: "There is no contacts directory. Use Invite in a meeting to share a join link.",
  More: "Find My Notes and Summaries on Home. External marketplace apps are unavailable.",
  Settings: "Edit your display name in Profile. During a meeting, choose More and then Settings to switch devices.",
  Recordings: "Cloud and local recording are unavailable. You can write private notes in My Notes and review attendance in Summaries.",
};

export function Information({label, close}: Close & {label: string}) {
  return <Modal title={label} close={close} className="personal">
    <p>{descriptions[label]}</p>
    <p className="muted mt-4">Unofficial educational demo. Not affiliated with Zoom.</p>
    <div className="actions"><button className="btn primary" onClick={close}>Got it</button></div>
  </Modal>;
}
