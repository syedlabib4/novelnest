import { test, expect, type Page, type CDPSession } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

async function wordRect(page: Page, word: string, root = ".pdf-text-layer") {
  return page.locator(root).evaluate((el, word) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const start = node.textContent!.indexOf(word); if (start < 0) continue;
      const range = document.createRange(); range.setStart(node, start); range.setEnd(node, start + word.length);
      const rect = range.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    }
    throw new Error(`Missing fixture word: ${word}`);
  }, word);
}
async function holdWord(page: Page, session: CDPSession, word: string, root?: string) {
  const r = await wordRect(page, word, root);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }] });
  await page.waitForTimeout(650);
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.getByRole("button", { name: "Drag selection start", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Drag selection end", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
async function dragHandle(page: Page, session: CDPSession, edge: "start" | "end", word: string, root?: string) {
  const handle = page.getByRole("button", { name: `Drag selection ${edge}`, exact: true });
  const grip = await handle.evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, anchorX: parseFloat((el as HTMLElement).style.left), anchorY: parseFloat((el as HTMLElement).style.top) }; });
  const target = await wordRect(page, word, root);
  const x = target.x + (edge === "start" ? 1 : target.width - 1) + grip.x - grip.anchorX;
  const y = target.y + target.height / 2 + grip.y - grip.anchorY + 2;
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: grip.x, y: grip.y }] });
  for (let i = 1; i <= 12; i++) {
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: grip.x + (x - grip.x) * i / 12, y: grip.y + (y - grip.y) * i / 12 }] });
    await page.waitForTimeout(20);
  }
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.getByRole("toolbar", { name: "Selected text actions" })).toBeVisible();
}

