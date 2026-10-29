import { test, expect, type BrowserContext } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

test("a fresh device sees shared reading time, cloud books and the saved page", async ({ browser }) => {
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= 2; i++) pdf.addPage([600, 800]).drawText(`Shared story page ${i}`, { x: 60, y: 650, size: 20 });
  const bytes = Buffer.from(await pdf.save());
  const book = { id: "shared-book", title: "Shared story", filename: "shared.pdf", size: bytes.length, pageCount: 2, currentPage: 1, scroll: 0, progressUpdatedAt: 10, addedAt: new Date().toISOString(), outline: [], cloud: true };
  const devices = new Map<string, Record<string, number>>();
  const route = async (context: BrowserContext) => {
    await context.route("**/api/progress", async route => {
      const input = route.request().postDataJSON();
      const old = devices.get(input.deviceId) ?? {};
      for (const [day, value] of Object.entries(input.days)) old[day] = Math.max(old[day] ?? 0, Number(value));
      devices.set(input.deviceId, old);
      for (const p of input.positions) if (p.updatedAt > book.progressUpdatedAt) Object.assign(book, { currentPage: p.page, scroll: p.scroll, progressUpdatedAt: p.updatedAt });
      const days: Record<string, number> = {}; for (const values of devices.values()) for (const [day, value] of Object.entries(values)) days[day] = (days[day] ?? 0) + value;
      await route.fulfill({ json: { days, positions: [{ id: book.id, page: book.currentPage, scroll: book.scroll, updatedAt: book.progressUpdatedAt }] } });
    });
    await context.route("**/api/books**", route => {
      const url = new URL(route.request().url());
      if (url.searchParams.has("pdf")) {
        const range = /bytes=(\d+)-(\d+)/.exec(route.request().headers().range || "");
        const start = range ? Number(range[1]) : 0, end = range ? Math.min(bytes.length - 1, Number(range[2])) : bytes.length - 1;
        return route.fulfill({ status: range ? 206 : 200, body: bytes.subarray(start, end + 1), headers: { "Content-Type": "application/pdf", "Accept-Ranges": "bytes", ...(range ? { "Content-Range": `bytes ${start}-${end}/${bytes.length}` } : {}) } });
      }
      if (url.searchParams.has("part")) return route.fulfill({ body: bytes, contentType: "application/octet-stream" });
      if (url.searchParams.has("id")) return route.fulfill({ json: { book, pages: [1, 2].map(number => ({ number, paragraphs: [`Shared story page ${number}`] })), next: null } });
      return route.fulfill({ json: { configured: true, books: [book] } });
    });
  };
  const a = await browser.newContext({ timezoneId: "Asia/Karachi", serviceWorkers: "block" }), b = await browser.newContext({ timezoneId: "America/New_York", serviceWorkers: "block" });
  try {
    await route(a); await route(b);
    const first = await a.newPage(); await first.goto("/");
    await expect(first.getByRole("button", { name: "Read Shared story" })).toBeVisible();
    await first.evaluate(async ({ book, bytes }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => { const req = indexedDB.open("novelnest", 3); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(["books", "bookSummaries", "state", "bookPages"], "readwrite");
        tx.objectStore("books").put({ ...book, currentPage: 2, progressUpdatedAt: 1000, pdf: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }) }, book.id);
        tx.objectStore("bookSummaries").put({ ...book, currentPage: 2, progressUpdatedAt: 1000 }, book.id);
        tx.objectStore("state").put({ days: { [day]: 37 * 60000 } }, "reading-time-v1");
        for (const number of [1, 2]) tx.objectStore("bookPages").put({ number, paragraphs: [`Shared story page ${number}`] }, [book.id, number]);
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
      }); db.close();
      window.dispatchEvent(new Event("focus"));
    }, { book, bytes: [...bytes] });
    await expect(first.locator(".reading-time-stats")).toContainText("37m");
    const second = await b.newPage(); await second.goto("/");
    await expect(second.locator(".reading-time-stats")).toContainText("37m");
    await expect(second.locator(".shelf-book")).toContainText("Page 2 of 2");
    await second.getByRole("button", { name: "Read Shared story" }).click();
    await expect(second.getByRole("button", { name: "Go to page", exact: true })).toHaveText("2 / 2");
    await expect(second.locator('.pdf-page-stage[data-page="2"][data-rendered="true"]')).toBeVisible();
    const ask = await second.getByRole("button", { name: "Open book chat", exact: true }).boundingBox();
    const counter = await second.getByRole("button", { name: "Go to page", exact: true }).boundingBox();
    expect(ask!.y + ask!.height).toBeLessThan(counter!.y);
  } finally { await a.close(); await b.close(); }
});

