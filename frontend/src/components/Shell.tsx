"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useEffect, useRef, useState } from "react";
import {
  Bell, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ContactRound, Ellipsis,
  History, House, MessagesSquare, Search, Settings, X,
} from "lucide-react";
import { Information, Profile } from "./PersonalTools";
import { session } from "@/lib/api";
import { initials } from "@/lib/time";

export const ProfileName = createContext("");

function Brand() {
  return <Link href="/" className="brand" aria-label="Zoom Workplace home" title="Unofficial educational clone">
    <svg width="110" height="30" viewBox="0 0 110 30" aria-hidden="true">
      <g stroke="currentColor" fill="none" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2.5 5.8H20L2.5 24.2H20"/>
        <circle cx="35" cy="15" r="9.7"/><circle cx="59.6" cy="15" r="9.7"/>
        <path d="M76 24V6M76 13a7.8 7.8 0 0 1 15.6 0v11M91.6 13a7.8 7.8 0 0 1 15.6 0v11"/>
      </g>
    </svg><span>Workplace</span>
  </Link>;
}

export default function Shell({children}: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [username, setUsername] = useState<string | null>(null);
  const [profile, setProfile] = useState("");
  const [searching, setSearching] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    session().then(s => {
      setProfile(s.display_name);
      setUsername(s.username);
    }).catch(() => {});
    const updates = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("workplace.account") : null;
    if (updates) updates.onmessage = () => window.location.reload();
    function shortcut(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearching(true);
        input.current?.focus();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => { updates?.close(); window.removeEventListener("keydown", shortcut); };
  }, []);
  function placeholder(label: string) {
    return { title: label + " · Unavailable", onClick: () => setNotice(label) };
  }
  function admin() {
    setNotice("");
    router.push("/?scope=owned");
  }
  return <>
    <header className="topbar">
      <Brand/>
      <div className="toplinks"><button {...placeholder("Discover products")}>Discover products <ChevronDown/></button>
        <button {...placeholder("Pricing")}>Pricing</button></div>
      <div className="history">
        <button aria-label="Back" onClick={() => router.back()}><ChevronLeft/></button>
        <button aria-label="Forward" onClick={() => router.forward()}><ChevronRight/></button>
        <Link href="/#recent" title="Recent meetings"><History size={18}/></Link>
      </div>
      <form role="search" className={"search " + (searching ? "expanded" : "")} onSubmit={e => {
        e.preventDefault();
        router.push("/?q=" + encodeURIComponent(input.current!.value.trim()));
        setSearching(false);
        input.current!.value = "";
        input.current!.blur();
      }}>
        <button type="button" aria-label="Search meetings" onClick={() => { if (input.current?.value.trim()) input.current.form?.requestSubmit(); else { setSearching(true); input.current?.focus(); } }}><Search size={20}/></button>
        <input ref={input} type="search" aria-label="Search meetings" placeholder="Search  (Ctrl+K)" onFocus={() => setSearching(true)}
          onKeyDown={e => { if (e.key === "Escape") setSearching(false); }}/>
        {searching && <button type="button" aria-label="Close search" onClick={() => setSearching(false)}><X size={18}/></button>}
      </form>
      <div className="top-right">
        <button className="admin" onClick={admin}>Admin Center</button>
        <button className="btn download" {...placeholder("Download")}>Download</button>
        <button className="btn primary upgrade" {...placeholder("Upgrade")}>Upgrade</button>
        <button aria-label="Notifications" className="icon" {...placeholder("Notifications")}><Bell size={20}/></button>
        <button className="profile" aria-label="Profile" onClick={() => setNotice("Profile")}>{profile ? initials(profile) : "…"}<i/></button>
      </div>
    </header>
    <div className="frame">
      <nav className="rail" aria-label="Workplace">
        <Link href="/" aria-current={path === "/" || path === "/join/" ? "page" : undefined}><House/>Home</Link>
        <button {...placeholder("Chat")}><MessagesSquare/>Chat</button>
        <Link href="/calendar/" aria-current={path.startsWith("/calendar") ? "page" : undefined}><CalendarDays/>Calendar</Link>
        <button {...placeholder("Contacts")}><ContactRound/>Contacts</button>
        <button {...placeholder("More")}><Ellipsis/>More</button>
        <button {...placeholder("Settings")}><Settings/>Settings</button>
      </nav>
      <main className={"workspace" + (path.startsWith("/meeting") ? " in-room" : "")}><ProfileName.Provider value={profile}>{children}</ProfileName.Provider></main>
    </div>
    {notice === "Profile" ? <Profile name={profile} username={username} openAdmin={admin} close={() => setNotice("")}
      saved={name => {setProfile(name); setNotice("");}}/> :
      notice && <Information label={notice} close={() => setNotice("")}/>}
  </>;
}
