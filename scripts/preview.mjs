import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";

try { process.loadEnvFile(".env.local"); } catch (error) { if (error.code !== "ENOENT") throw error; }
const root = resolve("out");
const source = await readFile("hosting-worker/index.js", "utf8");
const { default: worker } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
const { handleBooks } = await import("../server/books.mjs");
const { handleChat } = await import("../server/chat.mjs");
const { handleProgress } = await import("../server/progress.mjs");
const cloudEnv = process.argv.includes("--local-only") ? { ...process.env, MONGODB_URI: "" } : process.env;
const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".pdf": "application/pdf", ".wasm": "application/wasm", ".txt": "text/plain", ".md": "text/plain" };
const assets = { async fetch(request) {
  if (!["GET", "HEAD"].includes(request.method)) return new Response("Method not allowed", { status:405 });
  let pathname; try { pathname = decodeURIComponent(new URL(request.url).pathname); } catch { return new Response("Invalid path", { status:400 }); }
  let file = resolve(root, "." + pathname);
  if (file !== root && !file.startsWith(root + sep)) return new Response("Not found", { status:404 });
  try {
    if ((await stat(file)).isDirectory()) file = resolve(file, "index.html");
    const bytes = await readFile(file);
    return new Response(request.method === "HEAD" ? null : bytes, { headers: { "Content-Type": mime[extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" } });
  } catch { return new Response("Not found", { status:404 }); }
} };
const server = createServer(async (req, res) => {
  try {
    const chunks = []; let length = 0;
    for await (const chunk of req) { length += chunk.length; if (length > 1200000) { res.writeHead(413); res.end("Request too large"); return; } chunks.push(chunk); }
    const request = new Request(`http://${req.headers.host || "localhost:3000"}${req.url}`, { method:req.method, headers:req.headers, ...(!["GET", "HEAD"].includes(req.method) ? { body:Buffer.concat(chunks) } : {}) });
    const pathname = new URL(request.url).pathname;
    const response = pathname === "/api/progress" ? await handleProgress(request, cloudEnv) : pathname === "/api/books" ? await handleBooks(request, cloudEnv) : pathname === "/api/chat" ? await handleChat(request, cloudEnv) : await worker.fetch(request, { ASSETS:assets, GEMINI_API_KEY:process.env.GEMINI_API_KEY, GEMINI_MODEL:process.env.GEMINI_MODEL, GROQ_API_KEY:process.env.GROQ_API_KEY, GROQ_MODEL:process.env.GROQ_MODEL, OPENROUTER_API_KEY:process.env.OPENROUTER_API_KEY, OPENROUTER_MODEL:process.env.OPENROUTER_MODEL, MISTRAL_API_KEY:process.env.MISTRAL_API_KEY, MISTRAL_MODEL:process.env.MISTRAL_MODEL, MISTRAL_ENABLED:process.env.MISTRAL_ENABLED, CLOUDFLARE_ACCOUNT_ID:process.env.CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN:process.env.CLOUDFLARE_API_TOKEN, CLOUDFLARE_MODEL:process.env.CLOUDFLARE_MODEL, CLOUDFLARE_ENABLED:process.env.CLOUDFLARE_ENABLED });
    res.writeHead(response.status, Object.fromEntries(response.headers)); if (response.body) { const reader = response.body.getReader(); res.on("close", () => { void reader.cancel().catch(() => {}); }); while (true) { const { value, done } = await reader.read(); if (done) break; res.write(Buffer.from(value)); } } res.end();
  } catch { res.writeHead(500); res.end("Preview request failed."); }
});
const port = Number(process.env.PORT || 3000);
server.listen(port, "127.0.0.1", () => console.log(`NovelNest preview: http://127.0.0.1:${port} (Gemini ${process.env.GEMINI_API_KEY ? "configured" : "not configured locally"})`));
for (const event of ["SIGINT", "SIGTERM"]) process.on(event, () => server.close(() => process.exit(0)));
