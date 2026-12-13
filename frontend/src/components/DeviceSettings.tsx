import { useEffect, useState } from "react";
import { Mic, Video } from "lucide-react";
import type { useConference } from "@/hooks/useConference";
import Modal from "./Modal";

export default function DeviceSettings({call, close}: {call: ReturnType<typeof useConference>; close: () => void}) {
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    const devices = navigator.mediaDevices;
    if (!devices?.enumerateDevices) return;
    let active = true;
    async function refresh() {
      const list = await devices.enumerateDevices().catch(() => []);
      if (active) setInputs(list.filter(item => !!item.deviceId));
    }
    refresh();
    devices.addEventListener("devicechange", refresh);
    return () => {
      active = false;
      devices.removeEventListener("devicechange", refresh);
    };
  }, [call.local]);
  return <Modal title="Audio and video settings" className="dark-dialog input-settings" close={close}>
    <p>Choose a device to use in this meeting. Switching preserves your current mute and camera settings.</p>
    {(["audio", "video"] as const).map(kind => {
      const name = kind === "audio" ? "Microphone" : "Camera";
      const options = inputs.filter(d => d.kind === kind + "input");
      const current = call.local?.getTracks().find(t => t.kind === kind);
      return <div key={kind} className="input-group">
        <label htmlFor={kind}>{kind === "audio" ? <Mic/> : <Video/>}{name}</label>
        <select id={kind} value={current?.getSettings().deviceId || ""} disabled={!options.length || call.pending}
          onChange={event => call.toggle(kind, event.target.value)}>
          <option value="" disabled>{options.length ? "Choose and start a device" : "Allow access to list devices"}</option>
          {options.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || name + " " + (i+1)}</option>)}
        </select>
        <button className="btn" disabled={call.pending} onClick={() => call.toggle(kind)}>
          {current?.enabled ? "Turn off " : "Turn on "}{name.toLowerCase()}</button>
      </div>;
    })}
    {call.notice && <p role="status">{call.notice}</p>}
    <div className="actions"><button className="btn primary" onClick={close}>Done</button></div>
  </Modal>;
}
