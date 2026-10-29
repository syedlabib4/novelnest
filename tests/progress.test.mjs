import { test } from "node:test";
import assert from "node:assert/strict";
import { handleProgress } from "../server/progress.mjs";

function fixture() {
  const time = new Map(), book = { bookId: "book", status: "ready", pageCount: 100 };
  const db = { collection: name => name === "reading_time" ? {
    bulkWrite: async operations => { for (const { updateOne: op } of operations) { const previous = time.get(op.filter._id); time.set(op.filter._id, { day: op.update.$setOnInsert.day, milliseconds: Math.max(previous?.milliseconds ?? 0, op.update.$max.milliseconds) }); } },
    aggregate: () => ({ toArray: async () => { const days = {}; for (const item of time.values()) days[item.day] = (days[item.day] ?? 0) + item.milliseconds; return Object.entries(days).map(([day, milliseconds]) => ({ _id: day, milliseconds })); } }),
  } : {
    updateOne: async (filter, update) => { if (filter.bookId === book.bookId && filter.pageCount.$gte <= book.pageCount && (!book.progress || book.progress.updatedAt < update.$set.progress.updatedAt)) book.progress = update.$set.progress; },
    find: () => ({ toArray: async () => book.progress ? [book] : [] }),
  } };
  const call = (input, headers = {}) => handleProgress(new Request("https://novelnest.test/api/progress", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(input) }), { MONGODB_URI: "test" }, async () => db);
  return { call };
}
test("device counters migrate history once, merge across devices and tolerate offline replay", async () => {
  const { call } = fixture();
  const a = { deviceId: "device-a", days: { "2026-10-29": 37 * 60000 }, positions: [] };
  assert.equal((await call(a)).status, 200);
  assert.equal((await (await call(a)).json()).days["2026-10-29"], 37 * 60000);
  const b = { ...a, deviceId: "device-b", days: { "2026-10-29": 60000 } };
  assert.equal((await (await call(b)).json()).days["2026-10-29"], 38 * 60000);
  await call({ ...a, days: { "2026-10-29": 38 * 60000 } });
  assert.equal((await (await call(a)).json()).days["2026-10-29"], 39 * 60000);
});
test("newer positions win and older offline progress cannot rewind a book", async () => {
  const { call } = fixture(), input = { deviceId: "a", days: {}, positions: [{ id: "book", page: 20, scroll: 50, updatedAt: 200 }] };
  await call(input);
  const result = await (await call({ ...input, positions: [{ id: "book", page: 10, scroll: 0, updatedAt: 100 }] })).json();
  assert.equal(result.positions[0].page, 20);
  assert.equal((await call({ ...input, positions: [{ ...input.positions[0], page: 101 }] })).status, 200);
  assert.equal((await (await call({ ...input, positions: [] })).json()).positions[0].page, 20);
});
test("progress rejects invalid inputs and cross-origin writes", async () => {
  const { call } = fixture();
  assert.equal((await call({ deviceId: "a", days: { "$bad": 10 }, positions: [] })).status, 400);
  assert.equal((await call({ days: {}, positions: [] })).status, 400);
  assert.equal((await call({ deviceId: "a", days: {}, positions: [] }, { Origin: "https://other.test" })).status, 403);
});
