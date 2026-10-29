import { allBooks, get, put, savePosition, updateState } from "./storage";
import { READING_TIME_KEY, type ReadingTime } from "./reading-time";

export const CLOUD_TIME_KEY = "cloud-reading-time-v1";
export interface CloudTime { days: Record<string, number>; localDays: Record<string, number>; positions?: Record<string, number>; syncedAt?: number }
let pending: Promise<void> | undefined;
export function syncReadingProgress(force = true) {
  if (pending) return pending;
  pending = (async () => {
    if (!navigator.onLine) throw new Error("You’re offline. Reading progress will sync when connected.");
    await updateState<string>("reading-device-v1", previous => previous ?? crypto.randomUUID());
    const [deviceId, local, books, previous] = await Promise.all([get<string>("state", "reading-device-v1"), get<ReadingTime>("state", READING_TIME_KEY), allBooks(), get<CloudTime>("state", CLOUD_TIME_KEY)]);
    const days = local?.days ?? {};
    const positions = books.map(book => ({ id: book.id, page: book.currentPage, scroll: book.scroll, updatedAt: book.progressUpdatedAt ?? (book.currentPage > 1 ? 2 : 1) })).filter(position => position.updatedAt > (previous?.positions?.[position.id] ?? 0));
    const changedDays = Object.fromEntries(Object.entries(days).filter(([day, value]) => value > (previous?.localDays[day] ?? 0)));
    if (!force && !positions.length && !Object.keys(changedDays).length && Date.now() - (previous?.syncedAt ?? 0) < 30000) return;
    const body = JSON.stringify({ deviceId, days: changedDays, positions });
    const response = await fetch("/api/progress", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: body.length < 60000, cache: "no-store", signal: AbortSignal.timeout(20000) });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.days || !Array.isArray(data.positions)) throw new Error(data?.error ?? "Cloud progress could not sync. Your progress is saved on this device.");
    await put("state", CLOUD_TIME_KEY, { days: data.days, localDays: days, syncedAt: Date.now(), positions: { ...previous?.positions, ...Object.fromEntries(positions.map(position => [position.id, position.updatedAt])), ...Object.fromEntries(data.positions.map((position: { id: string; updatedAt: number }) => [position.id, position.updatedAt])) } });
    for (const position of data.positions) {
      const book = books.find(item => item.id === position.id);
      if (book) await savePosition(book.id, position.page, position.scroll, position.updatedAt, true);
    }
    window.dispatchEvent(new Event("novelnest-progress-synced"));
  })().finally(() => { pending = undefined; });
  return pending;
}

export function combinedReadingDays(local: Record<string, number>, cloud?: CloudTime) {
  if (!cloud) return local;
  const days = { ...cloud.days };
  for (const [day, value] of Object.entries(local)) days[day] = (days[day] ?? 0) + Math.max(0, value - (cloud.localDays[day] ?? 0));
  return days;
}
