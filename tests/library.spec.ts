import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { tapWord, wordPoint } from "./helpers";

async function highlight(page: Page, first: string, last: string, color = "pink") {
  await page.getByRole("button", { name: "Highlight passage", exact: true }).click();
  let point = await wordPoint(page, first); await page.touchscreen.tap(point.x, point.y);
  point = await wordPoint(page, last); await page.touchscreen.tap(point.x, point.y);
  await expect(page.getByRole("status").filter({ hasText: "Passage selected" })).toBeVisible();
  await page.getByRole("button", { name: `${color} highlight`, exact: true }).click();
  await page.getByRole("button", { name: "Save highlight", exact: true }).click();
  await expect(page.locator(".highlight-bar")).toHaveCount(0);
}

test.describe("an offline personal library", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("books keep independent progress, bookmarks, and overlapping passage highlights offline", async ({ page, context }) => {
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    await page.goto("/"); await expect(page.getByRole("button", { name: "Ready for offline" })).toBeVisible({ timeout: 90000 });
    await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
    await page.getByRole("button", { name: "Next page" }).click();
    await page.getByRole("button", { name: "Bookmark page", exact: true }).click();
    await expect(page.getByRole("button", { name: "Remove page bookmark" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Previous", exact: true }).click();
    await highlight(page, "truth", "fortune");
    await expect(page.locator("mark.pink")).toContainText("universally acknowledged");
    let popup = await tapWord(page, "universally"); await expect(popup).toContainText("By everyone");
    await popup.getByRole("button", { name: "Save word", exact: true }).click(); await page.keyboard.press("Escape");
    // Reverse endpoints and overlapping ranges must survive independent removal.
    await highlight(page, "acknowledged", "universally", "green");
    await expect(page.locator("mark.green")).toContainText("universally acknowledged");
    await page.getByRole("button", { name: /Saved places/ }).click();
    let saved = page.getByRole("dialog", { name: "Your saved places" });
    await saved.getByRole("button", { name: /^Highlights/ }).click();
    await expect(saved.locator(".saved-passage")).toHaveCount(2);
    await saved.getByRole("button", { name: "Remove highlight on page 1" }).last().click();
    await expect(saved.locator(".saved-passage")).toHaveCount(1);
    await saved.getByRole("button").filter({ hasText: "Return to this passage" }).click();
    await expect(page.locator("mark.green")).toHaveCount(0); await expect(page.locator("mark.pink")).toContainText("universally acknowledged");
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
    await page.screenshot({ path: "artifacts/passage-highlight-mobile.png" });
    await page.getByRole("link", { name: "Back to library" }).click();
    const second = await PDFDocument.create(); second.setTitle("The Moonlit Garden");
    second.addPage().drawText("A quiet garden keeps a thousand stories.\nThe moon watches over the flowers.", { x: 40, y: 700, size: 14 });
    second.addPage().drawText("The stars shine above the garden.\nEvery flower holds a secret.", { x: 40, y: 700, size: 14 });
    await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "moonlight.pdf", mimeType: "application/pdf", buffer: Buffer.from(await second.save()) });
    await expect(page.locator(".reading-content")).toContainText("A quiet garden");
    await page.getByRole("button", { name: "Next page" }).click();
    await page.getByRole("button", { name: "Bookmark page", exact: true }).click();
    await page.getByRole("link", { name: "Back to library" }).click();
    await expect(page.locator(".shelf-book")).toHaveCount(2);
    await page.screenshot({ path: "artifacts/library-multiple-mobile.png", fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1050 }); await page.screenshot({ path: "artifacts/library-multiple-desktop.png", fullPage: true }); await page.setViewportSize({ width: 390, height: 844 });
    await context.setOffline(true);
    await page.getByRole("button", { name: "Read Pride and Prejudice", exact: true }).click();
    await expect(page.locator(".page-location>span")).toHaveText("1 / 3");
    await expect(page.locator("mark.pink")).toContainText("universally acknowledged");
    await page.reload(); await expect(page.locator("mark.pink")).toContainText("universally acknowledged");
    await page.getByRole("button", { name: /Saved places/ }).click(); saved = page.getByRole("dialog", { name: "Your saved places" });
    await expect(saved.locator(".saved-passage")).toHaveCount(1);
    await saved.getByRole("button").filter({ hasText: "Return to this page" }).click();
    await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
    await expect(page.getByRole("button", { name: "Remove page bookmark" })).toBeVisible();
    // Removing and re-adding a bookmark is saved, including when offline.
    await page.getByRole("button", { name: "Remove page bookmark" }).click();
    await expect(page.getByRole("button", { name: "Bookmark page", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Bookmark page", exact: true }).click();
    await page.getByRole("link", { name: "Back to library" }).click();
    await page.getByRole("button", { name: "Read The Moonlit Garden", exact: true }).click();
    await expect(page.locator(".page-location>span")).toHaveText("2 / 2"); await expect(page.locator(".reading-content")).toContainText("The stars shine");
    await expect(page.locator("mark")).toHaveCount(0);
    await page.getByRole("button", { name: /Saved places/ }).click(); saved = page.getByRole("dialog", { name: "Your saved places" });
    await expect(saved.locator(".saved-passage")).toHaveCount(1); await saved.getByRole("button", { name: /^Highlights/ }).click(); await expect(saved.locator(".saved-passage")).toHaveCount(0); await page.keyboard.press("Escape");
    await page.getByRole("link", { name: "Back to library" }).click();
    await page.getByRole("button", { name: "Remove Pride and Prejudice", exact: true }).click(); await page.getByRole("button", { name: "Keep book", exact: true }).click(); await expect(page.locator(".shelf-book")).toHaveCount(2);
    await page.getByRole("button", { name: "Remove Pride and Prejudice", exact: true }).click(); await page.getByRole("button", { name: "Remove book", exact: true }).click(); await expect(page.locator(".shelf-book")).toHaveCount(1);
    const counts = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("novelnest"); r.onsuccess = () => resolve(r.result); });
      const count = (store: string) => new Promise<number>(resolve => { const r = db.transaction(store).objectStore(store).count(); r.onsuccess = () => resolve(r.result); });
      const values = await Promise.all([count("books"), count("bookPages"), count("annotations"), count("vocabulary")]); db.close(); return values;
    }); expect(counts).toEqual([1, 2, 1, 1]);
    await page.getByRole("button", { name: "Remove The Moonlit Garden", exact: true }).click(); await page.getByRole("button", { name: "Remove book", exact: true }).click();
    await expect(page.getByRole("heading", { name: "A space for your next favorite." })).toBeVisible();
    expect(errors).toEqual([]);
  });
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
  await page.goto("/reader/"); await expect(page.locator(".reading-content")).toContainText("continues on page 2"); await expect(page.locator("html")).toHaveAttribute("data-theme", "pink");
  const evidence = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("novelnest"); r.onsuccess = () => resolve(r.result); });
    const value = (store: string, key: string) => new Promise<any>(resolve => { const r = db.transaction(store).objectStore(store).get(key); r.onsuccess = () => resolve(r.result); });
    const book = await value("books", "legacy-book"), dictionary = await value("dictionary", "migration-proof"), custom = await value("custom", "quiet"), vocabulary = await value("vocabulary", "quiet");
    const result = { version: db.version, pdf: book.pdf instanceof Blob && book.pdf.size > 100, page: book.currentPage, dictionary: dictionary.proof, custom: custom.definition, vocabulary: vocabulary.note, legacy: await value("state", "novel") }; db.close(); return result;
  }); expect(evidence).toEqual({ version: 2, pdf: true, page: 2, dictionary: "preserved", custom: "My personal meaning", vocabulary: "Keep this", legacy: undefined });
  await page.getByRole("button", { name: "Bookmark page", exact: true }).click(); await page.reload(); await expect(page.getByRole("button", { name: "Remove page bookmark" })).toBeVisible();
  await page.getByRole("link", { name: "Back to library" }).click(); await expect(page.getByRole("button", { name: "Ready for offline" })).toBeVisible({ timeout: 90000 });
  await context.setOffline(true); await page.getByRole("button", { name: "Read My existing novel", exact: true }).click(); await expect(page.locator(".reading-content")).toContainText("continues on page 2");
});

