import { browserZone } from "@/lib/time";

export default function TimeZone({value, change}: {value: string; change: (zone: string) => void}) {
  const zones = new Set([browserZone(), value, "UTC", "Asia/Kolkata",
    ...Intl.supportedValuesOf("timeZone").filter(zone => zone !== "Asia/Calcutta")]);
  return <select aria-label="Time zone" value={value} onChange={e => change(e.target.value)}>
    {[...zones].map(zone => <option key={zone}>{zone}</option>)}
  </select>;
}
