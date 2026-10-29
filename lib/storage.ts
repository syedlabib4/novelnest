import type { Novel, ReadingPage, Vocabulary, Meaning, BookSummary, Annotation } from "./types";

const stores = ["state", "pages", "dictionary", "custom", "vocabulary", "books", "bookPages", "annotations"] as const;
type Store = typeof stores[number];
let pending: Promise<IDBDatabase> | undefined;
function database(): Promise<IDBDatabase> {
  if (!pending) pending = new Promise((resolve, reject) => {
    const request = indexedDB.open("novelnest", 2);
    request.onupgradeneeded = () => {
      const db = request.result, tx = request.transaction!;
      stores.forEach(name => { if (!db.objectStoreNames.contains(name)) db.createObjectStore(name); });
      tx.objectStore("annotations").createIndex("bookId", "bookId");
      // Upgrade the single-book library atomically, preserving its PDF and place.
      const legacy = tx.objectStore("state").get("novel");
      legacy.onsuccess = () => {
        const book = legacy.result as Novel | undefined;
        if (!book) return;
        tx.objectStore("books").put(book, book.id);
        tx.objectStore("state").put(book.id, "active-book");
        const pages = tx.objectStore("pages").openCursor();
        pages.onsuccess = () => {
          const cursor = pages.result;
          if (cursor) { tx.objectStore("bookPages").put(cursor.value, [book.id, cursor.value.number]); cursor.continue(); }
          else { tx.objectStore("pages").clear(); tx.objectStore("state").delete("novel"); }
        };
      };
    };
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
// A single transaction serializes updates from separate tabs as well as this one.
export async function updateState<T>(key: string, update: (previous: T | undefined) => T): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("state", "readwrite"), store = tx.objectStore("state");
    const request = store.get(key);
    request.onsuccess = () => {
      try { store.put(update(request.result), key); } catch { tx.abort(); }
    };
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error("Couldn’t save reading time."));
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
    const tx = db.transaction(["state", "books", "bookPages"], "readwrite");
    for (const page of pages) tx.objectStore("bookPages").put(page, [novel.id, page.number]);
    tx.objectStore("books").put(novel, novel.id);
    tx.objectStore("state").put(novel.id, "active-book");
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
// Progress belongs to this book; changing books never overwrites another place.
export async function savePosition(id: string, page: number, scroll: number, updatedAt = Date.now(), onlyIfNewer = false): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("books", "readwrite"); const store = tx.objectStore("books");
    const req = store.get(id);
    req.onsuccess = () => { if (req.result && (!onlyIfNewer || updatedAt > (req.result.progressUpdatedAt ?? 0))) store.put({ ...req.result, currentPage: page, scroll, progressUpdatedAt: updatedAt }, id); };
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
export async function getNovel(): Promise<Novel | undefined> {
  const id = await get<string>("state", "active-book");
  return id ? get<Novel>("books", id) : undefined;
}
export const getPage = (bookId: string, page: number) => get<ReadingPage>("bookPages", [bookId, page]);
export async function getBookTextPages(bookId: string): Promise<ReadingPage[]> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction("bookPages").objectStore("bookPages").getAll(IDBKeyRange.bound([bookId, 1], [bookId, Number.MAX_SAFE_INTEGER]));
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
}
export async function saveOcrPage(bookId: string, page: ReadingPage): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["books", "bookPages"], "readwrite");
    const book = tx.objectStore("books").get(bookId);
    book.onsuccess = () => { if (book.result) tx.objectStore("bookPages").put(page, [bookId, page.number]); };
    tx.oncomplete = () => book.result ? resolve() : reject(new Error("This book is no longer on your shelf."));
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export async function allBooks(): Promise<BookSummary[]> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction("books").objectStore("books").getAll();
    request.onsuccess = () => resolve((request.result as Novel[]).map(({ pdf, ...book }) => book).sort((a, b) => b.addedAt.localeCompare(a.addedAt)));
    request.onerror = () => reject(request.error);
  });
}
export async function activateBook(id: string): Promise<Novel> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["books", "state"], "readwrite");
    const request = tx.objectStore("books").get(id);
    request.onsuccess = () => { if (request.result) tx.objectStore("state").put(id, "active-book"); };
    tx.oncomplete = () => request.result ? resolve(request.result) : reject(new Error("This book is no longer on your shelf."));
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export async function deleteBook(id: string): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["books", "bookPages", "annotations", "state"], "readwrite");
    tx.objectStore("books").delete(id);
    tx.objectStore("state").delete(`book-chat:${id}`);
    tx.objectStore("state").delete(`book-cover:${id}`);
    tx.objectStore("bookPages").delete(IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]));
    const annotations = tx.objectStore("annotations").index("bookId").openCursor(IDBKeyRange.only(id));
    annotations.onsuccess = () => { const cursor = annotations.result; if (cursor) { cursor.delete(); cursor.continue(); } };
    const active = tx.objectStore("state").get("active-book");
    active.onsuccess = () => {
      if (active.result !== id) return;
      const next = tx.objectStore("books").openCursor();
      next.onsuccess = () => next.result ? tx.objectStore("state").put(next.result.key, "active-book") : tx.objectStore("state").delete("active-book");
    };
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export async function bookAnnotations(bookId: string): Promise<Annotation[]> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction("annotations").objectStore("annotations").index("bookId").getAll(bookId);
    request.onsuccess = () => resolve(request.result.sort((a: Annotation, b: Annotation) => a.page - b.page || a.createdAt.localeCompare(b.createdAt)));
    request.onerror = () => reject(request.error);
  });
}
export async function saveAnnotation(annotation: Annotation): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["books", "annotations"], "readwrite");
    const book = tx.objectStore("books").get(annotation.bookId);
    book.onsuccess = () => { if (book.result) tx.objectStore("annotations").put(annotation, annotation.id); };
    tx.oncomplete = () => book.result ? resolve() : reject(new Error("This book is no longer on your shelf."));
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export const getCustom = (word: string) => get<Meaning>("custom", word);
export async function markCloudBook(id: string): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("books", "readwrite"), store = tx.objectStore("books"), request = store.get(id);
    request.onsuccess = () => { if (request.result) store.put({ ...request.result, cloud: true, pendingCloudUpload: false }, id); };
    tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
export function storageError(error: unknown): string {
  if (error instanceof DOMException && error.name === "QuotaExceededError") return "Your device is low on storage. Free up some space, then try again. Your previous novel is still safe.";
  return error instanceof Error ? error.message : "Couldn’t access local storage. Check your browser’s storage settings and try again.";
}
