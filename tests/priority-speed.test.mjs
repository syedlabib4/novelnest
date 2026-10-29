import test from "node:test";
import assert from "node:assert/strict";
import { pdfResponse } from "../server/pdf-range.mjs";
import { retrievePages, searchTerms } from "../server/search-index.mjs";
import { recordProviderSuccess, preferGemini, backupProviders } from "../hosting-worker/index.js";
import { handleBooks } from "../server/books.mjs";
import { handleChat } from "../server/chat.mjs";

test("PDF ranges span stored chunks exactly and reject invalid ranges", async () => {
  const size = 1024 * 1024 + 16, bytes = Uint8Array.from({ length: size }, (_, i) => i % 251);
  const db = { collection: () => ({ findOne: async ({ number }) => ({ data: { buffer: bytes.slice(number * 1024 * 1024, (number + 1) * 1024 * 1024) } }) }) };
  const book = { bookId: "range-book", size };
  const response = await pdfResponse(new Request("https://reader.test/api/books", { headers: { Range: "bytes=1048570-1048585" } }), db, book);
  assert.equal(response.status, 206); assert.equal(response.headers.get("content-range"), `bytes 1048570-1048585/${size}`);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes.slice(1048570, 1048586));
  assert.equal((await pdfResponse(new Request("https://reader.test/api/books", { headers: { Range: `bytes=${size}-` } }), db, book)).status, 416);
  const head = await pdfResponse(new Request("https://reader.test/api/books", { method: "HEAD" }), db, book);
  assert.equal(head.body, null); assert.equal(head.headers.get("content-length"), String(size));
});

test("indexed retrieval bounds results and applies spoiler limits to both queries", async () => {
  const queries = [];
  const db = { collection: () => ({ find: query => { queries.push(query); return { sort() { return this; }, limit(number) { assert.ok(number <= 48); return this; }, toArray: async () => [{ number: 4, paragraphs: ["Mira grows beans."] }] }; }, countDocuments: async query => { assert.equal(query.number.$lte, 12); return 12; } }) };
  const result = await retrievePages(db, { bookId: "indexed", pageCount: 80, searchIndexVersion: 1 }, 12, "Explain Mira's beans", 4);
  assert.equal(result.partial, true); assert.equal(result.readablePages, 12);
  assert.ok(queries[0].number.$in.every(number => number <= 12)); assert.equal(queries[1].number.$lte, 12);
  assert.ok(searchTerms("the Mira Mira beans").includes("mira"));
});

test("recent successful provider timing influences routing without enabling providers", () => {
  const env = { GEMINI_API_KEY: "health-fixture-primary", GROQ_API_KEY: "health-fixture-backup" };
  recordProviderSuccess("Groq", env, 400); recordProviderSuccess("Gemini", env, 3000);
  assert.equal(preferGemini(env), false);
  const backups = backupProviders(env, { chat: true }); assert.equal(backups[0].provider, "Groq");
  assert.equal(backups.find(provider => provider.provider === "Cloudflare").enabled, false);
});

test("resume status exposes only completed part numbers and requires the upload token", async () => {
  const db = { collection: name => name === "book_slots" ? { findOne: async () => ({ status: "uploading", bookId: "retry", token: "test-upload-token" }) } : name === "book_deletions" ? { findOne: async () => null } : { find: () => ({ project() { return this; }, toArray: async () => [{ number: 0 }, { number: 2 }] }) } };
  const make = token => new Request("https://reader.test/api/books?id=retry&upload=1", { headers: { "x-upload-token": token } });
  const response = await handleBooks(make("test-upload-token"), { MONGODB_URI: "fixture" }, async () => db);
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { parts: [0, 2] });
  assert.equal((await handleBooks(make("wrong"), { MONGODB_URI: "fixture" }, async () => db)).status, 403);
});

test("This page supplies only that page and excludes history from a broader scope", async () => {
  let prompt;
  const db = { collection: name => ({ findOne: async query => name === "book_slots" ? { bookId: "page-scope", title: "Test story", pageCount: 3 } : query.number === 2 ? { number: 2, paragraphs: ["The current page teaches averages."] } : null }) };
  const request = new Request("https://reader.test/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookId: "page-scope", scope: "page", currentPage: 2, messages: [{ role: "assistant", content: "Future secret ending", scope: "book", boundary: 3 }, { role: "user", content: "Explain this page." }] }) });
  const response = await handleChat(request, { MONGODB_URI: "fixture", GEMINI_API_KEY: "scope-fixture", AI_COOLDOWNS_DISABLED: "true" }, { database: async () => db, generateText: async options => { prompt = options; return { text: "Averages explained. [p. 2]" }; } });
  assert.equal(response.status, 200); assert.equal((await response.json()).scope, "page");
  assert.match(prompt.instructions, /ONLY about PDF page 2/); assert.match(prompt.messages[0].content, /current page teaches/); assert.doesNotMatch(JSON.stringify(prompt.messages), /Future secret/);
});
