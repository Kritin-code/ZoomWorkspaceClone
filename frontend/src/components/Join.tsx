import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { api, message } from "@/lib/api";
import { meetingPath } from "@/lib/time";
import Modal, { Alert } from "./Modal";

export default function Join({initial = "", defaultName, close}: {initial?: string; defaultName: string; close: () => void}) {
  const [reference, setReference] = useState(initial);
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !reference.trim() || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.resolve(reference.trim());
      if (result.is_demo) throw new Error("Sample meetings are read-only.");
      if (result.status === "scheduled") throw new Error("Waiting for the host to start this meeting. Try joining again shortly.");
      if (result.status !== "active") throw new Error("This meeting has been " + result.status + ".");
      const { meeting } = await api.join(result.id, name.trim());
      router.replace(meetingPath(meeting.id));
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }
  return <Modal title="Join Meeting" close={close} busy={busy} hiddenTitle className="join-dialog">
    <h2>Join Meeting</h2>
    <form onSubmit={submit} className="grid gap-5">
      <label>Meeting ID or invitation link
        <input data-focus={!initial || undefined} value={reference} required maxLength={512}
          onChange={e => setReference(e.target.value)} autoComplete="off"/>
      </label>
      <label>Display name
        <input data-focus={!!initial || undefined} value={name} required maxLength={80}
          onChange={e => setName(e.target.value)} autoComplete="name"/>
      </label>
      <Alert>{error}</Alert>
      <div className="actions">
        <button className="btn" type="button" onClick={close} disabled={busy}>Cancel</button>
        <button className="btn primary" disabled={busy || !name.trim() || !reference.trim()}>{busy ? "Joining…" : "Join"}</button>
      </div>
    </form>
  </Modal>;
}
