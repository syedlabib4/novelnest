import { goToPage, waitForPdfLayout } from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { tapWord } from "./helpers";

async function fixture(page: Page) {
  await page.goto("/"); await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 });
  const pdf = await PDFDocument.create(); pdf.setTitle("Context regression");
  const first = pdf.addPage([600, 800]);
  first.drawText("Dr. Reed rested on the bank", { x: 60, y: 680, size: 19 });
  first.drawText("beside the river. The water moved slowly.", { x: 60, y: 656, size: 19 });
  first.drawText("An unrelated private paragraph stays local.", { x: 60, y: 550, size: 19 });
  const second = pdf.addPage([600, 800]);
  second.drawText("The bank approved a loan.", { x: 60, y: 680, size: 19 });
  second.drawText("A family could buy a home.", { x: 60, y: 656, size: 19 });
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "context.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await expect(page.locator('.pdf-page-stage[data-reader-active][data-rendered="true"]')).toBeVisible();
}

async function nativeWord(page: Page, word: string) {
  await waitForPdfLayout(page);
  const span = page.locator(".pdf-text-layer[data-reader-active] span").filter({ hasText: word }).first();
  await span.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const point = await span.evaluate((el, word) => {
    const node = el.firstChild!, start = node.textContent!.indexOf(word), range = document.createRange(); range.setStart(node, start); range.setEnd(node, start + word.length);
    const r = range.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, word);
  await page.mouse.click(point.x, point.y);
  return page.getByRole("dialog", { name: `Meaning of ${word}`, exact: true });
}

test("native and reflow context distinguish word senses, send only excerpts and remain cached offline", async ({ page, context }) => {
  const calls: Record<string, string>[] = [], errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("**/api/context", async route => {
    const input = route.request().postDataJSON(); calls.push(input);
    await new Promise(resolve => setTimeout(resolve, 180));
    await route.fulfill({ json: { simpleEnglish: input.text.includes("loan") ? "The company agreed to lend money." : "Dr. Reed relaxed beside a river.", romanUrdu: "Doctor Reed darya ke kinare aaram kar raha tha.", wordMeaning: input.text.includes("loan") ? "Here, bank is a company that lends money." : "Here, bank means the ground beside a river." } });
  });
  await fixture(page);
  let popup = await nativeWord(page, "bank");
  await expect(popup.getByRole("heading", { name: "Word Meaning", exact: true })).toBeVisible();
  await popup.locator(".sentence-details>summary").click();
  const section = popup.getByRole("region", { name: "Meaning in This Sentence", exact: true });
  await expect(section.locator("blockquote")).toHaveText("Dr. Reed rested on the bank beside the river.");
  expect(calls).toHaveLength(0);
  await section.getByRole("button", { name: "Explain this sentence", exact: true }).click();
  await expect(section.getByRole("status")).toContainText("Finding a little clarity");
  await expect(section).toContainText("ground beside a river");
  expect(calls).toEqual([{ text: "Dr. Reed rested on the bank beside the river.", word: "bank", type: "sentence", language: "en+ur-Latn" }]);
  await section.getByRole("button", { name: "Explain Paragraph", exact: true }).click();
  await expect(section.locator("blockquote")).toContainText("The water moved slowly.");
  await section.getByRole("button", { name: "Explain this paragraph", exact: true }).click();
  await expect(section).toContainText("saved on this device");
  expect(calls[1]).toEqual({ text: "Dr. Reed rested on the bank beside the river. The water moved slowly.", word: "", type: "paragraph", language: "en+ur-Latn" });
  expect(JSON.stringify(calls)).not.toContain("private paragraph");
  await page.keyboard.press("Escape");
  await context.setOffline(true);
  popup = await tapWord(page, "bank");
  await popup.locator(".sentence-details>summary").click();
  await expect(popup.getByRole("region", { name: "Meaning in This Sentence" })).toContainText("ground beside a river"); expect(calls).toHaveLength(2);
  await page.keyboard.press("Escape"); await context.setOffline(false);
  await goToPage(page, 2);
  await expect(page.locator('.pdf-page-stage[data-reader-active][data-page="2"][data-rendered="true"]')).toBeVisible();
  popup = await nativeWord(page, "bank");
  await popup.locator(".sentence-details>summary").click();
  await popup.getByRole("button", { name: "Explain this sentence", exact: true }).click(); await expect(popup).toContainText("company that lends money");
  expect(calls[2].text).toBe("The bank approved a loan.");
  await page.keyboard.press("Escape"); await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.pdf-page-stage[data-reader-active][data-rendered="true"]')).toBeVisible(); popup = await nativeWord(page, "bank");
  await popup.locator(".sentence-details>summary").click();
  await expect(popup).toContainText("company that lends money");
  const box = await popup.boundingBox(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(390); expect(box!.y + box!.height).toBeLessThanOrEqual(844);
  await page.screenshot({ path: "artifacts/context-mobile.png" });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Reading settings", exact: true }).click(); await page.getByLabel("Look up a word").fill("garden"); await page.getByRole("button", { name: "Find meaning", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Meaning of garden", exact: true })).toContainText("Typed dictionary lookups have no sentence context");
  expect(calls).toHaveLength(3); expect(errors).toEqual([]);
});

