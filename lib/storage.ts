import type { Novel, ReadingPage, Vocabulary, Meaning } from "./types";

const stores = ["state", "pages", "dictionary", "custom", "vocabulary"] as const;
type Store = typeof stores[number];
let pending: Promise<IDBDatabase> | undefined;
function database(): Promise<IDBDatabase> {
  if (!pending) pending = new Promise((resolve, reject) => {
    const request = indexedDB.open("novelnest", 1);
    request.onupgradeneeded = () => stores.forEach(name => {
      if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
    });
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); pending = undefined; };
      resolve(db);
    };
    request.onerror = () => { pending = undefined; reject(request.error); };
    request.onblocked = () => { pending = undefined; reject(new Error("Close other NovelNest tabs and try again.")); };
  });
  return pending;
}
export async function get<T>(store: Store, key: IDBValidKey): Promise<T | undefined> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction(store).objectStore(store).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function put(store: Store, key: IDBValidKey, value: unknown): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
}
export async function remove(store: Store, key: IDBValidKey): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite"); tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export async function allVocabulary(): Promise<Vocabulary[]> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction("vocabulary").objectStore("vocabulary").getAll();
    request.onsuccess = () => resolve(request.result.sort((a: Vocabulary, b: Vocabulary) => b.savedAt.localeCompare(a.savedAt)));
    request.onerror = () => reject(request.error);
  });
}
export async function saveNovel(novel: Novel, pages: ReadingPage[]): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["state", "pages"], "readwrite");
    tx.objectStore("pages").clear();
    for (const page of pages) tx.objectStore("pages").put(page, page.number);
    tx.objectStore("state").put(novel, "novel");
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
// Read and write progress inside one transaction to avoid overwriting a newer book.
export async function savePosition(id: string, page: number, scroll: number): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("state", "readwrite"); const store = tx.objectStore("state");
    const req = store.get("novel");
    req.onsuccess = () => { if (req.result?.id === id) store.put({ ...req.result, currentPage: page, scroll }, "novel"); };
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export async function clearData() {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction([...stores], "readwrite"); stores.forEach(s => tx.objectStore(s).clear());
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export const getNovel = () => get<Novel>("state", "novel");
export const getPage = (page: number) => get<ReadingPage>("pages", page);
export const getCustom = (word: string) => get<Meaning>("custom", word);
export function storageError(error: unknown): string {
  if (error instanceof DOMException && error.name === "QuotaExceededError") return "Your device is low on storage. Free up some space, then try again. Your previous novel is still safe.";
  return error instanceof Error ? error.message : "Couldn’t access local storage. Check your browser’s storage settings and try again.";
}
