// Read a short-lived Vercel share URL through hidden stdin, never a command-line
// argument or a tracked file. Creates and deletes only its own sample book.
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";

if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdout.write("Ready for verification JSON on stdin (input is hidden).\n");
const input = await new Promise((resolve, reject) => {
  let value = ""; process.stdin.setEncoding("utf8"); process.stdin.resume();
  process.stdin.on("data", chunk => { if (chunk.includes("\u0003")) { reject(new Error("Cancelled")); return; } value += chunk; if (value.includes("\n") || value.includes("\r")) { process.stdin.pause(); try { resolve(JSON.parse(value.trim())); } catch { reject(new Error("Invalid verification input.")); } } });
});
const share = new URL(input.shareUrl);
if (share.protocol !== "https:" || !share.hostname.endsWith(".vercel.app")) throw new Error("Expected a Vercel deployment URL.");
const origin = share.origin, cookies = new Map(); let id;
function acceptCookies(response) { for (const value of response.headers.getSetCookie()) { const pair = value.split(";", 1)[0], at = pair.indexOf("="); cookies.set(pair.slice(0, at), pair.slice(at + 1)); } }
const headers = () => ({ Cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join("; "), Origin: origin });
async function request(method, path, body, token) {
  let url = new URL(path, origin);
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch(url, { method, headers: { ...headers(), ...(body && !Buffer.isBuffer(body) ? { "Content-Type": "application/json" } : {}), ...(token ? { "x-upload-token": token } : {}) }, ...(body ? { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) } : {}), signal: AbortSignal.timeout(60000), redirect: "manual" });
    acceptCookies(response);
    if (![307, 308].includes(response.status)) return response;
    const next = new URL(response.headers.get("location"), url);
    if (next.origin !== origin) throw new Error("Verification API redirected outside the deployment.");
    url = next;
  }
  throw new Error("Verification API redirected too many times.");
}
async function data(response, expected) { if (response.status !== expected) throw new Error(`Verification request returned HTTP ${response.status} instead of ${expected}.`); return response.json(); }
try {
  let url = share.toString();
  for (let i = 0; i < 6; i++) {
    const response = await fetch(url, { headers: headers(), redirect: "manual", signal: AbortSignal.timeout(30000) }); acceptCookies(response);
    if (response.status >= 300 && response.status < 400) {
      const next = new URL(response.headers.get("location"), url);
      if (next.origin !== origin) throw new Error("Deployment authentication redirected outside the deployment.");
      url = next.toString();
    } else { if (!response.ok) throw new Error(`Deployment access returned HTTP ${response.status}.`); break; }
  }
  const shelf = await data(await request("GET", "/api/books"), 200);
  if (shelf.usedBytes >= shelf.storageLimitBytes - 1024 * 1024) { console.log(JSON.stringify({ cloudShelf: "passed", existingBooksUntouched: true, liveChat: "not invoked because the cloud storage allowance is nearly full" })); }
  else {
    const pdf = await PDFDocument.create(), text = ["Mira is a gardener who shares seeds with her village.", "Mira teaches her neighbours to grow beans.", "The village celebrates a successful harvest."];
    for (const paragraph of text) pdf.addPage([600, 800]).drawText(paragraph, { x: 40, y: 700, size: 15 });
    const bytes = Buffer.from(await pdf.save()); id = `verification-${randomUUID()}`;
    const started = await data(await request("POST", "/api/books", { id, title: "Temporary verification story", filename: "verification.pdf", size: bytes.length, pageCount: 3, outline: [] }), 201);
    await data(await request("PUT", `/api/books?id=${id}&part=0`, bytes, started.token), 200);
    await data(await request("PUT", `/api/books?id=${id}`, { pages: text.map((paragraph, index) => ({ number: index + 1, paragraphs: [paragraph] })) }, started.token), 200);
    await data(await request("POST", `/api/books?id=${id}`, undefined, started.token), 200);
    const answer = await data(await request("POST", "/api/chat", { bookId: id, messages: [{ role: "user", content: "Who is the gardener? Answer in one short sentence and cite the PDF page." }] }), 200);
    if (!/Mira/i.test(answer.answer)) throw new Error("The book answer did not match the verification story.");
    console.log(JSON.stringify({ cloudUpload: "passed", liveGeminiChat: "passed", coverage: answer.coverage, answer: answer.answer }));
  }
} catch (error) { console.error(error.message.startsWith("Verification") || error.message.startsWith("Deployment") || error.message.startsWith("The book") ? error.message : "Deployment verification could not finish; no credentials were printed."); process.exitCode = 1; }
finally {
  if (id) { const removed = await request("DELETE", `/api/books?id=${id}`).catch(() => null); console.log(removed?.ok || removed?.status === 404 ? "Temporary verification book removed." : "Temporary verification cleanup needs a retry."); }
  process.exit(process.exitCode || 0);
}
