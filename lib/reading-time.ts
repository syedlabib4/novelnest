export const READING_TIME_KEY = "reading-time-v1";
export type ReadingTime = { days: Record<string, number>; lease?: { owner: string; until: number } };
export const READING_TIME_ZONE = "Asia/Karachi";
const calendar = new Intl.DateTimeFormat("en-CA", { timeZone: READING_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
export const dayKey = (date: Date) => {
  const parts = calendar.formatToParts(date), value = (type: string) => parts.find(part => part.type === type)!.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
};

export function addReadingInterval(days: Record<string, number>, start: number, end: number) {
  const result = { ...days };
  while (start < end) {
    const key = dayKey(new Date(start));
    // Pakistan standard time is UTC+05:00, independent of the device's zone.
    const next = Date.parse(`${key}T00:00:00+05:00`) + 86400000;
    const stop = Math.min(next, end);
    result[key] = (result[key] || 0) + stop - start;
    start = stop;
  }
  return result;
}

// Only the tab holding the short lease may add time. Expired leases also prevent
// a suspended browser or sleeping device from adding hours on its next tick.
export function recordReadingTime(previous: ReadingTime | undefined, owner: string, start: number, end: number, elapsed: number, running: boolean): ReadingTime {
  const state = previous ?? { days: {} };
  const owned = state.lease?.owner === owner;
  const duration = owned ? Math.max(0, Math.min(elapsed, end - start, state.lease!.until - start)) : 0;
  const days = duration ? addReadingInterval(state.days, start, start + duration) : state.days;
  const available = !state.lease || owned || state.lease.until <= end;
  const lease = running && available ? { owner, until: end + 15000 } : owned ? undefined : state.lease;
  return { days, ...(lease ? { lease } : {}) };
}

export function readingTotals(days: Record<string, number>, now = new Date()) {
  const today = dayKey(now), date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  const week = date.toISOString().slice(0, 10), month = `${today.slice(0, 7)}-01`;
  let weekTotal = 0, monthTotal = 0;
  for (const [date, value] of Object.entries(days)) {
    if (!Number.isFinite(value) || value < 0 || date > today) continue;
    if (date >= week) weekTotal += value;
    if (date >= month) monthTotal += value;
  }
  return { today: days[today] || 0, week: weekTotal, month: monthTotal };
}
export function formatReadingTime(milliseconds: number) {
  const minutes = Math.floor(Math.max(0, milliseconds) / 60000);
  if (milliseconds > 0 && minutes === 0) return "<1m";
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
}
