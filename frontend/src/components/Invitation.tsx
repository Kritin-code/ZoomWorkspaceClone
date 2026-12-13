import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { groupId } from "@/lib/time";
import type { Meeting } from "@/lib/types";

function CopyRow({label, text, display = text}: {label: string; text: string; display?: string}) {
  const [status, setStatus] = useState("");
  return <div className="copy-row">
    <span>{label}</span>
    <span className="select-all break-all">{display}</span>
    <button type="button" aria-label={"Copy " + label} title={"Copy " + label} className="icon" onClick={async () => {
      try {
        await navigator.clipboard.writeText(text);
        setStatus("Copied");
        setTimeout(() => setStatus(""), 2000);
      } catch { setStatus("Select the text to copy it manually."); }
    }}>{status === "Copied" ? <Check size={18}/> : <Copy size={18}/>}</button>
    <small role="status">{status}</small>
  </div>;
}

export default function Invitation({meeting}: {meeting: Meeting}) {
  if (meeting.is_demo) return <p className="muted">Sample meeting · Read only</p>;
  return <>
    <CopyRow label="meeting ID" text={meeting.id} display={groupId(meeting.id)}/>
    {meeting.invite_url && <CopyRow label="invitation link" text={meeting.invite_url}/>}
  </>;
}
