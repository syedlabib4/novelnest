import { get, updateState } from "./storage";
export interface BookJob { kind: "upload" | "delete"; attempts: number; retryAt: number; completedParts?: number[]; capacityNotified?: boolean }
export const JOBS_KEY = "book-jobs-v1";
export const DELETED_KEY = "deleted-books-v1";
const changed = () => window.dispatchEvent(new Event("novelnest-library-updated"));
export const jobs = async () => await get<Record<string, BookJob>>("state", JOBS_KEY) ?? {};
export const deletedBooks = async () => await get<Record<string, true>>("state", DELETED_KEY) ?? {};
export const isDeleted = async (id: string) => Boolean((await deletedBooks())[id]);
export async function enqueueUpload(id: string) {
  if (await isDeleted(id)) return;
  await updateState<Record<string, BookJob>>(JOBS_KEY, old => ({ ...old, [id]: old?.[id] ?? { kind: "upload", attempts: 0, retryAt: 0 } }));
  changed();
}
export async function markDeleted(id: string) {
  await updateState<Record<string, true>>(DELETED_KEY, old => ({ ...old, [id]: true }));
  await updateState<Record<string, BookJob>>(JOBS_KEY, old => ({ ...old, [id]: { kind: "delete", attempts: 0, retryAt: 0 } }));
  changed();
}
export async function finishJob(id: string, kind: BookJob["kind"]) {
  await updateState<Record<string, BookJob>>(JOBS_KEY, old => { const next = { ...old }; if (next[id]?.kind === kind) delete next[id]; if (kind === "delete") for (const job of Object.values(next)) if (job.kind === "upload") { job.retryAt = 0; job.capacityNotified = false; } return next; });
  changed();
}
export async function capacityNotice(id: string) {
  let notify = false;
  await updateState<Record<string, BookJob>>(JOBS_KEY, old => { if (!old?.[id]) return old ?? {}; notify = !old[id].capacityNotified; return { ...old, [id]: { ...old[id], capacityNotified: true } }; });
  return notify;
}
export async function failJob(id: string, kind: BookJob["kind"]) {
  await updateState<Record<string, BookJob>>(JOBS_KEY, old => {
    if (old?.[id]?.kind !== kind) return old ?? {};
    const attempts = old[id].attempts + 1;
    return { ...old, [id]: { ...old[id], attempts, retryAt: Date.now() + Math.min(300000, 5000 * 2 ** Math.min(attempts - 1, 6)) + Math.floor(Math.random() * 1000) } };
  });
}
export async function saveCompletedPart(id: string, part: number) {
  await updateState<Record<string, BookJob>>(JOBS_KEY, old => old?.[id]?.kind === "upload" ? { ...old, [id]: { ...old[id], completedParts: [...new Set([...(old[id].completedParts ?? []), part])] } } : old ?? {});
}
export async function assertBookPresent(id: string, signal: AbortSignal) {
  signal.throwIfAborted();
  if (await isDeleted(id)) throw new DOMException("Book removed", "AbortError");
}
export function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException("Cancelled", "AbortError"));
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}
export async function withBookLock<T>(id: string, signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(`novelnest-book:${id}`, { signal }, work);
  // Older browsers use an atomic IndexedDB lease, renewed during long transfers.
  const key = `book-lock:${id}`, owner = crypto.randomUUID();
  let claimed = false;
  while (!claimed) {
    signal.throwIfAborted();
    await updateState<{ owner: string; until: number }>(key, old => {
      if (old && old.until > Date.now()) return old;
      claimed = true; return { owner, until: Date.now() + 30000 };
    });
    if (!claimed) await abortable(new Promise(resolve => setTimeout(resolve, 500)), signal);
  }
  const renew = setInterval(() => { void updateState<{ owner: string; until: number }>(key, old => old?.owner === owner ? { owner, until: Date.now() + 30000 } : old!).catch(() => {}); }, 10000);
  try { return await work(); }
  finally { clearInterval(renew); await updateState<{ owner: string; until: number }>(key, old => old?.owner === owner ? { owner, until: 0 } : old!).catch(() => {}); }
}
