import { test } from "node:test";
import assert from "node:assert/strict";
import { handleBooks } from "../server/books.mjs";

const MB = 1024 * 1024;
// In-memory Mongo contract: each findOneAndUpdate applies its predicate and
// mutation synchronously, just as the server's single-document update does.
function fixture(initial = []) {
  const collections = new Map([["book_slots", structuredClone(initial)]]);
  const matches = (doc, filter) => Object.entries(filter).every(([key, expected]) => {
    const value = key === "allocations.bookId" ? doc.allocations?.map(item => item.bookId) : doc[key];
    if (!expected || typeof expected !== "object") return value === expected;
    if ("$elemMatch" in expected) return value?.some(item => matches(item, expected.$elemMatch));
    if ("$ne" in expected) return Array.isArray(value) ? !value.includes(expected.$ne) : value !== expected.$ne;
    if ("$lte" in expected) return value <= expected.$lte;
    if ("$lt" in expected) return value < expected.$lt;
    if ("$in" in expected) return expected.$in.includes(value);
    throw new Error("Unsupported test filter");
  });
  const db = { collection(name) {
    if (!collections.has(name)) collections.set(name, []);
    const docs = collections.get(name);
    const update = (filter, mutation, options = {}) => {
      let doc = docs.find(item => matches(item, filter));
      if (!doc && options.upsert) { doc = { ...filter, ...structuredClone(mutation.$setOnInsert ?? {}) }; docs.push(doc); }
      if (!doc) return null;
      Object.assign(doc, structuredClone(mutation.$set ?? {}));
      for (const key of Object.keys(mutation.$unset ?? {})) delete doc[key];
      for (const [key, value] of Object.entries(mutation.$inc ?? {})) doc[key] += value;
      for (const [key, value] of Object.entries(mutation.$push ?? {})) doc[key].push(structuredClone(value));
      for (const [key, value] of Object.entries(mutation.$pull ?? {})) doc[key] = doc[key].filter(item => !matches(item, value));
      return structuredClone(doc);
    };
    return {
      findOne: async filter => structuredClone(docs.find(item => matches(item, filter)) ?? null),
      find: filter => ({ sort() { return this; }, toArray: async () => structuredClone(docs.filter(item => matches(item, filter))) }),
      updateOne: async (...args) => update(...args), findOneAndUpdate: async (...args) => update(...args),
      insertOne: async doc => { docs.push(structuredClone(doc)); }, deleteMany: async () => {},
    };
  } };
  const call = (method, id, size) => handleBooks(new Request(`https://novelnest.test/api/books${method === "DELETE" ? `?id=${id}` : ""}`, { method, ...(method === "POST" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, size, title: id, filename: `${id}.pdf`, pageCount: 1 }) } : {}) }), { MONGODB_URI: "test-only" }, async () => db);
  return { call, collections };
}

test("more than two books are accepted, with 100 MB reserved across concurrent uploads", async () => {
  const { call } = fixture();
  const responses = await Promise.all(Array.from({ length: 5 }, (_, i) => call("POST", `book-${i}`, 25 * MB)));
  assert.equal(responses.filter(response => response.status === 201).length, 4);
  const full = responses.find(response => response.status === 409);
  assert.match((await full.json()).error, /Delete some books to free up space/);
  const shelf = await (await call("GET")).json();
  assert.equal(shelf.usedBytes, 100 * MB); assert.equal(shelf.storageLimitBytes, 100 * MB);
  assert.equal(shelf.limit, undefined);
});

test("existing books count toward capacity; deletion frees bytes exactly once", async () => {
  const { call } = fixture([{ _id: 1, bookId: "old", status: "ready", size: 50 * MB, title: "Old", pageCount: 1 }]);
  assert.equal((await call("POST", "new", 50 * MB)).status, 201);
  assert.equal((await call("POST", "over", 1)).status, 409);
  assert.equal((await call("DELETE", "old")).status, 200);
  assert.equal((await call("DELETE", "old")).status, 200);
  assert.equal((await call("POST", "replacement", 50 * MB)).status, 201);
  assert.equal((await (await call("GET")).json()).usedBytes, 100 * MB);
  assert.equal((await call("POST", "oversize", 50 * MB + 1)).status, 400);
});

test("restarting a small unfinished upload reuses its token and storage reservation", async () => {
  const { call, collections } = fixture();
  const first = await (await call("POST", "interrupted", 2 * MB)).json();
  const retry = await call("POST", "interrupted", 2 * MB);
  assert.equal(retry.status, 201);
  const resumed = await retry.json();
  assert.equal(resumed.resumed, true); assert.equal(resumed.token, first.token);
  assert.equal(collections.get("book_slots").filter(book => book.status === "uploading").length, 1);
  assert.equal((await (await call("GET")).json()).usedBytes, 2 * MB);
});

test("expired uploads and orphaned reservations release space without deleting ready books", async () => {
  const { call, collections } = fixture([{ _id: 1, bookId: "stale", status: "uploading", size: 50 * MB, expiresAt: Date.now() - 1 }]);
  await call("GET");
  collections.get("book_storage")[0].allocations.push({ bookId: "orphan", size: 50 * MB, expiresAt: Date.now() - 1 });
  collections.get("book_storage")[0].usedBytes += 50 * MB;
  assert.equal((await call("POST", "fresh", 50 * MB)).status, 201);
  assert.equal((await (await call("GET")).json()).usedBytes, 50 * MB);
});

test("deleted uploads cannot be recreated by a stale background retry", async () => {
  const { call } = fixture();
  assert.equal((await call("POST", "removed-upload", 2 * MB)).status, 201);
  assert.equal((await call("DELETE", "removed-upload")).status, 200);
  assert.equal((await call("POST", "removed-upload", 2 * MB)).status, 410);
  const shelf = await (await call("GET")).json();
  assert.equal(shelf.usedBytes, 0); assert.deepEqual(shelf.books, []); assert.ok(shelf.deletedIds.includes("removed-upload"));
});
