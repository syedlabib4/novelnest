import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import path from "node:path";
test.use({ serviceWorkers: "block" });

async function state(page: Page, key: string) {
  return page.evaluate(async key => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("novelnest"); r.onsuccess = () => resolve(r.result); });
    const value = await new Promise<any>(resolve => { const r = db.transaction("state").objectStore("state").get(key); r.onsuccess = () => resolve(r.result); }); db.close(); return value;
  }, key);
}
async function uploadServer(context: BrowserContext) {
  let release!: () => void, starts = 0, deletes = 0, id = "", ready = false, meta: any;
  const gate = new Promise<void>(resolve => { release = resolve; }), parts = new Set<number>(), puts: number[] = [];
  await context.route("**/api/progress", route => route.fulfill({ json: { days: {}, positions: [] } }));
  await context.route("**/api/books**", async route => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    if (method === "DELETE") { deletes++; ready = false; return route.fulfill({ json: { deleted: true } }); }
    if (method === "GET" && !url.searchParams.has("id")) return route.fulfill({ json: { configured: true, books: ready ? [meta] : [] } });
    if (method === "POST" && !url.searchParams.has("id")) {
      starts++; const input = request.postDataJSON(); id = input.id; meta = { ...input, cloud: true, currentPage: 1, scroll: 0, addedAt: new Date().toISOString() };
      return route.fulfill({ status: 201, json: { token: "resume-token", partBytes: 1048576, resumed: starts > 1 } });
    }
    if (method === "GET") return route.fulfill({ json: { parts: [...parts] } });
    if (method === "PUT" && url.searchParams.has("part")) {
      const number = Number(url.searchParams.get("part")); puts.push(number);
      if (number > 0) await gate;
      parts.add(number); await route.fulfill({ json: { saved: true } }).catch(() => {}); return;
    }
    if (method === "POST") ready = true;
    return route.fulfill({ json: { saved: true, book: meta } });
  });
  return { release: () => release(), starts: () => starts, deletes: () => deletes, id: () => id, puts, makeReady: () => { ready = true; } };
}
async function largePdf() {
  const pdf = await PDFDocument.create(); pdf.setTitle("Queue story"); pdf.addPage([600, 800]).drawText("A quiet story for upload recovery.");
  const extra = new Uint8Array(2300000); for (let i = 0; i < extra.length; i++) extra[i] = Math.floor(Math.random() * 256);
  await pdf.attach(extra, "payload.bin"); return { name: "queue.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) };
}

test("upload work survives reload, skips saved parts, and only one tab owns the transfer", async ({ page, context }) => {
  const server = await uploadServer(context);
  await page.goto("/"); await page.getByLabel("Choose a novel PDF").setInputFiles(await largePdf());
  await expect(page.locator('.pdf-page-stage[data-rendered="true"]')).toBeVisible();
  await expect.poll(async () => (await state(page, "book-jobs-v1"))?.[server.id()]?.completedParts?.includes(0)).toBe(true);
  const second = await context.newPage(); await second.goto("/"); await second.waitForTimeout(400);
  expect(server.starts()).toBe(1);
  await page.reload();
  await expect.poll(server.starts).toBe(2);
  expect(server.puts.filter(part => part === 0)).toHaveLength(1);
  server.release();
  await expect.poll(async () => Object.keys(await state(second, "book-jobs-v1") ?? {}).length).toBe(0);
  await expect(second.locator(".shelf-book")).toContainText("Offline ready");
  await second.close();
});

test("deleting from another tab cancels an upload and stale cloud lists cannot restore it", async ({ page, context }) => {
  const server = await uploadServer(context);
  await page.goto("/"); await page.getByLabel("Choose a novel PDF").setInputFiles(await largePdf());
  await expect.poll(() => server.puts.includes(1)).toBe(true);
  const second = await context.newPage(); await second.goto("/");
  await second.getByRole("button", { name: "Remove Queue story", exact: true }).click();
  await second.getByRole("button", { name: "Remove book", exact: true }).click();
  await expect(second.locator(".shelf-book")).toHaveCount(0);
  await expect.poll(server.deletes).toBeGreaterThan(0);
  const count = server.starts(); server.release(); server.makeReady();
  await second.reload(); await second.waitForTimeout(500);
  await expect(second.locator(".shelf-book")).toHaveCount(0); expect(server.starts()).toBe(count);
  expect((await state(second, "deleted-books-v1"))[server.id()]).toBe(true);
  await second.close();
});

test("failed uploads retain backoff across reloads", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/books**", route => {
    if (route.request().method() === "POST") { calls++; return route.fulfill({ status: 503, json: { error: "Temporary outage" } }); }
    return route.fulfill({ json: { configured: true, books: [] } });
  });
  await page.goto("/"); await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect.poll(async () => Object.values(await state(page, "book-jobs-v1") ?? {}).some((job: any) => job.attempts === 1 && job.retryAt > Date.now())).toBe(true);
  await page.reload(); await page.waitForTimeout(300); expect(calls).toBe(1);
});

