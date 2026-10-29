import { test, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { readFile } from "node:fs/promises";
test.use({ serviceWorkers: "block" });

test("version two libraries migrate metadata without losing PDF bytes or progress", async ({ page }) => {
  await page.route("**/api/books**", route => route.fulfill({ status: 503, json: { configured: false } }));
  await page.goto("/icon.svg");
  const bytes = [...await readFile("public/sample.pdf")];
  await page.evaluate(async bytes => {
    const db = await new Promise<IDBDatabase>(resolve => {
      const r = indexedDB.open("novelnest", 2);
      r.onupgradeneeded = () => { for (const name of ["state", "pages", "dictionary", "custom", "vocabulary", "books", "bookPages", "annotations"]) r.result.createObjectStore(name); r.transaction!.objectStore("annotations").createIndex("bookId", "bookId"); };
      r.onsuccess = () => resolve(r.result);
    });
    await new Promise<void>(resolve => {
      const tx = db.transaction(["books", "state"], "readwrite");
      tx.objectStore("books").put({ id: "v2-book", title: "Existing library", filename: "existing.pdf", size: bytes.length, pdf: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), pageCount: 3, currentPage: 2, scroll: 45, outline: [], addedAt: "2026-10-01", cloud: true }, "v2-book");
      tx.objectStore("state").put("v2-book", "active-book"); tx.oncomplete = () => resolve();
    }); db.close();
  }, bytes);
  await page.goto("/"); await expect(page.locator(".shelf-book")).toContainText("Existing library");
  const result = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("novelnest"); r.onsuccess = () => resolve(r.result); });
    const read = (store: string) => new Promise<any>(resolve => { const r = db.transaction(store).objectStore(store).get("v2-book"); r.onsuccess = () => resolve(r.result); });
    const meta = await read("bookSummaries"), book = await read("books"); db.close();
    return { version: db.version, page: meta.currentPage, offset: meta.scroll, hasPdfInMetadata: "pdf" in meta, pdfSize: book.pdf.size };
  });
  expect(result).toEqual({ version: 3, page: 2, offset: 45, hasPdfInMetadata: false, pdfSize: bytes.length });
});

test("import stores one text page first and keeps the same document while navigating", async ({ page }) => {
  await page.addInitScript(() => {
    const proof = { pages: 0, firstSave: 0, sentinel: crypto.randomUUID() };
    (window as unknown as { speedProof: typeof proof }).speedProof = proof;
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, key) {
      if (this.name === "bookPages") proof.pages++;
      if (this.name === "books" && value.textIndexed === false && !proof.firstSave) proof.firstSave = proof.pages;
      return key === undefined ? original.call(this, value) : original.call(this, value, key);
    };
  });
  await page.route("**/api/books**", route => route.fulfill({ status: 503, json: { configured: false } }));
  const pdf = await PDFDocument.create();
  for (let n = 1; n <= 80; n++) pdf.addPage([600, 800]).drawText(`A quiet story on page ${n}.`);
  await page.goto("/");
  const before = await page.evaluate(() => (window as unknown as { speedProof: { sentinel: string } }).speedProof.sentinel);
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "long-story.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await expect(page.locator('[data-book-page="1"] .pdf-page-stage')).toHaveAttribute("data-rendered", "true");
  const proof = await page.evaluate(() => (window as unknown as { speedProof: { firstSave: number; sentinel: string } }).speedProof);
  expect(proof.firstSave).toBe(1); expect(proof.sentinel).toBe(before);
  await expect(page.getByText("Saved on this device. This book will upload automatically when cloud storage is available.", { exact: true })).toHaveCount(0);
  await page.goBack();
  await expect(page.locator(".shelf-book")).toHaveCount(1);
  const meta = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("novelnest"); r.onsuccess = () => resolve(r.result); });
    const records = await new Promise<Record<string, unknown>[]>(resolve => { const r = db.transaction("bookSummaries").objectStore("bookSummaries").getAll(); r.onsuccess = () => resolve(r.result); });
    db.close(); return { version: db.version, count: records.length, hasPdf: "pdf" in records[0] };
  });
  expect(meta).toEqual({ version: 3, count: 1, hasPdf: false });
});

test("cloud PDF renders through ranges before its full offline download completes", async ({ page }) => {
  const pdf = await PDFDocument.create(); pdf.addPage([600, 800]).drawText("A remote book opens before its offline download.");
  const extra = new Uint8Array(1500000); for (let i = 0; i < extra.length; i++) extra[i] = Math.floor(Math.random() * 256);
  await pdf.attach(extra, "test-payload.bin"); const bytes = Buffer.from(await pdf.save());
  const book = { id: "remote-range-book", title: "Remote story", filename: "remote.pdf", size: bytes.length, pageCount: 1, currentPage: 1, scroll: 0, outline: [], addedAt: new Date().toISOString(), cloud: true };
  let release!: () => void, downloading = false, rangeRequests = 0, active = 0, maximum = 0;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/progress", route => route.fulfill({ json: { days: {}, positions: [] } }));
  await page.route("**/api/books**", async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.has("pdf")) {
      const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || "");
      if (range) rangeRequests++;
      const start = range ? Number(range[1]) : 0, end = range?.[2] ? Math.min(bytes.length - 1, Number(range[2])) : bytes.length - 1;
      return route.fulfill({ status: range ? 206 : 200, body: bytes.subarray(start, end + 1), headers: { "Content-Type": "application/pdf", "Accept-Ranges": "bytes", "Content-Length": String(end - start + 1), ...(range ? { "Content-Range": `bytes ${start}-${end}/${bytes.length}` } : {}) } });
    }
    if (url.searchParams.has("part")) { downloading = true; active++; maximum = Math.max(maximum, active); await gate; active--; const n = Number(url.searchParams.get("part")); return route.fulfill({ body: bytes.subarray(n * 1048576, (n + 1) * 1048576), contentType: "application/octet-stream" }); }
    if (url.searchParams.has("id")) return route.fulfill({ json: { book, pages: [{ number: 1, paragraphs: ["A remote story."] }], next: null } });
    return route.fulfill({ json: { configured: true, books: [book] } });
  });
  await page.goto("/"); await page.getByRole("button", { name: "Read Remote story", exact: true }).click();
  await expect(page.locator('[data-book-page="1"] .pdf-page-stage')).toHaveAttribute("data-rendered", "true");
  await expect.poll(() => downloading).toBe(true); expect(rangeRequests).toBeGreaterThan(0);
  await expect.poll(() => maximum).toBeGreaterThan(1); expect(maximum).toBeLessThanOrEqual(3);
  release();
  await expect.poll(() => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("novelnest"); r.onsuccess = () => resolve(r.result); });
    const value = await new Promise<{ remotePdf?: boolean }>(resolve => { const r = db.transaction("bookSummaries").objectStore("bookSummaries").get("remote-range-book"); r.onsuccess = () => resolve(r.result); }); db.close(); return value?.remotePdf;
  })).toBe(false);
  const cachedBytes = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("novelnest"); r.onsuccess = () => resolve(r.result); });
    const book = await new Promise<{ pdf: Blob }>(resolve => { const r = db.transaction("books").objectStore("books").get("remote-range-book"); r.onsuccess = () => resolve(r.result); }); db.close();
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", await book.pdf.arrayBuffer()))];
  });
  const { createHash } = await import("node:crypto");
  expect(cachedBytes).toEqual([...createHash("sha256").update(bytes).digest()]);
});