test("every touch hold exposes independent grips that extend both ends across PDF lines, copy, and explain offline", async ({ page, context }) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  const requests: { text: string }[] = [];
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("**/api/context", route => { requests.push(route.request().postDataJSON()); return route.fulfill({ json: { simpleEnglish: "A quiet garden has flowers and stories.", romanUrdu: "Ek pur sukoon bagh mein phool aur kahaniyan hain.", wordMeaning: "" } }); });
  await page.goto("/"); await expect(page.getByRole("button", { name: "Ready for offline" })).toBeVisible({ timeout: 90000 });
  const pdf = await PDFDocument.create(), sheet = pdf.addPage([600, 800]);
  sheet.drawText("A quiet garden holds a story.", { x: 60, y: 650, size: 20 });
  sheet.drawText("Many flowers grow beside it.", { x: 60, y: 615, size: 20 });
  sheet.drawText("The moon watches from above.", { x: 60, y: 580, size: 20 });
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "drag-grips.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await expect(page.locator('.pdf-page-stage[data-rendered="true"]')).toBeVisible();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(page.locator('.pdf-page-stage[data-rendered="true"]')).toBeVisible();
  await page.locator(".pdf-page-stage").evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
  const session = await context.newCDPSession(page);
  // Native OS grips are absent in desktop Chrome touch emulation. The reader
  // must still provide both working grips on every hold, including tiny words.
  for (const word of ["garden", "quiet", "it."]) {
    await holdWord(page, session, word);
    const start = await page.getByRole("button", { name: "Drag selection start" }).boundingBox(), end = await page.getByRole("button", { name: "Drag selection end" }).boundingBox();
    expect(start!.x + start!.width).toBeLessThanOrEqual(end!.x + 1);
    await page.getByRole("button", { name: "Dismiss selection" }).click();
    await expect(page.locator(".reader-selection-handle")).toHaveCount(0);
  }
  await holdWord(page, session, "garden");
  // The native context menu cannot replace the reader's touch grips.
  expect(await page.locator(".pdf-text-layer").evaluate(el => !el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })))).toBe(true);
  await dragHandle(page, session, "end", "it.");
  await dragHandle(page, session, "start", "A quiet");
  const toolbar = page.getByRole("toolbar", { name: "Selected text actions" });
  await expect(toolbar).toContainText("11 words selected");
  await toolbar.getByRole("button", { name: "Copy", exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("A quiet garden holds a story. Many flowers grow beside it.");
  await page.screenshot({ path: "artifacts/selection-grips-phone.png" });
  await toolbar.getByRole("button", { name: "Explain this sentence", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Explain this sentence", exact: true })).toContainText("quiet garden has flowers");
  expect(requests[0].text).toBe("A quiet garden holds a story. Many flowers grow beside it.");
  await page.keyboard.press("Escape"); await expect(page.locator(".reader-selection-handle")).toHaveCount(0);
  await context.setOffline(true); await page.reload(); await expect(page.locator('.pdf-page-stage[data-rendered="true"]')).toBeVisible();
  await page.locator(".pdf-page-stage").evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await holdWord(page, session, "garden"); await dragHandle(page, session, "end", "it."); await dragHandle(page, session, "start", "A quiet");
  await toolbar.getByRole("button", { name: "Explain this sentence", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Explain this sentence", exact: true })).toContainText("quiet garden has flowers"); expect(requests).toHaveLength(1);
  await page.keyboard.press("Escape");
  // The optional reflowed text uses the same handles and selection actions.
  await page.locator(".reading-transcript>summary").click(); await page.locator(".reading-content").evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await holdWord(page, session, "garden", ".reading-content"); await dragHandle(page, session, "end", "it.", ".reading-content");
  await toolbar.getByRole("button", { name: "Copy", exact: true }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("garden holds a story.");
  await page.getByRole("button", { name: "Dismiss selection" }).click();
  // A short tap still opens the dictionary and leaves no handles behind.
  const r = await wordRect(page, "garden", ".reading-content"); await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
  await expect(page.getByRole("dialog", { name: "Meaning of garden", exact: true })).toBeVisible(); await expect(page.locator(".reader-selection-handle")).toHaveCount(0);
  await session.detach(); expect(errors).toEqual([]);
});

test.describe("tablet layouts", () => {
  test.use({ viewport: { width: 800, height: 1280 }, deviceScaleFactor: 2 });
  test("real OCR, draggable recognized words, portrait and landscape layouts, and cached offline lookup work", async ({ page, context }) => {
    test.setTimeout(180000);
    const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/"); await expect(page.getByRole("button", { name: "Ready for offline" })).toBeVisible({ timeout: 90000 });
    const image = await page.evaluate(() => {
      const canvas = document.createElement("canvas"); canvas.width = 1200; canvas.height = 1600;
      const c = canvas.getContext("2d")!; c.fillStyle = "white"; c.fillRect(0, 0, 1200, 1600); c.fillStyle = "black"; c.font = "48px Arial";
      c.fillText("A quiet garden holds a beautiful story.", 100, 250); c.fillText("Every discovery begins with a word.", 100, 340); return canvas.toDataURL();
    });
    const pdf = await PDFDocument.create(); pdf.addPage([600, 800]).drawImage(await pdf.embedPng(image), { x: 0, y: 0, width: 600, height: 800 });
    await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "tablet-ocr.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
    await expect(page.locator('.pdf-page-stage[data-rendered="true"]')).toBeVisible();
    await page.getByRole("button", { name: "Recognize text on this page" }).click();
    await expect(page.locator(".pdf-ocr-layer")).toContainText("garden", { timeout: 90000 });
    const session = await context.newCDPSession(page);
    for (const viewport of [{ width: 800, height: 1280 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(viewport); await expect(page.locator('.pdf-page-stage[data-rendered="true"]')).toBeVisible();
      await page.locator(".pdf-page-stage").evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
      await holdWord(page, session, "garden", ".pdf-ocr-layer"); await dragHandle(page, session, "end", "word", ".pdf-ocr-layer");
      await page.getByRole("toolbar").getByRole("button", { name: "Copy", exact: true }).click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Every discovery begins with a word");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      await page.getByRole("button", { name: "Dismiss selection" }).click();
    }
    await context.setOffline(true); await page.reload(); await expect(page.locator('.pdf-page-stage[data-rendered="true"]')).toBeVisible(); await expect(page.locator(".pdf-ocr-layer")).toContainText("garden");
    const r = await wordRect(page, "garden", ".pdf-ocr-layer"); await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
    await expect(page.getByRole("dialog", { name: "Meaning of garden", exact: true })).toContainText("WordNet");
    await session.detach(); expect(errors).toEqual([]);
  });
});
