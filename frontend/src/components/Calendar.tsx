import { useEffect, useRef, useState } from "react";
import { CalendarPlus, ChevronLeft, ChevronRight, Info, Plus, RefreshCw, X } from "lucide-react";
import { Temporal } from "@js-temporal/polyfill";
import { api, message } from "@/lib/api";
import { clock, initials, zoned } from "@/lib/time";
import type { Meeting } from "@/lib/types";
import TimeZone from "./TimeZone";
import { Alert } from "./Modal";

type Day = Temporal.PlainDate;

interface Props {
  zone: string;
  setZone: (zone: string) => void;
  select: (meeting: Meeting) => void;
  schedule: (date: string) => void;
  name: string;
  revision: number;
  focusDay?: string;
}

function month(day: Day) {
  return day.toLocaleString("en-US", {month: "long", year: "numeric"});
}

function MiniMonth({day, today, choose}: {day: Day; today: Day; choose: (value: Day) => void}) {
  const first = day.with({day: 1});
  const start = first.subtract({days: first.dayOfWeek % 7});
  return <>
    <div className="flex items-center justify-between">
      <button aria-label="Previous month" className="icon" onClick={() => choose(day.subtract({months: 1}))}><ChevronLeft/></button>
      <strong>{month(day)}</strong>
      <button aria-label="Next month" className="icon" onClick={() => choose(day.add({months: 1}))}><ChevronRight/></button>
    </div>
    <div className="mini">
      {Array.from("SMTWTFS", (letter,i) => <span key={i}>{letter}</span>)}
      {Array.from({length: 42}, (_,i) => {
        const value = start.add({days:i});
        return <button key={value.toString()} className={value.month !== day.month ? "outside" : ""}
          aria-current={today.equals(value) ? "date" : undefined} aria-pressed={day.equals(value)}
          aria-label={value.toString()} onClick={() => choose(value)}>{value.day}</button>;
      })}
    </div>
  </>;
}

function dayEvents(events: Meeting[], day: Day, zone: string) {
  // Split meetings that span midnight so that each visible day gets its own block.
  const blocks = events.flatMap(meeting => {
    const start = zoned(meeting.scheduled_at!, zone);
    const end = start.add({minutes: meeting.duration_minutes!});
    const startDay = Temporal.PlainDate.compare(start.toPlainDate(), day);
    const endDay = Temporal.PlainDate.compare(end.toPlainDate(), day);
    if (startDay > 0 || endDay < 0) return [];
    const top = startDay < 0 ? 0 : start.hour * 60 + start.minute;
    const bottom = endDay > 0 ? 1440 : end.hour * 60 + end.minute;
    return bottom === 0 ? [] : [{meeting, top, bottom: Math.max(top + 25, bottom)}];
  });
  // Assign one column per concurrent meeting and reuse it once the meeting ends.
  const positioned: (typeof blocks[number] & {column: number; count: number})[] = [];
  let ends: number[] = [];
  let groupStart = 0;
  for (const block of blocks.sort((a, b) => a.top - b.top)) {
    if (ends.every(end => end <= block.top)) {
      groupStart = positioned.length;
      ends = [];
    }
    const free = ends.findIndex(end => end <= block.top);
    const column = free < 0 ? ends.length : free;
    ends[column] = block.bottom;
    positioned.push({...block, column, count: ends.length});
    if (free < 0) {
      for (let i = groupStart; i < positioned.length; i++) positioned[i].count = ends.length;
    }
  }
  return positioned;
}

