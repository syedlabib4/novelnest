import { goToPage } from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { tapWord, wordPoint } from "./helpers";

test("books keep independent reading positions and can be removed from the simplified library", async ({ page, context }) => {
  await page.route("**/api/books**", route => route.fulfill({ status: 503, json: { configured: false } }));
  await page.goto("/"); await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 });
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await goToPage(page, 2); await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  await page.goBack();
  const second = await PDFDocument.create(); second.setTitle("The Moonlit Garden");
  second.addPage().drawText("A quiet garden keeps a thousand stories.", { x: 40, y: 700, size: 14 });
  second.addPage().drawText("The stars shine above the garden.", { x: 40, y: 700, size: 14 });
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "moonlight.pdf", mimeType: "application/pdf", buffer: Buffer.from(await second.save()) });
  await goToPage(page, 2); await page.goBack(); await expect(page.locator(".shelf-book")).toHaveCount(2);
  await expect(page.locator(".shelf-book .home-book-cover img")).toHaveCount(2);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Read Pride and Prejudice", exact: true }).click();
  await expect(page.locator(".page-location>span")).toHaveText("2 / 3"); await page.goBack();
  await page.getByRole("button", { name: "Read The Moonlit Garden", exact: true }).click();
  await expect(page.locator(".page-location>span")).toHaveText("2 / 2"); await page.goBack();
  await page.getByRole("button", { name: "Remove Pride and Prejudice", exact: true }).click();
  await page.getByRole("button", { name: "Remove book", exact: true }).click(); await expect(page.locator(".shelf-book")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Read The Moonlit Garden", exact: true })).toBeVisible();
});

test("the previous single-book database upgrades without losing the PDF, progress, dictionary, or vocabulary", async ({ page, context }) => {
  await page.route("**/migration-seed", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Local migration fixture</title>" }));
  await page.goto("/migration-seed");
  const pdf = (await readFile("public/sample.pdf")).toString("base64");
  await page.evaluate(async pdf => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open("novelnest", 1); request.onupgradeneeded = () => ["state", "pages", "dictionary", "custom", "vocabulary"].forEach(name => request.result.createObjectStore(name)); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const bytes = Uint8Array.from(atob(pdf), c => c.charCodeAt(0));
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["state", "pages", "dictionary", "custom", "vocabulary"], "readwrite");
      tx.objectStore("state").put({ id: "legacy-book", title: "My existing novel", filename: "legacy.pdf", size: bytes.length, pageCount: 3, currentPage: 2, scroll: 0, addedAt: "2026-10-01T00:00:00Z", pdf: new Blob([bytes], { type: "application/pdf" }), outline: [] }, "novel");
      for (let i = 1; i <= 3; i++) tx.objectStore("pages").put({ number: i, paragraphs: [`My existing story continues on page ${i}. Every quiet moment matters.`] }, i);
      tx.objectStore("dictionary").put({ proof: "preserved" }, "migration-proof");
      const word = { word: "quiet", definition: "My personal meaning", romanUrdu: "Khamosh", source: "custom", note: "Keep this", savedAt: "2026-10-01T00:00:00Z" };
      tx.objectStore("custom").put(word, "quiet"); tx.objectStore("vocabulary").put(word, "quiet"); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    }); db.close(); localStorage.setItem("novelnest-preferences", JSON.stringify({ theme: "pink" }));
  }, pdf);
  await page.goto("/reader/"); await expect(page.locator(".pdf-text-layer[data-reader-active]")).toContainText("Bingley"); await expect(page.locator("html")).toHaveAttribute("data-theme", "pink");
  const evidence = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("novelnest"); r.onsuccess = () => resolve(r.result); });
    const value = (store: string, key: string) => new Promise<any>(resolve => { const r = db.transaction(store).objectStore(store).get(key); r.onsuccess = () => resolve(r.result); });
    const book = await value("books", "legacy-book"), dictionary = await value("dictionary", "migration-proof"), custom = await value("custom", "quiet"), vocabulary = await value("vocabulary", "quiet");
    const result = { version: db.version, pdf: book.pdf instanceof Blob && book.pdf.size > 100, page: book.currentPage, dictionary: dictionary.proof, custom: custom.definition, vocabulary: vocabulary.note, legacy: await value("state", "novel") }; db.close(); return result;
  }); expect(evidence).toEqual({ version: 3, pdf: true, page: 2, dictionary: "preserved", custom: "My personal meaning", vocabulary: "Keep this", legacy: undefined });
  await page.reload(); await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  await page.goto("/"); await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 });
  await context.setOffline(true); await page.getByRole("button", { name: "Read My existing novel", exact: true }).click(); await expect(page.locator(".pdf-text-layer[data-reader-active]")).toContainText("Bingley");
});

test("English Gemini explanations work on known words, cache results, and handle limits", async ({ page, context }) => {
  const calls: unknown[] = [];
  await page.route("**/api/meaning", route => {
    const input = route.request().postDataJSON(); calls.push(input);
    return input.word === "acknowledged" ? route.fulfill({ status: 429, json: { error: "Gemini’s usage limit has been reached. Try later." } }) : route.fulfill({ json: { found: true, word: input.word, definition: "It means owning something. Example: The book is in her possession.", romanUrdu: "Kisi cheez ka maalik hona ya us ka aap ke paas hona.", source: "Cloudflare AI" } });
  });
  await page.goto("/"); await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 }); await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  let popup = await tapWord(page, "possession"); await expect(popup).toContainText("WordNet"); expect(calls).toHaveLength(0);
  await popup.getByRole("button", { name: "Ask AI", exact: true }).click(); await expect(popup).toContainText("Example: The book is in her possession."); await expect(popup).toContainText("SIMPLE ENGLISH · CLOUDFLARE");
  expect(calls).toEqual([{ word: "possession", purpose: "simple" }]); await page.screenshot({ path: "artifacts/gemini-word-help.png" }); await page.keyboard.press("Escape");
  popup = await tapWord(page, "acknowledged"); await popup.getByRole("button", { name: "Ask AI", exact: true }).click(); await expect(popup).toContainText("usage limit"); await expect(popup.getByRole("button", { name: "Ask AI", exact: true })).toBeEnabled(); await page.keyboard.press("Escape");
  await context.setOffline(true); await page.reload(); popup = await tapWord(page, "possession");
  await expect(popup.getByRole("button", { name: "Ask AI", exact: true })).toBeEnabled(); await popup.getByRole("button", { name: "Ask AI", exact: true }).click(); await expect(popup).toContainText("owning something");
  await popup.getByRole("button", { name: "Ask AI", exact: true }).click(); await expect(popup).toContainText("Example: The book is in her possession."); await page.keyboard.press("Escape");
  popup = await tapWord(page, "acknowledged"); await expect(popup.getByRole("button", { name: "Ask AI", exact: true })).toBeDisabled(); await expect(popup).toContainText("Go online to ask AI"); expect(calls).toHaveLength(2);
});
