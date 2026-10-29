import { randomUUID } from "node:crypto";
import { database } from "./database.mjs";
import { storageQuota, reserveStorage, releaseStorage, STORAGE_BYTES, MAX_BOOK_BYTES } from "./book-storage.mjs";
import { HttpError, json, checkOrigin, bodyBytes, bodyJson } from "./http.mjs";
import { pdfResponse } from "./pdf-range.mjs";
import { searchTerms } from "./search-index.mjs";

export const PART_BYTES = 1024 * 1024;
const validId = value => typeof value === "string" && /^[a-zA-Z0-9-]{1,80}$/.test(value);
const metadata = book => ({ id: book.bookId, cloud: true, title: book.title, filename: book.filename, size: book.size, pageCount: book.pageCount, currentPage: book.progress?.page ?? 1, scroll: book.progress?.scroll ?? 0, progressUpdatedAt: book.progress?.updatedAt, addedAt: book.addedAt, outline: book.outline ?? [] });

async function purge(db, book) {
  await Promise.all([db.collection("book_parts").deleteMany({ bookId: book.bookId }), db.collection("book_pages").deleteMany({ bookId: book.bookId })]);
  await releaseStorage(db, book);
  await db.collection("book_slots").updateOne({ _id: book._id, bookId: book.bookId, status: "deleting" }, { $set: { status: "empty" }, $unset: { bookId: "", token: "" } });
}
function validatePage(page, count) {
  if (!page || !Number.isInteger(page.number) || page.number < 1 || page.number > count || !Array.isArray(page.paragraphs) || page.paragraphs.some(p => typeof p !== "string") || page.paragraphs.join("\n").length > 500000) throw new HttpError(400, "The book contains an invalid text page.");
  // Word boxes are local reading aids; only plain text is needed by book chat.
  return { number: page.number, paragraphs: page.paragraphs, terms: searchTerms(page.paragraphs.join(" ")) };
}

