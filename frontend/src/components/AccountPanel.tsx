import { useState } from "react";
import { api, message } from "@/lib/api";
import { Alert } from "./Modal";

type Action = "login" | "signup" | "logout";

export default function AccountPanel({username}: {username: string | null}) {
  const [mode, setMode] = useState<Action>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(action: Action, form?: FormData) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api.account(action, form ? {
        username: String(form.get("username")).trim(), password: String(form.get("password")),
      } : undefined);
      // Empty all in-memory meeting data on identity changes, including other tabs.
      if (typeof BroadcastChannel !== "undefined") {
        const updates = new BroadcastChannel("workplace.account");
        updates.postMessage("changed");
        updates.close();
      }
      window.location.reload();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }
  return <section className="account-section">
    <h3>{username ? "Signed in as " + username : "Optional account"}</h3>
    <p className="muted">{username ? "Sign out to return to your guest meetings on this browser." :
      "Your guest meetings stay separate. Sign in to access your account meetings on another device."}</p>
    <Alert>{error}</Alert>
    {username ? <button className="btn mt-4" disabled={busy} onClick={() => submit("logout")}>Sign out</button> :
      mode ? <form className="tool-form" onSubmit={e => {
        e.preventDefault();
        submit(mode, new FormData(e.currentTarget));
      }}>
        <label>Username<input required name="username" autoComplete="username" minLength={3} maxLength={40}/></label>
        <label>Password<input type="password" name="password" required maxLength={128}
          minLength={mode === "signup" ? 10 : 1} autoComplete={mode === "signup" ? "new-password" : "current-password"}/></label>
        {mode === "signup" && <small>Choose a unique password of at least 10 characters. Password recovery is unavailable.</small>}
        <div className="actions">
          <button type="button" className="btn" disabled={busy} onClick={() => {setMode(undefined); setError("");}}>Cancel</button>
          <button className="btn primary" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button>
        </div>
      </form> : <div className="actions">
        <button className="btn" onClick={() => setMode("signup")}>Sign up</button>
        <button className="btn primary" onClick={() => setMode("login")}>Sign in</button>
      </div>}
  </section>;
}