test("search reuses a persisted worker index and performance records contain no reading text", async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).pageScans = 0; const original = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function(...args) { if (this.name === "bookPages") (window as any).pageScans++; return original.apply(this, args); };
  });
  await page.route("**/api/books**", route => route.fulfill(route.request().method() === "POST" ? { json: { alreadyUploaded: true } } : { json: { configured: true, books: [] } }));
  await page.route("**/api/chat", route => route.fulfill({ json: { answer: "A private answer about this page. [p. 1]", provider: "Groq", readablePages: 1, totalPages: 3 } }));
  await page.goto("/"); await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await page.getByRole("button", { name: "Search this book" }).click();
  const search = page.getByRole("searchbox", { name: "Search book text" });
  await search.fill("Bingley"); await expect(page.getByRole("button", { name: /Page 2/ })).toBeVisible();
  const scans = await page.evaluate(() => (window as any).pageScans);
  await search.fill("Bennet"); await expect(page.getByRole("button", { name: /Page 1/ })).toBeVisible();
  expect(await page.evaluate(() => (window as any).pageScans)).toBe(scans);
  await page.keyboard.press("Escape"); await page.getByRole("button", { name: "Open book chat", exact: true }).click();
  await page.getByRole("textbox", { name: "Ask about this book" }).fill("My private question about the story");
  await page.getByRole("button", { name: "Send book question" }).click();
  await expect(page.getByRole("button", { name: "More detail", exact: true })).toBeEnabled();
  const metrics = await state(page, "performance-v1"), serialized = JSON.stringify(metrics);
  expect(metrics.some((item: any) => item.name === "chat" && typeof item.firstTextMs === "number")).toBe(true);
  expect(serialized).not.toMatch(/private question|private answer|Pride|Bennet|Bingley|bookId|apiKey/i);
  await page.reload(); await page.getByRole("button", { name: "Search this book" }).click();
  await page.getByRole("searchbox", { name: "Search book text" }).fill("Bingley"); await expect(page.getByRole("button", { name: /Page 2/ })).toBeVisible();
  expect(await page.evaluate(() => (window as any).pageScans)).toBe(0);
});

test("reading companion offers page/book scope, spoiler control and characters without quiz actions", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("novelnest-preferences", JSON.stringify({ theme: "black" })));
  const requests: any[] = [];
  await page.route("**/api/books**", route => route.fulfill({ json: route.request().method() === "POST" ? { alreadyUploaded: true } : { configured: true, books: [] } }));
  await page.route("**/api/chat", route => { requests.push(route.request().postDataJSON()); return route.fulfill({ json: { answer: "## Understanding this page\n\n**Mr. and Mrs. Bennet** discuss their new neighbour. Mrs. Bennet hopes the arrival will bring opportunities for her daughters. [p. 1]", provider: "Groq", readablePages: 1, totalPages: 3 } }); });
  await page.goto("/"); await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await page.getByRole("button", { name: "Open book chat", exact: true }).click();
  const chat = page.getByRole("complementary", { name: "Book companion" });
  await expect(chat.getByRole("button", { name: "This page", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(chat.getByRole("button", { name: /Show.*example|Test my understanding/ })).toHaveCount(0);
  await chat.getByRole("button", { name: /Explain this page/ }).click();
  await expect(chat.getByRole("button", { name: "More detail", exact: true })).toBeEnabled();
  expect(requests[0].scope).toBe("page"); expect(requests[0].currentPage).toBe(1);
  await chat.getByLabel(/Avoid spoilers through page/).check();
  await chat.getByRole("button", { name: /Tell me about the characters/ }).click();
  await expect.poll(() => requests.length).toBe(2); expect(requests[1].scope).toBe("book"); expect(requests[1].throughPage).toBe(1);
  await expect(chat.getByRole("button", { name: "More detail", exact: true })).toBeEnabled();
  await chat.screenshot({ path: "artifacts/reading-companion-preview.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await chat.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("dictionary downloads wait until idle and OCR assets stay deferred", async ({ page }) => {
  let dictionaryRequests = 0, ocrRequests = 0;
  await page.route("**/dictionary/**", route => { dictionaryRequests++; return route.continue(); });
  await page.route("**/ocr/**", route => { ocrRequests++; return route.continue(); });
  await page.route("**/api/books**", route => route.fulfill({ json: { configured: true, books: [] } }));
  await page.goto("/"); await page.waitForTimeout(200);
  expect(dictionaryRequests).toBe(0); expect(ocrRequests).toBe(0);
  await expect.poll(() => dictionaryRequests).toBeGreaterThan(0); expect(ocrRequests).toBe(0);
});

test("off-screen covers wait until visible", async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).coverReads = []; const original = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function(key) { if (this.name === "books") (window as any).coverReads.push(key); return original.call(this, key); };
  });
  await page.route("**/api/books**", route => route.fulfill({ json: { configured: true, books: [] } }));
  await page.goto("/");
  const bytes = [...await (await import("node:fs/promises")).readFile("public/sample.pdf")];
  await page.evaluate(async bytes => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("novelnest"); r.onsuccess = () => resolve(r.result); });
    await new Promise<void>(resolve => {
      const tx = db.transaction(["books", "bookSummaries"], "readwrite");
      for (let n = 0; n < 12; n++) {
        const book = { id: `cover-${n}`, title: `Cover story ${n}`, filename: "cover.pdf", size: bytes.length, pageCount: 3, currentPage: 1, scroll: 0, addedAt: new Date(2026, 9, n + 1).toISOString(), cloud: true, offlineReady: true, outline: [] };
        tx.objectStore("books").put({ ...book, pdf: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }) }, book.id); tx.objectStore("bookSummaries").put(book, book.id);
      } tx.oncomplete = () => resolve();
    }); db.close(); window.dispatchEvent(new Event("novelnest-library-updated"));
  }, bytes);
  await expect(page.locator(".shelf-book")).toHaveCount(12); await page.waitForTimeout(200);
  expect(await page.evaluate(() => (window as any).coverReads.includes("cover-0"))).toBe(false);
  const card = page.locator(".shelf-book").filter({ has: page.getByRole("button", { name: "Read Cover story 0", exact: true }) });
  await card.scrollIntoViewIfNeeded(); await expect(card.locator(".home-book-cover img")).toBeVisible();
  expect(await page.evaluate(() => (window as any).coverReads.includes("cover-0"))).toBe(true);
});