test("cloud library failures are visible and retry loads the books", async ({ page }) => {
  let failed = true;
  await page.route("**/api/progress", route => route.fulfill({ json: { days: {}, positions: [] } }));
  await page.route("**/api/books**", route => route.fulfill(failed ? { status: 503, json: { error: "Cloud storage is unavailable." } } : { json: { books: [{ id: "remote", title: "Remote book", filename: "remote.pdf", size: 100, pageCount: 1, currentPage: 1, scroll: 0, addedAt: new Date().toISOString(), outline: [], cloud: true }] } }));
  await page.goto("/");
  await expect(page.locator(".cloud-sync-notice[role=alert]")).toContainText("Cloud storage is unavailable");
  failed = false; await page.getByRole("button", { name: "Retry cloud sync" }).click();
  await expect(page.getByRole("button", { name: "Read Remote book" })).toBeVisible();
  await expect(page.locator(".cloud-sync-notice[role=alert]")).toHaveCount(0);
});

for (const offline of [false, true]) test(`imports during ${offline ? "offline operation" : "a database outage"} remain readable and upload on reconnection`, async ({ page, context }) => {
  let available = false, finished = false;
  let uploaded: Record<string, unknown> | undefined;
  await context.route("**/api/progress", route => route.fulfill({ json: { days: {}, positions: [] } }));
  await context.route("**/api/books**", async route => {
    if (!available) return route.fulfill({ status: 503, json: { error: "Temporary database outage." } });
    const request = route.request(), url = new URL(request.url());
    if (request.method() === "GET") return route.fulfill({ json: { configured: true, books: finished ? [uploaded] : [] } });
    if (request.method() === "POST" && !url.searchParams.has("id")) {
      const input = request.postDataJSON();
      uploaded = { ...input, cloud: true, currentPage: 1, scroll: 0, addedAt: new Date().toISOString() };
      return route.fulfill({ status: 201, json: { token: "upload-token", partBytes: 1024 * 1024, book: uploaded } });
    }
    if (request.method() === "POST") finished = true;
    return route.fulfill({ json: { saved: true, book: uploaded } });
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 });
  if (offline) await context.setOffline(true);
  const pdf = await PDFDocument.create(); pdf.addPage([600, 800]).drawText("A story saved safely on this device.", { x: 60, y: 650, size: 20 });
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "local-fallback.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await expect(page.locator('.pdf-page-stage[data-rendered="true"]')).toBeVisible();
  const pending = () => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const req = indexedDB.open("novelnest", 3); req.onsuccess = () => resolve(req.result); });
    const value = await new Promise<{ pendingCloudUpload?: boolean }[]>(resolve => { const req = db.transaction("bookSummaries").objectStore("bookSummaries").getAll(); req.onsuccess = () => resolve(req.result); });
    db.close(); return value[0]?.pendingCloudUpload;
  });
  await expect.poll(pending).toBe(true);
  await page.reload(); await expect(page.locator('.pdf-page-stage[data-rendered="true"]')).toBeVisible();
  available = true;
  await context.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => finished).toBe(true);
  await expect.poll(pending).toBe(false);
});
