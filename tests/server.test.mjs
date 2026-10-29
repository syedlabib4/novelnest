import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const source = await readFile("hosting-worker/index.js", "utf8");
const { defineWord, default: worker } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
const request = (word, options = {}) => new Request("https://novelnest.test/api/meaning", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({word}), ...options });

test("Vercel entrypoint loads the shared handler as a native ES module", async () => {
  const { default: api } = await import("../api/meaning.ts");
  const response = await api.fetch(new Request("https://novelnest.test/api/meaning/"));
  assert.equal(response.status, 405);
  assert.deepEqual(await response.json(), { error: "Use POST for word lookup." });
});

test("Gemini endpoint validates requests and never exposes its secret", async () => {
  assert.equal((await defineWord(request("economy"),{})).status,503);
  assert.equal((await defineWord(request("x".repeat(81)),{AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY:"test-secret"})).status,400);
  assert.equal((await defineWord(request("economy",{headers:{"Content-Type":"application/json",Origin:"https://other.test"}}),{AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY:"test-secret"})).status,403);
  assert.equal((await defineWord(request("economy",{body:JSON.stringify({word:"economy",purpose:"unsupported"})}),{AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY:"test-secret"})).status,400);
  assert.equal((await defineWord(new Request("https://novelnest.test/api/meaning"),{})).status,405);
});

test("explicit Gemini help requests ask for easy English, an example, and Roman Urdu", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      const data = JSON.parse(options.body), prompt = data.systemInstruction.parts[0].text;
      assert.match(prompt, /very easy everyday English/); assert.match(prompt, /example sentence/); assert.match(prompt, /Roman Urdu/);
      assert.deepEqual(JSON.parse(data.contents[0].parts[0].text), { word: "economy" });
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ found: true, definition: "How people make and spend money.", romanUrdu: "Logon ka paisa kamane aur kharch karne ka nizaam." }) }] } }] });
    };
    const result = await defineWord(request("economy", { body: JSON.stringify({ word: "economy", purpose: "simple" }) }), { AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY: "test-secret" });
    assert.equal(result.status, 200); assert.match((await result.json()).definition, /money/);
  } finally { globalThis.fetch = original; }
});
test("Gemini success is parsed as bilingual JSON, and quota errors are safe", async () => {
  const original=globalThis.fetch;
  try {
    globalThis.fetch=async(url,options)=>{
      assert.ok(String(url).startsWith("https://generativelanguage.googleapis.com/"));
      assert.equal(options.headers["x-goog-api-key"],"test-secret");
      const data=JSON.parse(options.body);assert.deepEqual(JSON.parse(data.contents[0].parts[0].text),{word:"petrichor"});
      assert.ok(!JSON.stringify(data).includes("test-secret"));
      return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({found:true,definition:"A pleasant smell after rain.",romanUrdu:"Baarish ke baad mitti ki khushboo."})}]}}]});
    };
    const response=await defineWord(request("petrichor"),{AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY:"test-secret"});
    assert.equal(response.status,200);const data=await response.json();assert.equal(data.romanUrdu,"Baarish ke baad mitti ki khushboo.");assert.equal(data.source,"Gemini AI");assert.ok(!JSON.stringify(data).includes("test-secret"));
    globalThis.fetch=async()=>Response.json({error:{message:"test-secret must never be relayed"}},{status:429});
    const limited=await defineWord(request("petrichor"),{AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY:"test-secret"});assert.equal(limited.status,429);assert.ok(!(await limited.text()).includes("test-secret"));
    globalThis.fetch=async()=>Response.json({candidates:[{content:{parts:[{text:'{"found":false,"definition":"","romanUrdu":""}'}]}}]});
    assert.deepEqual(await (await defineWord(request("zzznonsense"),{AI_COOLDOWNS_DISABLED: "true", GEMINI_API_KEY:"test-secret"})).json(),{found:false});
  } finally { globalThis.fetch=original; }
});
test("Worker serves the exported app and revalidates its service worker", async()=>{
  const response=await worker.fetch(new Request("https://novelnest.test/sw.js"),{ASSETS:{fetch:async()=>new Response("worker script")}});
  assert.equal(response.headers.get("Cache-Control"),"no-cache");assert.equal(await response.text(),"worker script");
});
