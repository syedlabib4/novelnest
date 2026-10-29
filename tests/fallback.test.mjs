import test from "node:test";
import assert from "node:assert/strict";
import { defineWord, explainContext, requestGroq, requestOpenRouter, requestMistral, requestCloudflare } from "../hosting-worker/index.js";
import { handleChat } from "../server/chat.mjs";

const env = { AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY: "gemini-private-fixture", GROQ_API_KEY: "groq-private-fixture", MONGODB_URI: "mongo-private-fixture" };
const word = { found: true, definition: "Land beside a river.", romanUrdu: "Darya ka kinara." };
const excerpt = { found: true, simpleEnglish: "The river's edge was wet.", romanUrdu: "Darya ka kinara geela tha.", wordMeaning: "Bank means land beside a river." };
let fixtureRequest = 0;
const request = (route, body, signal) => new Request(`https://reader.test/api/${route}`, { method: "POST", headers: { "Content-Type": "application/json", "cf-connecting-ip": `fallback-fixture-${++fixtureRequest}` }, body: JSON.stringify(body), ...(signal ? { signal } : {}) });
const google = value => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] });
const groq = value => Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(value) } }] });

test("Gemini quota failures fall back for dictionary, simple word help, and every excerpt action", async () => {
  const original = globalThis.fetch, calls = [];
  try {
    globalThis.fetch = async (url, options) => {
      const body = JSON.parse(options.body); calls.push({ url: String(url), body });
      if (String(url).includes("googleapis")) return new Response("private provider failure", { status: 429 });
      assert.equal(options.headers.Authorization, `Bearer ${env.GROQ_API_KEY}`);
      assert.equal(body.response_format.json_schema.strict, true);
      assert.equal(body.include_reasoning, false);
      assert.ok(!JSON.stringify(body).includes(env.GROQ_API_KEY));
      const data = JSON.parse(body.messages.at(-1).content);
      return groq(data.type ? excerpt : word);
    };
    for (const purpose of [undefined, "simple"]) {
      const response = await defineWord(request("meaning", { word: "bank", ...(purpose ? { purpose } : {}) }), env);
      assert.equal(response.status, 200); assert.equal((await response.json()).source, "Groq AI");
    }
    for (const type of ["sentence", "paragraph", "selection"]) {
      const response = await explainContext(request("context", { text: "The bank was muddy.", type, word: type === "sentence" ? "bank" : "", language: "en+ur-Latn" }), env);
      const value = await response.json(); assert.equal(response.status, 200); assert.equal(value.provider, "Groq"); assert.match(value.simpleEnglish, /river/);
    }
    assert.equal(calls.length, 10);
    assert.ok(calls.every((value, index) => value.url.includes(index % 2 === 0 ? "googleapis" : "groq.com")));
  } finally { globalThis.fetch = original; }
});

test("Gemini successes and unrecognizable words do not spend Groq quota; malformed replies and network failures can recover", async () => {
  const original = globalThis.fetch; let count = 0;
  try {
    globalThis.fetch = async () => { count++; return google(word); };
    assert.equal((await defineWord(request("meaning", { word: "bank" }), env)).status, 200); assert.equal(count, 1);
    globalThis.fetch = async () => { count++; return google({ found: false }); };
    assert.deepEqual(await (await defineWord(request("meaning", { word: "zzznonsense" }), env)).json(), { found: false }); assert.equal(count, 2);
    for (const mode of ["malformed", "network"]) {
      globalThis.fetch = async url => {
        if (String(url).includes("groq.com")) return groq(word);
        if (mode === "network") throw new Error("private transport details");
        return google({ found: true });
      };
      const response = await defineWord(request("meaning", { word: "bank" }), env);
      assert.equal(response.status, 200); assert.equal((await response.json()).source, "Groq AI");
    }
  } finally { globalThis.fetch = original; }
});

