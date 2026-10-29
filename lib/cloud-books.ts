import type { BookSummary, Novel, ReadingPage } from "./types";
import { getPage, markCloudBook, get, patchBook, updateState, allBooks } from "./storage";
import { ensureBookIndexed } from "./book-indexing";
import { jobs, deletedBooks, isDeleted, enqueueUpload, markDeleted, finishJob, failJob, saveCompletedPart, assertBookPresent, withBookLock, abortable, capacityNotice, DELETED_KEY } from "./book-work";
import { recordMetric } from "./performance";
export class CloudRequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
function cloudFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  return fetch(input, { ...init, signal: AbortSignal.any([...(init.signal ? [init.signal] : []), AbortSignal.timeout(45000)]) });
}

async function result(response: Response) {
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new CloudRequestError(data?.error || "The cloud shelf could not be reached. Your saved offline books are still available.", response.status);
  if (!data || typeof data !== "object") throw new Error("Cloud storage returned an unreadable response. Open the production link and retry; your offline books are safe.");
  return data;
}
async function parallel(count: number, work: (index: number) => Promise<void>) {
  let next = 0;
  const outcomes = await Promise.allSettled(Array.from({ length: Math.min(3, count) }, async () => { while (next < count) await work(next++); }));
  const failure = outcomes.find(item => item.status === "rejected");
  if (failure?.status === "rejected") throw failure.reason;
}
export async function cloudBooks(signal?: AbortSignal): Promise<BookSummary[] | null> {
  const response = await cloudFetch("/api/books", { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000), cache: "no-store" });
  if (response.status === 503) { const data = await response.json().catch(() => null); if (data?.configured === false) return null; throw new Error(data?.error || "Cloud storage is unavailable."); }
  const data = await result(response);
  if (!Array.isArray(data.books)) throw new Error("Cloud books could not load. Please retry; your offline books are safe.");
  if (Array.isArray(data.deletedIds) && data.deletedIds.length) {
    await updateState<Record<string, true>>(DELETED_KEY, old => ({ ...old, ...Object.fromEntries(data.deletedIds.filter((id: unknown) => typeof id === "string").map((id: string) => [id, true])) }));
    for (const id of data.deletedIds) controllers.get(id)?.abort();
  }
  const deleted = await deletedBooks();
  return data.books.filter((book: BookSummary) => !deleted[book.id]);
}
export async function uploadCloudBook(novel: Novel, pages: ReadingPage[], signal: AbortSignal, onProgress: (progress: number, label: string) => void): Promise<boolean> {
  await assertBookPresent(novel.id, signal);
  if (!navigator.onLine) throw new Error("Connect to upload a book to your cloud shelf. Your existing offline books are still available.");
  const response = await cloudFetch("/api/books", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: novel.id, title: novel.title.slice(0, 500), filename: novel.filename.slice(0, 500), size: novel.size, pageCount: novel.pageCount, outline: novel.outline }), signal });
  if (response.status === 503) { const data = await response.json().catch(() => null); if (data?.configured === false) return false; throw new Error(data?.error || "Cloud storage is unavailable."); }
  const started = await result(response); if (started.alreadyUploaded) return true;
  const headers = { "x-upload-token": started.token }, base = `/api/books?id=${encodeURIComponent(novel.id)}`;
  try {
    const saved = started.resumed ? await result(await cloudFetch(`${base}&upload=1`, { headers, signal })) : { parts: [], pages: [] };
    const count = Math.ceil(novel.size / started.partBytes);
    await parallel(count, async index => {
      await assertBookPresent(novel.id, signal);
      if (saved.parts?.includes(index)) return;
      await result(await cloudFetch(`${base}&part=${index}`, { method: "PUT", headers: { ...headers, "Content-Type": "application/octet-stream" }, body: novel.pdf.slice(index * started.partBytes, (index + 1) * started.partBytes), signal }));
      await saveCompletedPart(novel.id, index);
      onProgress(95 + Math.round((index + 1) / count * 2), "Saving your PDF to the cloud shelf…");
    });
    let batch: Pick<ReadingPage, "number" | "paragraphs">[] = [], size = 0;
    const send = async () => { if (!batch.length) return; await result(await cloudFetch(base, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ pages: batch }), signal })); batch = []; size = 0; };
    for (const page of pages) {
      const value = { number: page.number, paragraphs: page.paragraphs }, length = new TextEncoder().encode(JSON.stringify(value)).byteLength;
      if (batch.length && (batch.length >= 50 || size + length > 900000)) await send();
      batch.push(value); size += length;
    }
    await send(); onProgress(99, "Getting the book ready for chat…");
    await assertBookPresent(novel.id, signal);
    await result(await cloudFetch(base, { method: "POST", headers, signal }));
    return true;
  } catch (error) {
    // Retain the reservation and completed parts for a reload/network retry.
    // The server expires abandoned uploads; only explicit deletion removes books.
    throw error;
  }
}
export async function downloadCloudBook(summary: BookSummary, signal?: AbortSignal): Promise<{ novel: Novel; pages: ReadingPage[] }> {
  let latest = summary;
  const parts: ArrayBuffer[] = [], base = `/api/books?id=${encodeURIComponent(summary.id)}`;
  const binary = parallel(Math.ceil(summary.size / (1024 * 1024)), async i => {
    const response = await cloudFetch(`${base}&part=${i}`, { cache: "no-store", signal });
    if (!response.ok) await result(response);
    parts[i] = await response.arrayBuffer();
  });
  const pages: ReadingPage[] = []; let start: number | null = 1;
  await Promise.all([binary, (async () => { while (start) { const data = await result(await cloudFetch(`${base}&start=${start}`, { cache: "no-store", signal })); pages.push(...data.pages); start = data.next; if (data.book) latest = data.book; } })()]);
  if (pages.length !== summary.pageCount || parts.reduce((size, part) => size + part.byteLength, 0) !== summary.size) throw new Error("The cloud download was incomplete. Please retry.");
  return { novel: { ...latest, cloud: true, pdf: new Blob(parts, { type: "application/pdf" }) }, pages };
}
export async function deleteCloudBook(id: string) {
  const response = await cloudFetch(`/api/books?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  if (response.status !== 404) await result(response);
}
const pendingUploads = new Map<string, Promise<void>>();
const controllers = new Map<string, AbortController>();
const downloads = new Map<string, AbortController>();
let channel: BroadcastChannel | undefined;
function cancellationChannel() {
  if (!channel && typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel("novelnest-book-work");
    channel.onmessage = event => { if (event.data?.type === "cancel") { controllers.get(event.data.id)?.abort(); downloads.get(event.data.id)?.abort(); } };
  }
  return channel;
}
export async function cancelBookUpload(id: string) {
  await markDeleted(id); controllers.get(id)?.abort(); downloads.get(id)?.abort(); cancellationChannel()?.postMessage({ type: "cancel", id });
  window.dispatchEvent(new Event("novelnest-library-updated"));
}
export async function prepareBookChat(novel: Novel, signal: AbortSignal, onProgress: (label: string) => void, background = false) {
  const pending = pendingUploads.get(novel.id);
  if (pending) { await pending; signal.throwIfAborted(); return; }
  cancellationChannel();
  const controller = new AbortController(), combined = AbortSignal.any([controller.signal, signal]);
  controllers.set(novel.id, controller);
  const task = withBookLock(novel.id, combined, async () => {
    await assertBookPresent(novel.id, combined);
    if (background && ((await jobs())[novel.id]?.retryAt ?? 0) > Date.now()) return;
    await enqueueUpload(novel.id);
    const latest = await get<Novel>("books", novel.id);
    if (!latest) throw new DOMException("Book removed", "AbortError");
    if (latest.cloud) { await finishJob(novel.id, "upload"); return; }
    const started = performance.now();
    try {
      await prepareCloudBook(latest, combined, onProgress);
      await assertBookPresent(novel.id, combined); await finishJob(novel.id, "upload");
      recordMetric("upload", performance.now() - started, { success: true });
      window.dispatchEvent(new Event("novelnest-library-updated"));
    } catch (error) {
      if (error instanceof CloudRequestError && error.status === 410) await markDeleted(novel.id);
      if (!await isDeleted(novel.id)) await failJob(novel.id, "upload");
      recordMetric("upload", performance.now() - started, { success: false }); throw error;
    }
  });
  pendingUploads.set(novel.id, task);
  try { await task; } finally { if (pendingUploads.get(novel.id) === task) { pendingUploads.delete(novel.id); controllers.delete(novel.id); } }
}
async function prepareCloudBook(novel: Novel, signal: AbortSignal, onProgress: (label: string) => void) {
  if (novel.cloud) return;
  await abortable(ensureBookIndexed(novel, undefined, onProgress), signal);
  const pages: ReadingPage[] = [];
  for (let number = 1; number <= novel.pageCount; number++) { signal.throwIfAborted(); const page = await getPage(novel.id, number); if (!page) throw new Error("A book page is missing. Please import this PDF again."); pages.push(page); }
  const indexed = await get<Novel>("books", novel.id);
  if (!indexed) throw new Error("This book was removed.");
  if (!await uploadCloudBook(indexed, pages, signal, (_, label) => onProgress(label))) throw new Error("Book chat needs the cloud shelf to be configured first.");
  await markCloudBook(novel.id);
}
let draining: Promise<void> | undefined;
export function drainBookJobs(onError: (error: unknown) => void = () => {}, force = false) {
  if (draining) return draining;
  draining = (async () => {
    if (!navigator.onLine || document.hidden) return;
    for (const book of await allBooks()) if (book.pendingCloudUpload || !book.cloud) await enqueueUpload(book.id);
    for (const [id, job] of Object.entries(await jobs())) {
      if (!force && job.retryAt > Date.now()) continue;
      try {
        if (job.kind === "delete") await withBookLock(id, new AbortController().signal, async () => { await deleteCloudBook(id); await finishJob(id, "delete"); });
        else { const book = await get<Novel>("books", id); if (book && !await isDeleted(id)) await prepareBookChat(book, new AbortController().signal, () => {}, !force); else await finishJob(id, "upload"); }
      } catch (error) { if (job.kind === "delete") await failJob(id, "delete"); if (error instanceof CloudRequestError && error.message.startsWith("Not enough cloud storage.") && !force && !await capacityNotice(id)) continue; if (!(error instanceof DOMException && error.name === "AbortError")) onError(error); }
    }
  })().finally(() => { draining = undefined; });
  return draining;
}
const caching = new Map<string, Promise<void>>();
export async function cacheRemoteBook(id: string) {
  if (caching.has(id)) return caching.get(id);
  const task = (async () => {
    const book = await get<Novel>("books", id); if (!book?.remotePdf || await isDeleted(id)) return;
    const controller = new AbortController(); downloads.set(id, controller);
    await patchBook(id, { cacheState: "downloading" }); window.dispatchEvent(new Event("novelnest-library-updated"));
    try { const downloaded = await downloadCloudBook(book, controller.signal); if (await isDeleted(id)) return; await patchBook(id, { pdf: downloaded.novel.pdf, remotePdf: false, cacheState: undefined, textIndexed: true }, downloaded.pages); }
    catch (error) { if (!await isDeleted(id)) await patchBook(id, { cacheState: "paused" }).catch(() => {}); throw error; }
    finally { downloads.delete(id); window.dispatchEvent(new Event("novelnest-library-updated")); }
  })().finally(() => caching.delete(id));
  caching.set(id, task); return task;
}
export async function syncRecognizedPage(bookId: string, page: ReadingPage) {
  await result(await cloudFetch(`/api/books?id=${encodeURIComponent(bookId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ number: page.number, paragraphs: page.paragraphs }) }));
}