test("two selected lines have an explicit summary action and survive offline reopening", async ({ page, context }) => {
  const calls: Record<string, string>[] = [];
  await page.route("**/api/context", route => { calls.push(route.request().postDataJSON()); return route.fulfill({ json: { simpleEnglish: "A doctor rests by a slow river.", romanUrdu: "Ek doctor aahista behte darya ke paas aaram karta hai.", wordMeaning: "" } }); });
  await fixture(page);
  const select = async () => {
    await page.locator(".pdf-text-layer[data-reader-active]").evaluate(root => {
      const spans = Array.from(root.querySelectorAll("span[data-context-start]"));
      const start = spans.find(span => span.textContent!.includes("Dr. Reed"))!.firstChild!, end = spans.find(span => span.textContent!.includes("moved slowly"))!.firstChild!;
      const range = document.createRange(); range.setStart(start, 0); range.setEnd(end, end.textContent!.length);
      const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    });
    await page.getByRole("toolbar", { name: "Selected text actions" }).getByRole("button", { name: "Explain this sentence", exact: true }).click();
    return page.getByRole("dialog", { name: "Explain this sentence", exact: true });
  };
  let dialog = await select();
  await expect(dialog).toContainText("A doctor rests by a slow river.");
  expect(calls).toEqual([{ text: "Dr. Reed rested on the bank beside the river. The water moved slowly.", type: "selection", word: "", language: "en+ur-Latn" }]);
  await page.keyboard.press("Escape"); await context.setOffline(true); dialog = await select();
  await expect(dialog).toContainText("A doctor rests by a slow river"); expect(calls).toHaveLength(1);
  await dialog.getByRole("button", { name: "Close dialog" }).click(); await expect(dialog).not.toBeVisible();
});

test("missing configuration, limits and offline uncached context preserve dictionary lookup", async ({ page, context }) => {
  let count = 0;
  await page.route("**/api/context", route => { count++; return route.fulfill({ status: count === 1 ? 503 : 429, json: { error: count === 1 ? "Contextual explanations aren’t configured on this server yet. Ordinary dictionary lookup still works." : "Gemini’s usage limit has been reached. Try again later." } }); });
  await fixture(page);
  let popup = await nativeWord(page, "bank"); await popup.locator(".sentence-details>summary").click(); await popup.getByRole("button", { name: "Explain this sentence", exact: true }).click();
  await expect(popup).toContainText("aren’t configured"); await expect(popup.locator(".word-meaning-section")).toContainText("WordNet");
  await popup.getByRole("button", { name: "Explain this sentence", exact: true }).click(); await expect(popup).toContainText("usage limit"); await expect(popup.getByRole("button", { name: "Explain this sentence", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape"); await context.setOffline(true); popup = await nativeWord(page, "bank"); await popup.locator(".sentence-details>summary").click();
  await expect(popup).toContainText("You’re offline."); await expect(popup.locator(".word-meaning-section")).toContainText("WordNet"); expect(count).toBe(2);
});
