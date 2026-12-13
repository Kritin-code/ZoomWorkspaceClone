import { useState, type FormEvent } from "react";
import { ArrowRight, ChevronDown, Info, Maximize2, Minimize2, X } from "lucide-react";
import { Temporal } from "@js-temporal/polyfill";
import { api, message } from "@/lib/api";
import { zoned } from "@/lib/time";
import type { Meeting } from "@/lib/types";
import Modal, { Alert } from "./Modal";
import TimeZone from "./TimeZone";

interface Props {
  meeting?: Meeting;
  zone: string;
  day?: string;
  close: () => void;
  saved: (meeting: Meeting) => void;
}

function initialTime(meeting: Meeting | undefined, day: string | undefined, zone: string) {
  if (meeting?.scheduled_at) return zoned(meeting.scheduled_at, zone);
  const next = Temporal.Now.zonedDateTimeISO(zone).add({ minutes: 30 }).round({
    smallestUnit: "minute", roundingIncrement: 15, roundingMode: "ceil",
  });
  return day && day > next.toPlainDate().toString()
    ? Temporal.PlainDate.from(day).toZonedDateTime({ timeZone: zone, plainTime: "10:00" }) : next;
}

function wallTime(day: string, time: string, zone: string) {
  try {
    return Temporal.PlainDateTime.from(day + "T" + time).toZonedDateTime(zone, { disambiguation: "reject" });
  } catch { return null; }
}

export default function ScheduleForm({meeting, zone, day, saved, close}: Props) {
  const [tz, setTz] = useState(meeting?.time_zone || zone);
  const [initial] = useState(() => initialTime(meeting, day, tz));
  const [date, setDate] = useState(initial.toPlainDate().toString());
  const [time, setTime] = useState(initial.toPlainTime().toString({smallestUnit: "minute"}));
  const [minutes, setMinutes] = useState(String(meeting?.duration_minutes ?? 30));
  const [title, setTitle] = useState(meeting?.title ?? "My Zoom Meeting");
  const [description, setDescription] = useState(meeting?.description ?? "");
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const start = wallTime(date, time, tz);
  const length = Number(minutes);
  const finish = Number.isInteger(length) && length > 0 && length <= 1440 ? start?.add({minutes: length}) : null;

  function editEnd(value: string) {
    if (!start || !value) return;
    const endDay = value <= time ? start.toPlainDate().add({days: 1}).toString() : date;
    const end = wallTime(endDay, value, tz);
    if (!end) return setError("That end time is skipped or repeated. Choose another time.");
    setError("");
    setMinutes(String(start.until(end).total("minutes")));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!title.trim()) return setError("Enter a meeting topic.");
    if (!start) return setError("Choose a valid time outside a skipped or repeated hour.");
    if (start.epochMilliseconds <= Date.now()) return setError("Choose a future start time.");
    if (!finish) return setError("Choose a duration between 1 and 1,440 minutes.");
    const data = { title: title.trim(), description: description.trim(), local_start: date + "T" + time,
      time_zone: tz, duration_minutes: length };
    setBusy(true);
    try {
      const response = await (meeting ? api.edit(meeting.id, data) : api.schedule(data));
      saved(response.meeting);
    } catch (err) {
      setBusy(false);
      setError(message(err));
    }
  }

  return <Modal title={meeting ? "Edit meeting" : "Schedule meeting"} hiddenTitle close={close}
    className={"schedule-dialog" + (expanded ? " large" : "")} busy={busy}>
    <form onSubmit={submit}>
      <div className="schedule-top">
        <button type="button" className="icon" aria-label="Toggle size" onClick={() => setExpanded(!expanded)}>
          {expanded ? <Minimize2 size={20}/> : <Maximize2 size={20}/>}
        </button>
        <button className="icon" type="button" aria-label="Close" onClick={close} disabled={busy}><X size={22}/></button>
      </div>
      <div className="schedule-scroll">
        <div className="notice"><Info/><span>Meetings appear in your Workplace calendar. External calendar sync is unavailable.</span></div>
        <input required className="topic" data-focus aria-label="Meeting topic" placeholder="Meeting topic"
          value={title} maxLength={120} onChange={e => setTitle(e.target.value)}/>
        <div className="time-pair">
          <input type="date" required aria-label="Start date" value={date} onChange={e => setDate(e.target.value)}/>
          <input type="time" required aria-label="Start time" value={time} onChange={e => setTime(e.target.value)}/>
          <ArrowRight size={19}/>
          <input type="time" aria-label="End time" value={finish?.toPlainTime().toString({smallestUnit:"minute"}) ?? ""}
            onChange={e => editEnd(e.target.value)}/>
          <input type="date" aria-label="End date" readOnly value={finish?.toPlainDate().toString() ?? ""}/>
        </div>
        <div className="schedule-options">
          <TimeZone value={tz} change={setTz}/>
          <label>Duration <input type="number" aria-label="Duration in minutes" min="1" max="1440" required
            value={minutes} onChange={e => setMinutes(e.target.value)}/> min</label>
        </div>
        <label className="block font-semibold">Description
          <textarea placeholder="Add a description" maxLength={2000} rows={2} value={description}
            onChange={e => setDescription(e.target.value)}/>
        </label>
        <h3>Meeting ID</h3>
        <div className="flex items-center gap-2"><span className="radio-dot"/>{meeting ? meeting.id : "Generate Automatically"}</div>
        <h3>Meeting Security</h3>
        <p className="muted">Anyone with the ID or invitation link can join after the host starts the meeting.</p>
        <details><summary><ChevronDown size={18}/>Advanced</summary>
          <p className="muted">Passcodes, waiting rooms, recurring meetings, Zoom AI and recording are unavailable in this educational clone.</p>
        </details>
      </div>
      <Alert>{error}</Alert>
      <div className="actions">
        <button className="btn plain" type="button" disabled={busy} onClick={close}>Cancel</button>
        <button className="btn primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </form>
  </Modal>;
}