test("Gemini explanation and Roman Urdu buttons work on known words, share a cached result, and handle limits", async ({ page, context }) => {
  const calls: unknown[] = [];
  await page.route("**/api/meaning", route => {
    const input = route.request().postDataJSON(); calls.push(input);
    return input.word === "acknowledged" ? route.fulfill({ status: 429, json: { error: "Gemini’s usage limit has been reached. Try later." } }) : route.fulfill({ json: { found: true, word: input.word, definition: "It means owning something. Example: The book is in her possession.", romanUrdu: "Kisi cheez ka maalik hona ya us ka aap ke paas hona.", source: "Gemini AI" } });
  });
  await page.goto("/"); await expect(page.getByRole("button", { name: "Ready for offline" })).toBeVisible({ timeout: 90000 }); await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  let popup = await tapWord(page, "possession"); await expect(popup).toContainText("WordNet"); expect(calls).toHaveLength(0);
  await popup.getByRole("button", { name: "Explain with Gemini", exact: true }).click(); await expect(popup).toContainText("Example: The book is in her possession.");
  await popup.getByRole("button", { name: "Translate to Roman Urdu", exact: true }).click(); await expect(popup.getByText("Kisi cheez ka maalik hona ya us ka aap ke paas hona.", { exact: true })).toBeVisible();
  expect(calls).toEqual([{ word: "possession", purpose: "simple" }]); await page.screenshot({ path: "artifacts/gemini-word-help.png" }); await page.keyboard.press("Escape");
  popup = await tapWord(page, "acknowledged"); await popup.getByRole("button", { name: "Explain with Gemini", exact: true }).click(); await expect(popup).toContainText("usage limit"); await expect(popup.getByRole("button", { name: "Explain with Gemini", exact: true })).toBeEnabled(); await page.keyboard.press("Escape");
  await context.setOffline(true); await page.reload(); popup = await tapWord(page, "possession");
  await expect(popup.getByRole("button", { name: "Translate to Roman Urdu", exact: true })).toBeEnabled(); await popup.getByRole("button", { name: "Translate to Roman Urdu", exact: true }).click(); await expect(popup).toContainText("Kisi cheez ka maalik");
  await popup.getByRole("button", { name: "Explain with Gemini", exact: true }).click(); await expect(popup).toContainText("Example: The book is in her possession."); await page.keyboard.press("Escape");
  popup = await tapWord(page, "acknowledged"); await expect(popup.getByRole("button", { name: "Explain with Gemini", exact: true })).toBeDisabled(); await expect(popup).toContainText("Go online to ask Gemini"); expect(calls).toHaveLength(2);
});
