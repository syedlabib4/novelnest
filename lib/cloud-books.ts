import type { BookSummary, Novel, ReadingPage } from "./types";
import { getPage, markCloudBook, get, patchBook } from "./storage";
import { ensureBookIndexed } from "./book-indexing";
export class CloudRequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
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
  const response = await fetch("/api/books", { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000), cache: "no-store" });
  if (response.status === 503) { const data = await response.json().catch(() => null); if (data?.configured === false) return null; throw new Error(data?.error || "Cloud storage is unavailable."); }
  const data = await result(response);
  if (!Array.isArray(data.books)) throw new Error("Cloud books could not load. Please retry; your offline books are safe.");
  return data.books;
}
export async function uploadCloudBook(novel: Novel, pages: ReadingPage[], signal: AbortSignal, onProgress: (progress: number, label: string) => void): Promise<boolean> {
  if (!navigator.onLine) throw new Error("Connect to upload a book to your cloud shelf. Your existing offline books are still available.");
  const response = await fetch("/api/books", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: novel.id, title: novel.title.slice(0, 500), filename: novel.filename.slice(0, 500), size: novel.size, pageCount: novel.pageCount, outline: novel.outline }), signal });
  if (response.status === 503) { const data = await response.json().catch(() => null); if (data?.configured === false) return false; throw new Error(data?.error || "Cloud storage is unavailable."); }
  const started = await result(response); if (started.alreadyUploaded) return true;
  const headers = { "x-upload-token": started.token }, base = `/api/books?id=${encodeURIComponent(novel.id)}`;
  try {
    const saved = started.resumed ? await result(await fetch(`${base}&upload=1`, { headers, signal })) : { parts: [], pages: [] };
    const count = Math.ceil(novel.size / started.partBytes);
    await parallel(count, async index => {
      signal.throwIfAborted();
      if (saved.parts?.includes(index)) return;
      await result(await fetch(`${base}&part=${index}`, { method: "PUT", headers: { ...headers, "Content-Type": "application/octet-stream" }, body: novel.pdf.slice(index * started.partBytes, (index + 1) * started.partBytes), signal }));
      onProgress(95 + Math.round((index + 1) / count * 2), "Saving your PDF to the cloud shelf…");
    });
    let batch: Pick<ReadingPage, "number" | "paragraphs">[] = [], size = 0;
    const send = async () => { if (!batch.length) return; await result(await fetch(base, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ pages: batch }), signal })); batch = []; size = 0; };
    for (const page of pages) {
      const value = { number: page.number, paragraphs: page.paragraphs }, length = new TextEncoder().encode(JSON.stringify(value)).byteLength;
      if (batch.length && (batch.length >= 50 || size + length > 900000)) await send();
      batch.push(value); size += length;
    }
    await send(); onProgress(99, "Getting the book ready for chat…");
    await result(await fetch(base, { method: "POST", headers, signal }));
    return true;
  } catch (error) {
    // Retain the reservation and completed parts for a reload/network retry.
    // The server expires abandoned uploads; only explicit deletion removes books.
    throw error;
  }
}
export async function downloadCloudBook(summary: BookSummary): Promise<{ novel: Novel; pages: ReadingPage[] }> {
  let latest = summary;
  const parts: ArrayBuffer[] = [], base = `/api/books?id=${encodeURIComponent(summary.id)}`;
  const binary = parallel(Math.ceil(summary.size / (1024 * 1024)), async i => {
    const response = await fetch(`${base}&part=${i}`, { cache: "no-store" });
    if (!response.ok) await result(response);
    parts[i] = await response.arrayBuffer();
  });
  const pages: ReadingPage[] = []; let start: number | null = 1;
  await Promise.all([binary, (async () => { while (start) { const data = await result(await fetch(`${base}&start=${start}`, { cache: "no-store" })); pages.push(...data.pages); start = data.next; if (data.book) latest = data.book; } })()]);
  if (pages.length !== summary.pageCount || parts.reduce((size, part) => size + part.byteLength, 0) !== summary.size) throw new Error("The cloud download was incomplete. Please retry.");
  return { novel: { ...latest, cloud: true, pdf: new Blob(parts, { type: "application/pdf" }) }, pages };
}
export async function deleteCloudBook(id: string) {
  const response = await fetch(`/api/books?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  if (response.status !== 404) await result(response);
}
const pendingUploads = new Map<string, Promise<void>>();
export async function prepareBookChat(novel: Novel, signal: AbortSignal, onProgress: (label: string) => void) {
  const pending = pendingUploads.get(novel.id);
  if (pending) { await pending; signal.throwIfAborted(); return; }
  const task = prepareCloudBook(novel, signal, onProgress);
  pendingUploads.set(novel.id, task);
  try { await task; } finally { if (pendingUploads.get(novel.id) === task) pendingUploads.delete(novel.id); }
}
async function prepareCloudBook(novel: Novel, signal: AbortSignal, onProgress: (label: string) => void) {
  if (novel.cloud) return;
  await ensureBookIndexed(novel, signal, onProgress);
  const pages: ReadingPage[] = [];
  for (let number = 1; number <= novel.pageCount; number++) { signal.throwIfAborted(); const page = await getPage(novel.id, number); if (!page) throw new Error("A book page is missing. Please import this PDF again."); pages.push(page); }
  const indexed = await get<Novel>("books", novel.id);
  if (!indexed) throw new Error("This book was removed.");
  if (!await uploadCloudBook(indexed, pages, signal, (_, label) => onProgress(label))) throw new Error("Book chat needs the cloud shelf to be configured first.");
  await markCloudBook(novel.id);
}
const caching = new Map<string, Promise<void>>();
export async function cacheRemoteBook(id: string) {
  if (caching.has(id)) return caching.get(id);
  const task = (async () => { const book = await get<Novel>("books", id); if (!book?.remotePdf) return; const downloaded = await downloadCloudBook(book); await patchBook(id, { pdf: downloaded.novel.pdf, remotePdf: false, textIndexed: true }, downloaded.pages); })().finally(() => caching.delete(id));
  caching.set(id, task); return task;
}
export async function syncRecognizedPage(bookId: string, page: ReadingPage) {
  await result(await fetch(`/api/books?id=${encodeURIComponent(bookId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ number: page.number, paragraphs: page.paragraphs }) }));
}