test("Groq works without Gemini, its failures stay private, and cancelled requests do not reach the backup", async () => {
  const original = globalThis.fetch; let count = 0;
  try {
    globalThis.fetch = async url => { assert.ok(String(url).includes("groq.com")); count++; return groq(word); };
    const response = await defineWord(request("meaning", { word: "bank" }), { GROQ_API_KEY: env.GROQ_API_KEY });
    assert.equal(response.status, 200); assert.equal(count, 1);
    globalThis.fetch = async () => { count++; return new Response(Object.values(env).join(" "), { status: 429 }); };
    const busy = await defineWord(request("meaning", { word: "bank" }), env), body = await busy.text();
    assert.equal(busy.status, 429); assert.match(body, /busy/); assert.doesNotMatch(body, /rate limit|private-fixture/);
    const controller = new AbortController(); controller.abort(); const before = count;
    await assert.rejects(requestGroq(request("chat", {}, controller.signal), env, { messages: [] }));
    assert.equal(count, before);
  } finally { globalThis.fetch = original; }
});

test("book fallback bounds context and history, keeps page evidence and spoilers, and names its actual provider", async () => {
  let backupCalls = 0;
  const pages = [{ number: 1, paragraphs: ["Anna meets a gardener. ".repeat(1800)] }, { number: 2, paragraphs: ["Anna visits the village. ".repeat(1800)] }];
  const db = { collection: name => name === "book_slots" ? { findOne: async () => ({ bookId: "story", title: "Anna's story", pageCount: 3 }) } : { find: filter => { assert.equal(filter.number.$lte, 2); return { sort: () => ({ toArray: async () => pages }) }; } } };
  const response = await handleChat(request("chat", { bookId: "story", throughPage: 2, messages: [{ role: "user", content: "Earlier question ".repeat(250) }, { role: "assistant", content: "Earlier answer ".repeat(250) }, { role: "user", content: "Tell me about Anna." }] }), env, {
    database: async () => db,
    generateText: async () => { throw Object.assign(new Error("private primary failure"), { statusCode: 429 }); },
    requestGroq: async (_, passedEnv, options) => {
      backupCalls++; assert.equal(passedEnv.GROQ_API_KEY, env.GROQ_API_KEY);
      assert.match(options.messages[0].content, /Avoid spoilers after PDF page 2/);
      assert.match(options.messages[0].content, /Coverage: selected passages/);
      assert.match(options.messages[1].content, /PDF page 1/); assert.doesNotMatch(options.messages[1].content, /PDF page 3/);
      assert.ok(options.messages[1].content.length < 11000); assert.ok(JSON.stringify(options.messages).length < 18000);
      return "Anna meets a gardener. [p. 1]";
    },
  });
  const value = await response.json(); assert.equal(response.status, 200); assert.equal(value.provider, "Groq"); assert.equal(value.coverage, "selected passages"); assert.equal(value.totalPages, 2); assert.equal(backupCalls, 1);
});

test("all native entrypoints receive the server-only backup key", async () => {
  const originalFetch = globalThis.fetch, original = { gemini: process.env.GEMINI_API_KEY, groq: process.env.GROQ_API_KEY };
  try {
    delete process.env.GEMINI_API_KEY; process.env.GROQ_API_KEY = env.GROQ_API_KEY;
    globalThis.fetch = async (_, options) => { assert.equal(options.headers.Authorization, `Bearer ${env.GROQ_API_KEY}`); return groq(JSON.parse(options.body).messages[1].content.includes('"type"') ? excerpt : word); };
    const meaning = (await import("../api/meaning.ts")).default, context = (await import("../api/context.ts")).default;
    assert.equal((await meaning.fetch(request("meaning", { word: "bank" }))).status, 200);
    assert.equal((await context.fetch(request("context", { text: "The bank was muddy.", type: "sentence", word: "bank", language: "en+ur-Latn" }))).status, 200);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of [["GEMINI_API_KEY", original.gemini], ["GROQ_API_KEY", original.groq]]) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});