export default function Calendar({zone, setZone, schedule, select, name, revision, focusDay}: Props) {
  const today = Temporal.Now.plainDateISO(zone);
  const [day, setDay] = useState(() => focusDay ? Temporal.PlainDate.from(focusDay) : today);
  const [view, setView] = useState(7);
  const [events, setEvents] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(true);
  const [reload, setReload] = useState(0);
  const grid = useRef<HTMLDivElement>(null);
  const first = view === 1 ? day : day.subtract({ days: view === 7 ? day.dayOfWeek % 7 : day.dayOfWeek - 1 });
  const days = Array.from({length:view}, (_,i) => first.add({days:i}));
  const from = first.toZonedDateTime(zone).toInstant().toString();
  const to = first.add({days:view}).toZonedDateTime(zone).toInstant().toString();

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const data = await api.calendar(from, to);
        if (active) setEvents(data.events);
      } catch (err) {
        if (active) setError(message(err));
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [from, to, reload, revision]);

  useEffect(() => {
    if (!grid.current || loading) return;
    const events = grid.current.querySelectorAll<HTMLElement>(".event");
    const target = Array.from(events).find(e => e.dataset.day === day.toString()) || events[0];
    grid.current.scrollTop = target ? Math.max(0, target.offsetTop - 90) : 7 * 80;
    const header = grid.current.querySelector<HTMLElement>('[data-date="' + day.toString() + '"]');
    if (header) grid.current.scrollLeft = Math.max(0, header.offsetLeft - 72);
  }, [day, from, loading, events]);

  function choose(next: Day) {
    setDay(next);
    if (view === 5 && next.dayOfWeek > 5) setView(7);
  }
  const step = view === 1 ? 1 : 7;
  const columns = {gridTemplateColumns: `72px repeat(${view}, minmax(95px, 1fr))`};
  return <div className="calendar">
    {notice && <div className="notice"><Info/><span>Meetings scheduled here appear in your Workplace calendar. External calendar sync is unavailable.</span>
      <button aria-label="Dismiss" className="icon ml-auto" onClick={() => setNotice(false)}><X size={19}/></button></div>}
    <div className="calendar-main">
      <aside className="calendar-side">
        <button className="add-meeting" onClick={() => schedule(day.toString())}>
          <CalendarPlus size={24}/>Schedule meeting<span><Plus/></span>
        </button>
        <MiniMonth day={day} today={today} choose={choose}/>
        <div className="owner"><span className="radio-dot"/><b>{initials(name)}</b>{name}</div>
        <TimeZone value={zone} change={setZone}/>
      </aside>
      <div className="week">
        <div className="week-nav">
          <button className="btn outline" onClick={() => choose(today)}>Today</button>
          <button className="icon" aria-label="Previous" onClick={() => choose(day.subtract({days:step}))}><ChevronLeft/></button>
          <button className="icon" aria-label="Next" onClick={() => choose(day.add({days:step}))}><ChevronRight/></button>
          <h1>{month(day)}</h1>
          <button aria-label="Refresh calendar" className="icon ml-auto" onClick={() => setReload(x => x + 1)}>
            <RefreshCw size={19} className={loading ? "animate-spin" : ""}/>
          </button>
          <select aria-label="Calendar view" value={view} onChange={e => setView(Number(e.target.value))}>
            <option value={1}>Day</option><option value={5}>Work week</option><option value={7}>Week</option>
          </select>
          <button className="btn primary mobile-add" aria-label="Schedule meeting" onClick={() => schedule(day.toString())}><Plus size={20}/></button>
        </div>
        <div className="mobile-zone"><TimeZone value={zone} change={setZone}/></div>
        <Alert>{error}</Alert>
        <div className="week-scroll" ref={grid}>
          <div className="days" style={columns}>
            <div className="zone-offset">{first.toZonedDateTime(zone).offset}</div>
            {days.map(d => <button key={d.toString()} data-date={d.toString()} aria-current={today.equals(d) ? "date" : undefined}
              onClick={() => { choose(d); setView(1); }}>
              {d.toLocaleString("en-US", {weekday: "short"})} <b>{d.day}</b>
            </button>)}
          </div>
          <div className="hours" style={columns}>
            <div>{Array.from({length:24}, (_,h) => <div key={h} className="hour-label">
              {h > 0 && <span>{h % 12 || 12} {h < 12 ? "AM" : "PM"}</span>}
            </div>)}</div>
            {days.map(d => <div key={d.toString()} className="day-column">
              {!loading && !error && dayEvents(events, d, zone).map(({meeting:m, top, bottom, column, count}) =>
                <button key={m.id} data-day={d.toString()} title={m.title} className="event" onClick={() => select(m)}
                  style={{top:top*80/60, height: Math.min(bottom-top,1440-top)*80/60, left:column*100/count+"%", width:100/count+"%"}}>
                  <strong>{m.title}</strong>
                  <span>{clock(new Date(m.scheduled_at!), zone)}{m.is_demo && " · Sample"}</span>
                </button>)}
            </div>)}
          </div>
        </div>
        {!loading && !error && events.length === 0 && <p className="empty-week">No meetings scheduled for this {view === 1 ? "day" : "week"}.</p>}
      </div>
    </div>
  </div>;
}
