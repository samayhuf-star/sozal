export const TIMEZONES = [
  "Asia/Kolkata",
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Dubai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
] as const;

export function dayKey(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function monthKey(date: Date, timeZone: string) {
  return dayKey(date, timeZone).slice(0, 7);
}

function timezoneOffsetMs(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const hour = map.hour === "24" ? 0 : Number(map.hour);
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    hour,
    Number(map.minute),
    Number(map.second),
  );
  return asUtc - date.getTime();
}

/** Interpret a `YYYY-MM-DDTHH:mm` wall time in `timeZone` as a UTC instant. */
export function zonedInputToUtc(local: string, timeZone: string) {
  const [datePart, timePart = "00:00"] = local.split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  const [hour, minute] = timePart.split(":").map(Number);
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  const first = timezoneOffsetMs(guess, timeZone);
  let result = new Date(guess.getTime() - first);
  const second = timezoneOffsetMs(result, timeZone);
  if (second !== first) result = new Date(guess.getTime() - second);
  return result;
}

export function formatInZone(date: Date, timeZone: string, options?: Intl.DateTimeFormatOptions) {
  const resolved: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...options,
    timeZone,
  };
  for (const key of Object.keys(resolved) as (keyof Intl.DateTimeFormatOptions)[]) {
    if (resolved[key] === undefined) delete resolved[key];
  }
  return new Intl.DateTimeFormat("en-US", resolved).format(date);
}

export function timeInZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${map.hour}:${map.minute}`;
}

export function shiftDayKey(key: string, days: number, timeZone: string) {
  const noon = zonedInputToUtc(`${key}T12:00`, timeZone);
  return dayKey(new Date(noon.getTime() + days * 86_400_000), timeZone);
}

export function weekdayIndex(key: string, timeZone: string) {
  const noon = zonedInputToUtc(`${key}T12:00`, timeZone);
  const name = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(noon);
  return { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[name] ?? 0;
}

export function mondayIndex(key: string, timeZone: string) {
  return (weekdayIndex(key, timeZone) + 6) % 7;
}

export function monthGrid(anchorKey: string, timeZone: string) {
  const [year, month] = anchorKey.split("-").map(Number);
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  const lead = mondayIndex(first, timeZone);
  const start = shiftDayKey(first, -lead, timeZone);
  return Array.from({ length: 42 }, (_, index) => shiftDayKey(start, index, timeZone));
}

export function replaceDateKeepTime(instant: Date | null, day: string, timeZone: string) {
  const time = instant ? timeInZone(instant, timeZone) : "09:00";
  return zonedInputToUtc(`${day}T${time}`, timeZone);
}
