// Real backup-provider checks with synthetic text and simulated earlier failures.
// Credentials arrive via hidden stdin, never command-line arguments or logs.
import { defineWord, explainContext } from "../hosting-worker/index.js";
import { handleChat } from "../server/chat.mjs";

if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdout.write("Ready for verification JSON on stdin (input is hidden).\n");
const input = await new Promise((resolve, reject) => {
  let value = ""; process.stdin.setEncoding("utf8"); process.stdin.resume();
  process.stdin.on("data", chunk => {
    if (chunk.includes("\u0003")) { reject(new Error("Cancelled")); return; }
    value += chunk;
    if (/[\r\n]/.test(value)) { process.stdin.pause(); try { resolve(JSON.parse(value.trim())); } catch { reject(new Error("Invalid verification input.")); } }
  });
});
const openrouter = input.provider === "OpenRouter";
if (typeof input.key !== "string" || !(openrouter ? /^sk-or-v1-[a-f0-9]+$/ : /^gsk_[A-Za-z0-9]+$/).test(input.key)) throw new Error("Expected a provider API key.");
const env = { GROQ_API_KEY: openrouter ? "synthetic-groq-not-sent" : input.key, ...(openrouter ? { OPENROUTER_API_KEY: input.key } : {}), GEMINI_API_KEY: "synthetic-primary-not-sent", MONGODB_URI: "synthetic-database-not-used" };
const original = globalThis.fetch, providerStatuses = [];
const request = (route, body) => new Request(`https://reader.test/api/${route}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function check(label, response) {
  const result = await response.json();
  if (!response.ok || (result.provider !== (openrouter ? "OpenRouter" : "Groq") && result.source !== (openrouter ? "OpenRouter AI" : "Groq AI"))) throw new Error(`Verification failed for ${label}: HTTP ${response.status}.`);
  return { feature: label, status: response.status, provider: result.provider || result.source };
}
try {
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith("https://generativelanguage.googleapis.com/")) return new Response("Simulated primary quota", { status: 429 });
    if (openrouter && String(url).startsWith("https://api.groq.com/")) return new Response("Simulated secondary quota", { status: 429 });
    if (!String(url).startsWith(openrouter ? "https://openrouter.ai/" : "https://api.groq.com/")) throw new Error("Unexpected verification destination.");
    const response = await original(url, options); providerStatuses.push(response.status); return response;
  };
  const results = [];
  results.push(await check("word meaning", await defineWord(request("meaning", { word: "ephemeral", purpose: "simple" }), env)));
  results.push(await check("sentence explanation", await explainContext(request("context", { text: "The bank was muddy after the river flooded.", type: "sentence", word: "bank", language: "en+ur-Latn" }), env)));
  const db = { collection: name => name === "book_slots" ? { findOne: async () => ({ bookId: "verification-story", title: "Mira's garden", pageCount: 1 }) } : { find: () => ({ sort: () => ({ toArray: async () => [{ number: 1, paragraphs: ["Mira is a gardener. She shares seeds with her neighbours and teaches them to grow beans."] }] }) }) } };
  results.push(await check("book chat", await handleChat(request("chat", { bookId: "verification-story", messages: [{ role: "user", content: "Who is the gardener? Answer in one short sentence and cite the PDF page." }] }), env, {
    database: async () => db,
    generateText: async () => { throw Object.assign(new Error("Simulated primary quota"), { statusCode: 429 }); },
  })));
  console.log(JSON.stringify({ results, syntheticDataOnly: true, realBooksUntouched: true }));
} catch (error) {
  console.error(error.message.startsWith("Verification failed") ? error.message : "Fallback verification could not finish; no credentials were printed.");
  console.error(JSON.stringify({ providerHttpStatuses: providerStatuses }));
  process.exitCode = 1;
} finally {
  globalThis.fetch = original;
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  process.stdin.pause(); process.stdin.unref?.();
}