export async function handleBooks(request, env = process.env, getDatabase = database) {
  try {
    checkOrigin(request);
    if (!env.MONGODB_URI) return json({ configured: false, error: "Cloud books are not configured yet." }, 503);
    const url = new URL(request.url), id = url.searchParams.get("id");
    if (id && !validId(id)) throw new HttpError(400, "Invalid book.");
    const db = await getDatabase(env), slots = db.collection("book_slots");
    const quota = !id ? await storageQuota(db) : null;
    if (request.method === "GET" && !id) {
      const books = await slots.find({ status: "ready" }).sort({ addedAt: -1 }).toArray();
      const deleted = await db.collection("book_deletions").find({}).toArray(), deletedIds = deleted.map(book => book._id);
      const usage = await quota.findOne({ _id: "pdf-storage" });
      return json({ configured: true, storageLimitBytes: STORAGE_BYTES, usedBytes: usage.usedBytes, maxBookBytes: MAX_BOOK_BYTES, books: books.filter(book => !deletedIds.includes(book.bookId)).map(metadata), deletedIds });
    }
    if (request.method === "POST" && !id) {
      const input = await bodyJson(request, 100000);
      if (!validId(input.id) || typeof input.title !== "string" || !input.title.trim() || input.title.length > 500 || typeof input.filename !== "string" || input.filename.length > 500 || !Number.isInteger(input.size) || input.size < 1 || input.size > 50 * 1024 * 1024 || !Number.isInteger(input.pageCount) || input.pageCount < 1 || input.pageCount > 10000) throw new HttpError(400, "Choose a valid PDF up to 50 MB and 10,000 pages.");
      if (await db.collection("book_deletions").findOne({ _id: input.id })) throw new HttpError(410, "This book was removed from the library.");
      const existing = await slots.findOne({ bookId: input.id, status: { $in: ["ready", "uploading"] } });
      if (existing?.status === "ready") return json({ alreadyUploaded: true, book: metadata(existing) });
      // A reload can interrupt a background transfer. Reuse its reservation and
      // token; PDF parts and text pages are idempotent upserts on retry.
      if (existing?.status === "uploading" && existing.expiresAt > Date.now()) {
        if (existing.size !== input.size || existing.pageCount !== input.pageCount) throw new HttpError(409, "This upload has different file details. Please retry with the original PDF.");
        await slots.updateOne({ _id: existing._id, status: "uploading", token: existing.token }, { $set: { expiresAt: Date.now() + 30 * 60 * 1000 } });
        return json({ token: existing.token, partBytes: PART_BYTES, book: metadata(existing), resumed: true }, 201);
      }
      for (const unfinished of await slots.find({ status: "deleting" }).toArray()) await purge(db, unfinished);
      const stale = await slots.find({ status: "uploading", expiresAt: { $lt: Date.now() } }).toArray();
      for (const old of stale) {
        const claimed = await slots.findOneAndUpdate({ _id: old._id, bookId: old.bookId, status: "uploading", expiresAt: { $lt: Date.now() } }, { $set: { status: "deleting" } }, { returnDocument: "after" });
        if (claimed) await purge(db, claimed);
      }
      const token = randomUUID();
      const expiresAt = Date.now() + 30 * 60 * 1000;
      const reserved = await reserveStorage(db, input.id, input.size, expiresAt);
      if (!reserved) {
        const underway = await slots.findOne({ bookId: input.id, status: { $in: ["ready", "uploading"] } });
        if (underway?.status === "ready") return json({ alreadyUploaded: true, book: metadata(underway) });
        if (underway?.status === "uploading") return json({ token: underway.token, partBytes: PART_BYTES, book: metadata(underway), resumed: true }, 201);
        const usage = await quota.findOne({ _id: "pdf-storage" });
        if (usage.allocations.some(item => item.bookId === input.id)) throw new HttpError(409, "This upload is already starting. Please retry shortly; your local book is safe.");
        throw new HttpError(409, "Not enough cloud storage. Your library has a 100 MB PDF limit, including uploads in progress. Delete some books to free up space, then try again.");
      }
      const book = { _id: randomUUID(), status: "uploading", bookId: input.id, title: input.title.trim(), filename: input.filename, size: input.size, pageCount: input.pageCount, outline: Array.isArray(input.outline) ? input.outline.filter(item => typeof item?.title === "string" && item.title.length <= 500 && Number.isInteger(item.page) && item.page >= 1 && item.page <= input.pageCount).slice(0, 250) : [], addedAt: new Date().toISOString(), token, expiresAt };
      await slots.insertOne(book);
      if (await db.collection("book_deletions").findOne({ _id: input.id })) {
        const claimed = await slots.findOneAndUpdate({ _id: book._id, status: "uploading" }, { $set: { status: "deleting" } }, { returnDocument: "after" });
        if (claimed) await purge(db, claimed);
        throw new HttpError(410, "This book was removed from the library.");
      }
      return json({ token, partBytes: PART_BYTES, book: metadata(book) }, 201);
    }
    if (!id) throw new HttpError(400, "Choose a book first.");
    if (request.method === "DELETE") await db.collection("book_deletions").updateOne({ _id: id }, { $set: { deletedAt: Date.now() } }, { upsert: true });
    const book = await slots.findOne({ bookId: id, status: { $in: ["ready", "uploading"] } });
    if (!book) { if (request.method === "DELETE") return json({ deleted: true }); throw new HttpError(404, "This book is no longer on your cloud shelf."); }
    if (request.method !== "DELETE" && await db.collection("book_deletions").findOne({ _id: id })) throw new HttpError(410, "This book was removed from the library.");
    if (["GET", "HEAD"].includes(request.method) && book.status === "ready" && url.searchParams.has("pdf")) return pdfResponse(request, db, book);
    if (request.method === "GET" && book.status === "uploading" && url.searchParams.has("upload")) {
      if (request.headers.get("x-upload-token") !== book.token) throw new HttpError(403, "This upload has expired.");
      const parts = await db.collection("book_parts").find({ bookId: id }).project({ number: 1, _id: 0 }).toArray();
      return json({ parts: parts.map(part => part.number) });
    }
    if (["PUT", "POST"].includes(request.method) && book.status === "uploading" && request.headers.get("x-upload-token") !== book.token) throw new HttpError(403, "This upload has expired. Please retry.");
    if (request.method === "PUT") {
      if (book.status !== "uploading") throw new HttpError(409, "This book is already uploaded.");
      if (url.searchParams.has("part")) {
        const number = Number(url.searchParams.get("part")), count = Math.ceil(book.size / PART_BYTES);
        if (!Number.isInteger(number) || number < 0 || number >= count) throw new HttpError(400, "Invalid PDF part.");
        const bytes = await bodyBytes(request, PART_BYTES), expected = number === count - 1 ? book.size - number * PART_BYTES : PART_BYTES;
        if (bytes.length !== expected || (number === 0 && !bytes.subarray(0, 1024).toString().includes("%PDF-"))) throw new HttpError(400, "This PDF part is incomplete or invalid.");
        await db.collection("book_parts").updateOne({ bookId: id, number }, { $set: { data: bytes, size: bytes.length } }, { upsert: true });
      } else {
        const input = await bodyJson(request);
        if (!Array.isArray(input.pages) || !input.pages.length || input.pages.length > 50) throw new HttpError(400, "Send up to 50 text pages at a time.");
        const pages = input.pages.map(page => validatePage(page, book.pageCount));
        await db.collection("book_pages").bulkWrite(pages.map(page => ({ updateOne: { filter: { bookId: id, number: page.number }, update: { $set: { paragraphs: page.paragraphs, terms: page.terms, characters: page.paragraphs.join("\n").length } }, upsert: true } })));
      }
      if (await db.collection("book_deletions").findOne({ _id: id })) {
        await Promise.all([db.collection("book_parts").deleteMany({ bookId: id }), db.collection("book_pages").deleteMany({ bookId: id })]);
        throw new HttpError(410, "This book was removed from the library.");
      }
      await slots.updateOne({ _id: book._id, token: book.token, status: "uploading" }, { $set: { expiresAt: Date.now() + 30 * 60 * 1000 } });
      return json({ saved: true });
    }
    if (request.method === "POST") {
      if (book.status === "ready") return json({ book: metadata(book) });
      const [parts, pages, totals] = await Promise.all([db.collection("book_parts").countDocuments({ bookId: id }), db.collection("book_pages").countDocuments({ bookId: id }), db.collection("book_pages").aggregate([{ $match: { bookId: id } }, { $group: { _id: null, characters: { $sum: "$characters" } } }]).toArray()]);
      if (parts !== Math.ceil(book.size / PART_BYTES) || pages !== book.pageCount) throw new HttpError(409, "The book upload is incomplete. Please retry.");
      if ((totals[0]?.characters || 0) > 8_000_000) throw new HttpError(413, "This book contains too much text.");
      const ready = await slots.findOneAndUpdate({ _id: book._id, bookId: id, status: "uploading", token: book.token }, { $set: { status: "ready", searchIndexVersion: 1 }, $unset: { token: "", expiresAt: "" } }, { returnDocument: "after" });
      if (!ready) throw new HttpError(409, "The book changed during upload. Please retry.");
      return json({ book: metadata(ready) });
    }
    if (request.method === "DELETE") {
      const claimed = await slots.findOneAndUpdate({ _id: book._id, bookId: id, status: { $in: ["ready", "uploading"] } }, { $set: { status: "deleting" } }, { returnDocument: "after" });
      if (claimed) await purge(db, claimed);
      return json({ deleted: true });
    }
    if (request.method === "PATCH" && book.status === "ready") {
      const page = validatePage(await bodyJson(request), book.pageCount);
        await db.collection("book_pages").updateOne({ bookId: id, number: page.number }, { $set: { paragraphs: page.paragraphs, terms: page.terms, characters: page.paragraphs.join("\n").length } });
      return json({ saved: true });
    }
    if (request.method === "GET" && book.status === "ready") {
      if (url.searchParams.has("part")) {
        const number = Number(url.searchParams.get("part"));
        if (!Number.isInteger(number) || number < 0) throw new HttpError(400, "Invalid PDF part.");
        const part = await db.collection("book_parts").findOne({ bookId: id, number });
        if (!part) throw new HttpError(404, "This PDF part could not be found.");
        return new Response(new Uint8Array(part.data.buffer), { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
      }
      const start = Number(url.searchParams.get("start") || 1);
      if (!Number.isInteger(start) || start < 1 || start > book.pageCount) throw new HttpError(400, "Invalid page.");
      const found = await db.collection("book_pages").find({ bookId: id, number: { $gte: start } }).sort({ number: 1 }).limit(50).toArray();
      const pages = []; let size = 0;
      for (const page of found) { const value = { number: page.number, paragraphs: page.paragraphs }; size += JSON.stringify(value).length; if (size > 1_000_000 && pages.length) break; pages.push(value); }
      return json({ book: metadata(book), pages, next: pages.length && pages.at(-1).number < book.pageCount ? pages.at(-1).number + 1 : null });
    }
    throw new HttpError(405, "This book action is not supported.");
  } catch (error) { return json({ error: error instanceof HttpError ? error.message : "Cloud storage is unavailable. Please check the Atlas connection and network access, then retry." }, error instanceof HttpError ? error.status : 503); }
}
