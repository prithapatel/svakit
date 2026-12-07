// Time zones with Intl only: offsets at any instant (daylight saving included) and wall-clock ↔ instant.

/** Offset of a zone from UTC at an instant, in minutes (e.g. +330 for India). */
export function zoneOffset(timeZone: string, instant: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60000);
}

/** The instant when the wall clock in `timeZone` shows the given date and time. */
export function wallToInstant(timeZone: string, year: number, month: number, day: number, hour: number, minute: number) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  // Two passes settle the offset across a daylight-saving change.
  let instant = guess - zoneOffset(timeZone, new Date(guess)) * 60000;
  instant = guess - zoneOffset(timeZone, new Date(instant)) * 60000;
  return new Date(instant);
}

export const formatOffset = (minutes: number) => {
  if (minutes === 0) return "UTC";
  const sign = minutes > 0 ? "+" : "−", abs = Math.abs(minutes);
  return `UTC${sign}${Math.floor(abs / 60)}${abs % 60 ? ":" + String(abs % 60).padStart(2, "0") : ""}`;
};

export function allZones(): string[] {
  try { return Intl.supportedValuesOf("timeZone"); } catch { return ["UTC", "Europe/London", "America/New_York", "Asia/Kolkata", "Asia/Tokyo"]; }
}
export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const zoneLabel = (zone: string) => zone === "UTC" ? "UTC" : zone.split("/").pop()!.replace(/_/g, " ");
export const zoneRegion = (zone: string) => zone.includes("/") ? zone.split("/")[0].replace(/_/g, " ") : "";

export const popularZones = ["America/Los_Angeles", "America/New_York", "America/Sao_Paulo", "Europe/London", "Europe/Paris", "Europe/Berlin", "Africa/Lagos", "Africa/Johannesburg", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Shanghai", "Asia/Tokyo", "Australia/Sydney", "Pacific/Auckland", "UTC"];

export function timeIn(timeZone: string, instant: Date, options: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" }) {
  return new Intl.DateTimeFormat("en-US", { timeZone, ...options }).format(instant);
}
/** Day difference between a zone's calendar date and a reference zone's (−1, 0, +1). */
export function dayShift(timeZone: string, reference: string, instant: Date) {
  const day = (zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
  const a = day(timeZone), b = day(reference);
  return a === b ? 0 : a > b ? 1 : -1;
}
/** Hour of the day (0–23) in a zone. */
export const hourIn = (timeZone: string, instant: Date) => Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(instant));
