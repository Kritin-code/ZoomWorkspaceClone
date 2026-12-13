import { Temporal } from "@js-temporal/polyfill";

export function browserZone() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return zone === "Asia/Calcutta" ? "Asia/Kolkata" : zone;
}
export const zoned = (iso: string, zone: string) => Temporal.Instant.from(iso).toZonedDateTimeISO(zone);
export const clock = (date: Date, zone: string) =>
  date.toLocaleTimeString("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" });

export function displayDate(iso: string, zone: string) {
  return new Date(iso).toLocaleDateString("en-US", { timeZone: zone, month: "short", day: "numeric", year: "numeric" });
}

export function duration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return [hours && hours + " hr", minutes % 60 && minutes % 60 + " min"].filter(Boolean).join(" ") || "0 min";
}

export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
export const groupId = (id: string) => [id.slice(0, 3), id.slice(3, 7), id.slice(7)].join(" ");
export const meetingPath = (id: string) => "/meeting/?id=" + encodeURIComponent(id);