test("OpenRouter free is third for all reading actions and is skipped when Groq succeeds", async () => {
  const original = globalThis.fetch, thirdEnv = { ...env, OPENROUTER_API_KEY: "openrouter-private-fixture" }, destinations = [];
  try {
    globalThis.fetch = async (url, options) => {
      destinations.push(new URL(url).hostname);
      if (!String(url).includes("openrouter.ai")) return new Response("Private quota error", { status: 429 });
      const payload = JSON.parse(options.body);
      assert.equal(payload.model, "nvidia/nemotron-3.5-super-vl:free"); assert.equal(payload.provider.require_parameters, true);
      assert.deepEqual(payload.provider.max_price, { prompt: 0, completion: 0, request: 0 });
      assert.equal(payload.response_format.json_schema.strict, true);
      assert.equal(options.headers.Authorization, `Bearer ${thirdEnv.OPENROUTER_API_KEY}`);
      return groq(JSON.parse(payload.messages[1].content).type ? excerpt : word);
    };
    const meaning = await defineWord(request("meaning", { word: "bank" }), thirdEnv);
    assert.equal(meaning.status, 200); assert.equal((await meaning.json()).source, "OpenRouter AI");
    for (const type of ["sentence", "paragraph", "selection"]) {
      const response = await explainContext(request("context", { text: "The bank was muddy.", type, word: type === "sentence" ? "bank" : "", language: "en+ur-Latn" }), thirdEnv);
      assert.equal(response.status, 200); assert.equal((await response.json()).provider, "OpenRouter");
    }
    assert.deepEqual(destinations, Array(4).fill(["generativelanguage.googleapis.com", "api.groq.com", "openrouter.ai"]).flat());
    globalThis.fetch = async url => { assert.ok(!String(url).includes("openrouter.ai")); return String(url).includes("googleapis") ? new Response("Unavailable", { status: 429 }) : groq(word); };
    assert.equal((await defineWord(request("meaning", { word: "bank" }), thirdEnv)).status, 200);
    let called = false;
    await assert.rejects(requestOpenRouter(request("chat", {}), { ...thirdEnv, OPENROUTER_MODEL: "paid/model" }, { messages: [] }, async () => { called = true; }));
    assert.equal(called, false);
  } finally { globalThis.fetch = original; }
});

test("book chat reaches OpenRouter only after Gemini and Groq fail; exhaustion returns a safe retry message", async () => {
  const thirdEnv = { ...env, OPENROUTER_API_KEY: "openrouter-private-fixture" }, order = [];
  const db = { collection: name => name === "book_slots" ? { findOne: async () => ({ bookId: "story", title: "Anna", pageCount: 1 }) } : { find: () => ({ sort: () => ({ toArray: async () => [{ number: 1, paragraphs: ["Anna meets a gardener."] }] }) }) } };
  const dependencies = {
    database: async () => db,
    generateText: async () => { order.push("Gemini"); throw { statusCode: 429 }; },
    requestGroq: async () => { order.push("Groq"); throw { status: 429 }; },
    requestOpenRouter: async (_, __, options) => { order.push("OpenRouter"); assert.match(options.messages[1].content, /Anna meets a gardener/); return "Anna meets a gardener. [p. 1]"; },
  };
  const body = { bookId: "story", messages: [{ role: "user", content: "Who does Anna meet?" }] };
  const response = await handleChat(request("chat", body), thirdEnv, dependencies);
  assert.equal(response.status, 200); assert.equal((await response.json()).provider, "OpenRouter"); assert.deepEqual(order, ["Gemini", "Groq", "OpenRouter"]);
  const failed = await handleChat(request("chat", body), thirdEnv, { ...dependencies, requestOpenRouter: async () => { throw { status: 429, message: Object.values(thirdEnv).join(" ") }; } });
  assert.equal(failed.status, 429); const text = await failed.text(); assert.match(text, /busy/); assert.doesNotMatch(text, /rate limit|private-fixture/);
});

