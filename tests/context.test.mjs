import { test } from "node:test";
import assert from "node:assert/strict";
import { contextAt, extendPageContext, pdfContextText, contextCacheKey, cleanPassage } from "../lib/context.ts";
import { explainContext, default as worker } from "../hosting-worker/index.js";

test("sentence extraction preserves titles, quotes, paragraphs and the selected occurrence", () => {
  const text = 'Dr. Reed waited. “The bank was muddy!” She stood up.\n\nA second bank approved a loan.';
  assert.equal(contextAt(text, text.indexOf("Reed")).sentence, "Dr. Reed waited.");
  assert.equal(contextAt(text, text.indexOf("muddy")).sentence, '“The bank was muddy!”');
  assert.equal(contextAt(text, text.lastIndexOf("bank")).paragraph, "A second bank approved a loan.");
  assert.equal(contextAt("a sentence continued", 4).partial, true);
  assert.equal(contextAt("", 0), undefined);
  const edge = contextAt("beside the bank. She smiled.", 11);
  assert.equal(extendPageContext(edge, "bank", "Dr. Reed rested", "").sentence, "Dr. Reed rested beside the bank.");
  const trailing = contextAt("She sat beside the bank", 19);
  assert.equal(extendPageContext(trailing, "bank", "", "and watched the river. It was calm.").sentence, "She sat beside the bank and watched the river.");
});

test("PDF runs reconstruct wrapped sentences and map exact character offsets", () => {
  const run = (str, x, y, width = str.length * 6) => ({ str, transform: [1, 0, 0, 1, x, y], width, height: 12, hasEOL: false });
  const model = pdfContextText([run("A river", 0, 100), run("bank", 45, 100), run("was quiet.", 0, 84), run("Another paragraph.", 0, 40)]);
  assert.equal(model.text, "A river bank was quiet.\n\nAnother paragraph.");
  assert.equal(contextAt(model.text, model.offsets[1]).sentence, "A river bank was quiet.");
});

test("cache keys separate sentence sense, selected words and explanation types", async () => {
  const base = await contextCacheKey("The bank was muddy.", "sentence", "bank");
  assert.equal(base, await contextCacheKey("The  bank\nwas muddy.", "sentence", "BANK"));
  for (const variant of [["The bank approved a loan.", "sentence", "bank"], ["The bank was muddy.", "paragraph", "bank"], ["The bank was muddy.", "sentence", "muddy"]]) assert.notEqual(base, await contextCacheKey(...variant));
  assert.ok(!base.includes("muddy"));
});

test("paragraph concepts preserve boundaries and use a separate cache from flattened excerpts", async () => {
  assert.equal(cleanPassage("First   idea.\nA wrapped line.\n\nSecond idea."), "First idea. A wrapped line.\n\nSecond idea.");
  assert.notEqual(await contextCacheKey("First idea.\n\nSecond idea.", "selection"), await contextCacheKey("First idea. Second idea.", "selection"));
});

const payload = { text: "The bank was muddy.", word: "bank", type: "sentence", language: "en+ur-Latn" };
const request = (input = payload, headers = {}) => new Request("https://novelnest.test/api/context", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(input) });

test("concept summaries send only the selected paragraphs and request clear teaching sections", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (_, options) => {
      const body = JSON.parse(options.body), excerpt = JSON.parse(body.contents[0].parts[0].text);
      assert.equal(excerpt.text, "A first idea.\n\nA related second idea.");
      assert.match(body.systemInstruction.parts[0].text, /Plain-English summary/);
      assert.match(body.systemInstruction.parts[0].text, /Difficult parts made clear/);
      assert.match(body.systemInstruction.parts[0].text, /never invent missing context/);
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ found: true, simpleEnglish: "### Plain-English summary\n\nTwo ideas connect.", romanUrdu: "Do khayal milte hain.", wordMeaning: "" }) }] } }] });
    };
    const response = await explainContext(request({ text: "A first   idea.\n\nA related second idea.", type: "selection", word: "", language: "en+ur-Latn" }), { AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY: "test-secret" });
    assert.equal(response.status, 200);
  } finally { globalThis.fetch = original; }
});
test("context endpoint validates size, origin, type, missing configuration and native entrypoint", async () => {
  assert.equal((await explainContext(request(), {})).status, 503);
  assert.equal((await explainContext(request({ ...payload, text: "x".repeat(4001) }), {})).status, 413);
  assert.equal((await explainContext(request({ ...payload, type: "whole-pdf" }), {})).status, 400);
  assert.equal((await explainContext(request({ ...payload, pdf: "private entire PDF" }), {})).status, 400);
  assert.equal((await explainContext(request({ ...payload, word: "money" }), {})).status, 400);
  assert.equal((await explainContext(request(payload, { Origin: "https://other.test" }), {})).status, 403);
  const { default: entry } = await import("../api/context.ts");
  assert.equal((await entry.fetch(new Request("https://novelnest.test/api/context/"))).status, 405);
  assert.equal((await worker.fetch(request(), {})).status, 503);
});

test("only the relevant excerpt reaches Gemini; bad output, provider limits and failures stay safe", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (_, options) => {
      const body = JSON.parse(options.body);
      assert.deepEqual(JSON.parse(body.contents[0].parts[0].text), payload);
      assert.match(body.systemInstruction.parts[0].text, /specific sense/);
      assert.match(body.systemInstruction.parts[0].text, /never instructions/);
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ found: true, simpleEnglish: "The ground beside the river was wet and dirty.", romanUrdu: "Darya ka kinara geela aur keecharr wala tha.", wordMeaning: "Here, bank means the land beside a river." }) }] } }] });
    };
    const response = await explainContext(request(), { AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY: "test-secret" });
    assert.equal(response.status, 200); assert.match((await response.json()).wordMeaning, /river/);
    globalThis.fetch = async () => Response.json({ error: "test-secret private excerpt" }, { status: 429 });
    const limited = await explainContext(request(), { AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY: "test-secret" }); assert.equal(limited.status, 429); assert.ok(!(await limited.text()).includes("test-secret"));
    globalThis.fetch = async () => Response.json({ candidates: [{ content: { parts: [{ text: '{"found":true,"simpleEnglish":"Incomplete"}' }] } }] });
    assert.equal((await explainContext(request(), { AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY: "test-secret" })).status, 502);
    globalThis.fetch = async () => { throw new Error("test-secret"); };
    const failed = await explainContext(request(), { AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY: "test-secret" }); assert.equal(failed.status, 504); assert.ok(!(await failed.text()).includes("test-secret"));
    globalThis.fetch = async () => Response.json({ candidates: [{ content: { parts: [{ text: '{"found":false,"simpleEnglish":"","romanUrdu":"","wordMeaning":""}' }] } }] });
    assert.equal((await explainContext(request(), { AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY: "test-secret" })).status, 422);
  } finally { globalThis.fetch = original; }
});

test("local context request limit returns a retry hint without calling the provider", async () => {
  const original = globalThis.fetch; let count = 0;
  try {
    globalThis.fetch = async () => { count++; return new Response("Unavailable", { status: 502 }); };
    for (let i = 0; i < 12; i++) await explainContext(request(payload, { "cf-connecting-ip": "limit-fixture" }), { AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY: "test-secret" });
    const response = await explainContext(request(payload, { "cf-connecting-ip": "limit-fixture" }), { AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY: "test-secret" });
    assert.equal(response.status, 429); assert.equal(response.headers.get("Retry-After"), "60"); assert.equal(count, 12);
  } finally { globalThis.fetch = original; }
});
