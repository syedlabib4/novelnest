// Optional integration check: creates only tagged temporary book records and
// deletes only those same records. Existing books are never removed.
import { randomUUID, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { handleBooks, PART_BYTES } from "../server/books.mjs";
process.loadEnvFile(".env.local");
const ids = [];
const request = (method, query = "", body, token) => handleBooks(new Request(`http://localhost/api/books${query}`, { method, headers: { ...(body && !Buffer.isBuffer(body) ? { "Content-Type": "application/json" } : {}), ...(token ? { "x-upload-token": token } : {}) }, ...(body ? { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) } : {}) }));
const expect = async (response, status) => { assert.equal(response.status, status, `Expected ${status}; got ${response.status}`); return response.json(); };
try {
  const current = await expect(await request("GET"), 200);
  if (current.books.length) throw new Error("Integration check needs an empty cloud shelf; existing books were left untouched.");
  const source = await readFile("public/sample.pdf"), bytes = Buffer.alloc(PART_BYTES + 500); source.copy(bytes);
  for (let i = 0; i < 3; i++) {
    const id = `smoke-${randomUUID()}`; ids.push(id);
    const started = await expect(await request("POST", "", { id, title: "Temporary cloud verification", filename: "sample.pdf", size: bytes.length, pageCount: 1, outline: [] }), 201);
    for (let part = 0; part < 2; part++) await expect(await request("PUT", `?id=${id}&part=${part}`, bytes.subarray(part * PART_BYTES, (part + 1) * PART_BYTES), started.token), 200);
    await expect(await request("PUT", `?id=${id}`, { pages: [{ number: 1, paragraphs: ["A quiet garden holds a beautiful story."] }] }, started.token), 200);
    await expect(await request("POST", `?id=${id}`, undefined, started.token), 200);
    const data = await expect(await request("GET", `?id=${id}&start=1`), 200); assert.equal(data.pages[0].paragraphs[0], "A quiet garden holds a beautiful story.");
    const downloaded = [];
    for (let part = 0; part < 2; part++) { const response = await request("GET", `?id=${id}&part=${part}`); assert.equal(response.status, 200); downloaded.push(Buffer.from(await response.arrayBuffer())); }
    assert.equal(createHash("sha256").update(Buffer.concat(downloaded)).digest("hex"), createHash("sha256").update(bytes).digest("hex"));
  }
  const shelf = await expect(await request("GET"), 200); assert.equal(shelf.storageLimitBytes, 100 * 1024 * 1024); assert.equal(shelf.books.length, 3);
  console.log("Atlas integration passed: upload, exact PDF download, text retrieval and three-book upload within the byte allowance.");
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally {
  for (const id of ids) await request("DELETE", `?id=${id}`);
  const result = await request("GET"); console.log(result.ok ? "Temporary verification books cleaned up." : "Check cloud storage connectivity before retrying.");
  process.exit(process.exitCode || 0);
}
