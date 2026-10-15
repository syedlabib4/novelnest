export const READING_TIME_KEY = "reading-time-v1";
export type ReadingTime = { days: Record<string, number>; lease?: { owner: string; until: number } };
export const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export function addReadingInterval(days: Record<string, number>, start: number, end: number) {
  const result = { ...days };
  while (start < end) {
    const date = new Date(start), next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
    const stop = Math.min(next, end), key = dayKey(date);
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
  const today = dayKey(now), monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
  const week = dayKey(monday), month = dayKey(new Date(now.getFullYear(), now.getMonth(), 1));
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
