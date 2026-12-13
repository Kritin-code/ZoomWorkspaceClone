import Link from "next/link";
import { CalendarDays, ChevronRight, History, Video } from "lucide-react";
import { clock, displayDate, duration } from "@/lib/time";
import type { Dashboard, Meeting } from "@/lib/types";

interface Props {
  data: Dashboard;
  zone: string;
  select: (meeting: Meeting) => void;
  query: string;
  owned: boolean;
}

export default function MeetingList({data, zone, select, query, owned}: Props) {
  const groups = [
    ["active", "Active meetings", Video],
    ["overdue", "Overdue meetings", History],
    ["upcoming", "Upcoming meetings", CalendarDays],
    ["recent", "Recent meetings", History],
  ] as const;
  const needle = query.toLocaleLowerCase();
  const digits = /^[\d\s-]+$/.test(needle) ? needle.replace(/\D/g,"") : "";
  return <>
    {query && <div className="flex justify-between gap-3 break-all">Results for “{query}” <Link href="/">Clear</Link></div>}
    {groups.map(([key, title, Icon]) => {
      const rows = data[key].filter(m => !query || (digits && m.id.includes(digits)) ||
        [m.title, m.description, displayDate((m.started_at || m.scheduled_at)!, zone)]
          .some(value => value.toLocaleLowerCase().includes(needle)));
      if (!rows.length && (key === "active" || key === "overdue")) return null;
      return <section className="meeting-list" id={key} key={key}>
        <div className="list-head"><Icon size={20}/><h2>{title}</h2>
          {!owned && key === "upcoming" && <Link href="/calendar/">View calendar</Link>}
        </div>
        {!rows.length && <p className="muted px-6 pb-5">No {query ? "matching " : ""}{title.toLowerCase()}</p>}
        {rows.map(m => {
          const at = (m.started_at || m.scheduled_at)!;
          const length = m.duration_minutes ? duration(m.duration_minutes) : "";
          const actual = m.actual_seconds === null ? "" : m.actual_seconds < 60 ? "Under 1 min" : duration(Math.floor(m.actual_seconds / 60));
          return <button className="meeting-row" key={m.id} onClick={() => select(m)}>
            <span className="row-time">{clock(new Date(at), zone)}<small>{displayDate(at, zone)}</small></span>
            <span className="row-topic"><strong>{m.title}</strong>
              <span>{m.is_demo && <em>Sample</em>}{actual || length || "In progress"}</span>
            </span>
            <span className="row-action">{!m.is_demo && (m.status === "active" ? "Rejoin" : m.status === "scheduled" ? "Manage" : "")}<ChevronRight size={18}/></span>
          </button>;
        })}
      </section>;
    })}
  </>;
}
