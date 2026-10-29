import test from "node:test";
import assert from "node:assert/strict";
import { fastBookContext } from "../server/book-context.mjs";
import { handleChat } from "../server/chat.mjs";
import { backupProviders, providerAvailable, readProviderStream } from "../hosting-worker/index.js";

const pages = Array.from({ length: 90 }, (_, i) => ({ number: i + 1, paragraphs: [i === 40 ? "Mira teaches SQL aggregates. AVG gives the average value." : i === 89 ? "At the end Mira returns home." : "A quiet village and a garden. ".repeat(80)] }));
const database = async () => ({ collection: name => name === "book_slots" ? { findOne: async () => ({ title: "Mira", pageCount: 90 }) } : { find: filter => ({ sort: () => ({ toArray: async () => pages.filter(page => page.number <= filter.number.$lte) }) }) } });
const request = (body, stream = true) => new Request("https://speed.test/api/chat", { method: "POST", headers: { "Content-Type": "application/json", ...(stream ? { Accept: "application/x-ndjson" } : {}), "x-vercel-forwarded-for": crypto.randomUUID() }, body: JSON.stringify(body) });
const body = { bookId: "speed-book", currentPage: 41, throughPage: 41, messages: [{ role: "user", content: "Explain SQL aggregates." }] };

test("focused context is small, includes relevant/current pages, and broad summaries retain the ending", () => {
  const focused = fastBookContext(pages, "Explain SQL aggregates.", 41);
  assert.ok(focused.text.length <= 18000); assert.match(focused.text, /AVG gives/); assert.equal(focused.coverage, "selected passages");
  const broad = fastBookContext(pages, "Give a summary of the entire book.", 1);
  assert.match(broad.text, /Mira returns home/); assert.ok(broad.text.length <= 60000);
});

test("chat emits text before generation completes and respects the spoiler boundary", async () => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  const response = await handleChat(request(body), { MONGODB_URI: "test", GEMINI_API_KEY: "speed-stream-private" }, { database, streamText: options => ({ fullStream: (async function* () {
    assert.doesNotMatch(options.messages[0].content, /returns home/);
    assert.ok(options.messages.length <= 8);
    yield { type: "text-delta", text: "AVG calculates " }; await gate; yield { type: "text-delta", text: "the average. [p. 41]" };
  })() }) });
  const reader = response.body.getReader();
  let first = "";
  while (!first.includes("AVG calculates")) first += new TextDecoder().decode((await reader.read()).value);
  assert.match(first, /AVG calculates/);
  release(); let rest = ""; while (true) { const chunk = await reader.read(); if (chunk.done) break; rest += new TextDecoder().decode(chunk.value); }
  assert.match(rest, /"type":"done"/); assert.match(rest, /firstTextMs/);
});

test("partial stream failures never switch providers or present a completed answer", async () => {
  let backups = 0;
  const response = await handleChat(request(body), { MONGODB_URI: "test", GEMINI_API_KEY: "partial-test", GROQ_API_KEY: "partial-backup" }, { database,
    streamText: () => ({ fullStream: (async function* () { yield { type: "text-delta", text: "Partial reply" }; yield { type: "error", error: new Error("private error") }; })() }),
    requestGroq: async () => { backups++; return "Should not run"; },
  });
  const text = await response.text(); assert.match(text, /"type":"error"/); assert.doesNotMatch(text, /"type":"done"|private error/); assert.equal(backups, 0);
});

test("SSE parsing handles split CRLF and excludes private reasoning", async () => {
  const encoder = new TextEncoder(), chunks = ['data: {"choices":[{"delta":{"reasoning":"private"}}]}\r', '\n\r\ndata: {"choices":[{"delta":{"content":"Hello"}}]}\r\n\r\ndata: [DONE]\r\n\r\n'];
  const response = new Response(new ReadableStream({ start(controller) { chunks.forEach(chunk => controller.enqueue(encoder.encode(chunk))); controller.close(); } }));
  const output = []; assert.equal(await readProviderStream(response, text => output.push(text), new AbortController().signal), "Hello"); assert.deepEqual(output, ["Hello"]);
});

test("SSE without a completion marker is rejected instead of cached as complete", async () => {
  const response = new Response('data: {"choices":[{"delta":{"content":"Incomplete"}}]}\n\n');
  await assert.rejects(readProviderStream(response, () => {}, new AbortController().signal));
});

test("429 cooldown honors Retry-After and expires without logging credentials", async () => {
  const env = { GROQ_API_KEY: "cooldown-private-key" }, previous = global.fetch, clock = Date.now, log = console.info; let now = clock(), calls = 0; const logs = [];
  try {
    Date.now = () => now; console.info = value => logs.push(value);
    global.fetch = async () => { calls++; return new Response("", { status: 429, headers: { "Retry-After": "120" } }); };
    await assert.rejects(backupProviders(env)[0].call({ signal: new AbortController().signal }, env, { messages: [] }));
    assert.equal(backupProviders(env)[0].enabled, false); now += 119999; assert.equal(providerAvailable("Groq", env), false); now += 2; assert.equal(providerAvailable("Groq", env), true); assert.equal(calls, 1);
    assert.doesNotMatch(logs.join(""), /cooldown-private-key/);
  } finally { global.fetch = previous; Date.now = clock; console.info = log; }
});

test("repeated standalone questions reuse cached answers while spoiler changes miss the cache", async () => {
  let calls = 0;
  const env = { MONGODB_URI: "test", MISTRAL_API_KEY: "cache-only-fixture", MISTRAL_ENABLED: "true" };
  const deps = { database, requestMistral: async () => { calls++; return "Mira teaches SQL. [p. 41]"; } };
  const input = { ...body, bookId: "cache-book", messages: [{ role: "user", content: "Who teaches SQL?" }] };
  assert.equal((await handleChat(request(input, false), env, deps)).status, 200);
  const repeated = { ...input, messages: [...input.messages, { role: "assistant", content: "Mira." }, ...input.messages] };
  const result = await (await handleChat(request(repeated, false), env, deps)).json(); assert.equal(result.cached, true); assert.equal(calls, 1);
  await handleChat(request({ ...input, throughPage: 40 }, false), env, deps); assert.equal(calls, 2);
});
