import { get, getBookTextPages, putBookState } from "./storage";
import { ensureBookIndexed } from "./book-indexing";
import { buildSearchIndex, querySearchIndex } from "./local-search-core.mjs";
import { recordMetric } from "./performance";
import type { Novel } from "./types";
export interface SearchHit { page: number; before: string; match: string; after: string }
interface Client { query: (text: string) => Promise<SearchHit[]>; dispose: () => void }
const clients = new Map<string, Promise<Client>>();
async function createClient(book: Novel): Promise<Client> {
  const started = performance.now(), revision = book.searchRevision ?? 0;
  const saved = await get<ReturnType<typeof buildSearchIndex>>("state", `search-index:${book.id}`);
  const valid = saved?.version === 1 && saved.revision === revision ? saved : undefined;
  const pages = valid ? undefined : await getBookTextPages(book.id);
  if (typeof Worker === "undefined") {
    const index = valid ?? buildSearchIndex(pages!, revision); if (!valid) await putBookState(book.id, `search-index:${book.id}`, index);
    return { query: async text => querySearchIndex(index, text), dispose() {} };
  }
  const worker = new Worker(new URL("./book-search.worker.ts", import.meta.url), { type: "module" });
  const requests = new Map<number, { resolve: (value: SearchHit[]) => void; reject: (error: Error) => void }>(); let sequence = 0;
  await new Promise<void>((resolve, reject) => {
    worker.onerror = () => { worker.terminate(); reject(new Error("Search worker could not start.")); };
    worker.onmessage = event => {
      if (event.data.kind === "ready") { void (event.data.index ? putBookState(book.id, `search-index:${book.id}`, event.data.index) : Promise.resolve()).catch(() => {}).then(resolve); }
      else if (event.data.error) reject(new Error("Search could not be prepared."));
    };
    worker.postMessage({ kind: "init", index: valid, pages, revision });
  });
  recordMetric("search-index", performance.now() - started);
  worker.onerror = () => { for (const request of requests.values()) request.reject(new Error("Search worker stopped.")); requests.clear(); };
  worker.onmessage = event => { const request = requests.get(event.data.id); requests.delete(event.data.id); if (event.data.error) request?.reject(new Error("Search failed.")); else request?.resolve(event.data.results); };
  return {
    query: text => new Promise((resolve, reject) => { const id = ++sequence; requests.set(id, { resolve, reject }); worker.postMessage({ kind: "query", id, query: text }); }),
    dispose: () => { worker.terminate(); for (const request of requests.values()) request.reject(new Error("Search closed.")); requests.clear(); },
  };
}
export async function searchBook(id: string, query: string, status: (text: string) => void): Promise<SearchHit[]> {
  let book = await get<Novel>("books", id); if (!book) return [];
  await ensureBookIndexed(book, undefined, status); book = await get<Novel>("books", id); if (!book) return [];
  const key = `${id}:${book.searchRevision ?? 0}`;
  if (!clients.has(key)) {
    if (clients.size >= 2) { const first = clients.keys().next().value!; void clients.get(first)?.then(client => client.dispose()); clients.delete(first); }
    const promise = createClient(book).catch(error => { clients.delete(key); throw error; }); clients.set(key, promise);
  }
  return (await clients.get(key)!).query(query);
}