test("Mistral and Cloudflare require opt-in and cover structured actions after earlier providers fail", async () => {
  const original = globalThis.fetch;
  const extended = { ...env, OPENROUTER_API_KEY: "third-fixture", MISTRAL_API_KEY: "fourth-fixture", MISTRAL_ENABLED: "true", CLOUDFLARE_ACCOUNT_ID: "0".repeat(32), CLOUDFLARE_API_TOKEN: "fifth-fixture", CLOUDFLARE_ENABLED: "true" };
  try {
    let calls = 0;
    await assert.rejects(requestMistral(request("chat", {}), { ...extended, MISTRAL_ENABLED: "false" }, { messages: [] }, async () => { calls++; }));
    await assert.rejects(requestCloudflare(request("chat", {}), { ...extended, CLOUDFLARE_ENABLED: "false" }, { messages: [] }, async () => { calls++; }));
    await assert.rejects(requestCloudflare(request("chat", {}), { ...extended, CLOUDFLARE_MODEL: "@cf/zai-org/glm-5.3" }, { messages: [] }, async () => { calls++; }));
    assert.equal(calls, 0);
    for (const provider of ["Mistral", "Cloudflare"]) {
      globalThis.fetch = async (url, options) => {
        const wanted = provider === "Mistral" ? "api.mistral.ai" : "api.cloudflare.com";
        if (!String(url).includes(wanted)) return new Response("Quota", { status: 429 });
        const body = JSON.parse(options.body), value = JSON.parse(body.messages[1].content).type ? excerpt : word;
        if (provider === "Mistral") { assert.equal(body.model, "mistral-small-latest"); return groq(value); }
        assert.ok(body.response_format.json_schema.properties.found);
        assert.ok(!JSON.stringify(body).includes(extended.CLOUDFLARE_API_TOKEN));
        return Response.json({ success: true, result: { response: value } });
      };
      const meaning = await defineWord(request("meaning", { word: "bank" }), extended);
      assert.equal(meaning.status, 200); assert.equal((await meaning.json()).source, provider + " AI");
      const sentence = await explainContext(request("context", { text: "The bank was muddy.", type: "sentence", word: "bank", language: "en+ur-Latn" }), extended);
      assert.equal(sentence.status, 200); assert.equal((await sentence.json()).provider, provider);
    }
  } finally { globalThis.fetch = original; }
});

test("book chat reaches the fifth provider in order and preserves evidence and cancellation", async () => {
  const all = { ...env, OPENROUTER_API_KEY: "third-fixture", MISTRAL_API_KEY: "fourth-fixture", MISTRAL_ENABLED: "true", CLOUDFLARE_ACCOUNT_ID: "0".repeat(32), CLOUDFLARE_API_TOKEN: "fifth-fixture", CLOUDFLARE_ENABLED: "true" }, order = [];
  const db = { collection: name => name === "book_slots" ? { findOne: async () => ({ bookId: "story", title: "Anna", pageCount: 1 }) } : { find: () => ({ sort: () => ({ toArray: async () => [{ number: 1, paragraphs: ["Anna meets a gardener."] }] }) }) } };
  const fail = name => async () => { order.push(name); throw { status: 429 }; };
  const response = await handleChat(request("chat", { bookId: "story", throughPage: 1, messages: [{ role: "user", content: "Who does Anna meet?" }] }), all, {
    database: async () => db, generateText: fail("Gemini"), requestGroq: fail("Groq"), requestOpenRouter: fail("OpenRouter"), requestMistral: fail("Mistral"),
    requestCloudflare: async (request, _, options) => { order.push("Cloudflare"); assert.equal(request.signal.aborted, false); assert.match(options.messages[1].content, /Anna meets a gardener/); return "Anna meets a gardener. [p. 1]"; },
  });
  assert.equal(response.status, 200); assert.equal((await response.json()).provider, "Cloudflare"); assert.deepEqual(order, ["Gemini", "Groq", "OpenRouter", "Mistral", "Cloudflare"]);
});
