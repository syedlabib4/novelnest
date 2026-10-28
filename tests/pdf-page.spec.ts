import { goToPage, waitForPdfLayout } from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

async function pageReady(page: Page, number: number) {
  await expect(page.locator(".pdf-page-stage[data-reader-active]")).toHaveAttribute("data-page", String(number));
  await expect(page.locator(".pdf-page-stage[data-reader-active]")).toHaveAttribute("data-rendered", "true");
  expect(await page.locator(".pdf-canvas[data-reader-active] canvas").evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
    let colored = 0; for (let i = 0; i < data.length; i += 40) if (Math.min(data[i], data[i + 1], data[i + 2]) < 200) colored++;
    return colored;
  })).toBeGreaterThan(50);
}
async function tapPdfWord(page: Page, word: string, ocr = false) {
  await waitForPdfLayout(page);
  const span = page.locator(`${ocr ? ".pdf-ocr-layer[data-reader-active]" : ".pdf-text-layer[data-reader-active]"} span`).filter({ hasText: word }).first();
  await span.scrollIntoViewIfNeeded();
  const point = await span.evaluate((element, word) => {
    const node = element.firstChild!, start = node.textContent!.indexOf(word), range = document.createRange();
    range.setStart(node, start); range.setEnd(node, start + word.length); const rect = range.getBoundingClientRect(); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, word); await page.mouse.click(point.x, point.y);
  await expect(page.getByRole("dialog", { name: `Meaning of ${word}`, exact: true })).toBeVisible();
}

test("image covers and genuine scans render, native PDF text selects and looks up, and OCR is explicit and cached", async ({ page, context }) => {
  test.setTimeout(180000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  const contextCalls: { text: string; type: string; word: string }[] = [];
  await page.route("**/api/context", route => { contextCalls.push(route.request().postDataJSON()); return route.fulfill({ json: { simpleEnglish: "A peaceful garden contains a lovely story.", romanUrdu: "Ek pur sukoon bagh mein ek khoobsurat kahani hai.", wordMeaning: "Here, garden is a place where plants grow." } }); });
  await page.goto("/"); await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 });
  const images = await page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 1200; canvas.height = 1600; const c = canvas.getContext("2d")!;
    c.fillStyle = "#205c76"; c.fillRect(0, 0, 1200, 1600); c.fillStyle = "white"; c.font = "bold 70px Arial"; c.fillText("A BOOK COVER", 120, 350); const cover = canvas.toDataURL();
    c.fillStyle = "white"; c.fillRect(0, 0, 1200, 1600); c.fillStyle = "black"; c.font = "48px Arial"; c.fillText("A quiet garden holds a beautiful story.", 100, 250); c.fillText("Every discovery begins with a word.", 100, 340);
    return { cover, scan: canvas.toDataURL() };
  });
  const mixed = await PDFDocument.create(); mixed.setTitle("Mixed pages regression");
  mixed.addPage([600, 800]).drawImage(await mixed.embedPng(images.cover), { x: 0, y: 0, width: 600, height: 800 });
  mixed.addPage([600, 800]).drawText("A quiet garden holds a beautiful story.", { x: 60, y: 650, size: 20 });
  mixed.addPage([600, 800]).drawImage(await mixed.embedPng(images.scan), { x: 0, y: 0, width: 600, height: 800 });
  let ocrRequests = 0; page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/ocr/")) ocrRequests++; });
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "mixed.pdf", mimeType: "application/pdf", buffer: Buffer.from(await mixed.save()) });
  await pageReady(page, 1); await expect(page.locator(".pdf-text-layer[data-reader-active] span")).toHaveCount(0); await expect(page.getByRole("button", { name: "Recognize text on this page" })).toBeVisible(); expect(ocrRequests).toBe(0);
  await page.screenshot({ path: "artifacts/pdf-image-cover.png" });
  await goToPage(page, 2); await pageReady(page, 2);
  await expect(page.locator(".pdf-text-layer[data-reader-active]")).toContainText("A quiet garden");
  await tapPdfWord(page, "garden"); await expect(page.getByRole("dialog")).toContainText("WordNet"); await page.keyboard.press("Escape");
  // A real mouse drag selects native PDF text; it must not open a dictionary.
  const span = page.locator(".pdf-text-layer[data-reader-active] span").filter({ hasText: "A quiet garden" }).first(); await span.scrollIntoViewIfNeeded(); const box = (await span.boundingBox())!;
  await page.mouse.move(box.x + 1, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 12 }); await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toContain("quiet garden"); await expect(page.getByRole("dialog")).toHaveCount(0); await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await page.screenshot({ path: "artifacts/pdf-text-page.png" });
  await goToPage(page, 3); await pageReady(page, 3); await expect(page.locator(".pdf-text-layer[data-reader-active] span")).toHaveCount(0); expect(ocrRequests).toBe(0);
  await page.getByRole("button", { name: "Recognize text on this page" }).click();
  await expect(page.locator(".pdf-ocr-layer[data-reader-active]")).toContainText("garden", { timeout: 90000 }); await tapPdfWord(page, "garden", true); await expect(page.getByRole("dialog")).toContainText("WordNet");
  await page.locator(".sentence-details>summary").click();
  await expect(page.locator(".context-quote")).toContainText("A quiet garden holds a beautiful story."); expect(contextCalls).toHaveLength(0);
  await page.getByRole("button", { name: "Explain this sentence", exact: true }).click(); await expect(page.getByRole("dialog")).toContainText("place where plants grow");
  expect(contextCalls).toHaveLength(1); expect(contextCalls[0].text).toBe("A quiet garden holds a beautiful story."); expect(contextCalls[0].word).toBe("garden"); await page.keyboard.press("Escape");
  expect(ocrRequests).toBeGreaterThan(0); await page.screenshot({ path: "artifacts/pdf-scanned-page-ocr.png" });
  await context.setOffline(true); await page.reload();
  await pageReady(page, 3); await expect(page.locator(".pdf-ocr-layer[data-reader-active]")).toContainText("garden"); await tapPdfWord(page, "garden", true); await page.locator(".sentence-details>summary").click(); await expect(page.getByRole("dialog")).toContainText("place where plants grow"); expect(contextCalls).toHaveLength(1); await page.keyboard.press("Escape");
  // Also accept a wholly image-only document; it must not be rejected at import.
  await context.setOffline(false);
  const scanned = await PDFDocument.create(); scanned.setTitle("A genuine scanned PDF"); scanned.addPage([600, 800]).drawImage(await scanned.embedPng(images.scan), { x: 0, y: 0, width: 600, height: 800 });
  await page.goBack();
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "scanned.pdf", mimeType: "application/pdf", buffer: Buffer.from(await scanned.save()) });
  await pageReady(page, 1); await expect(page.getByRole("button", { name: "Recognize text on this page" })).toBeVisible();
  expect(errors).toEqual([]);
});
