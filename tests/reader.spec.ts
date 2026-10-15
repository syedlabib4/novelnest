import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { readFile } from "node:fs/promises";
import path from "node:path";

async function tapWord(page: Page, word: string) {
  const paragraph = page.locator(".reading-content p").filter({ hasText: word }).first();
  await paragraph.scrollIntoViewIfNeeded();
  const point = await paragraph.evaluate((el, target) => {
    const node = el.firstChild!; const start = node.textContent!.indexOf(target);
    const range = document.createRange(); range.setStart(node, start); range.setEnd(node, start + target.length);
    const rect = range.getClientRects()[0]; return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, word);
  await page.mouse.click(point.x, point.y);
  return page.getByRole("dialog", { name: `Meaning of ${word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")}`, exact: true });
}

test("a PDF, word meanings, custom vocabulary, progress, and offline reopening work together", async ({ page, context }) => {
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "My library." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ready for offline" })).toBeVisible({ timeout: 90000 });
  await page.screenshot({ path: "artifacts/library-desktop.png", fullPage: true });
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page).toHaveURL(/\/reader\/$/);
  await expect(page.locator(".reading-content")).toContainText("universally acknowledged");
  let popup = await tapWord(page, "universally");
  await expect(popup).toContainText("By everyone or in all cases.");
  await expect(popup).toContainText("ROMAN URDU");
  const anchorBounds = await page.locator(".reading-content p").first().boundingBox();
  const popupBounds = await popup.boundingBox();
  expect(popupBounds!.x).toBeGreaterThanOrEqual(0); expect(popupBounds!.x + popupBounds!.width).toBeLessThanOrEqual(1440);
  expect(popupBounds!.y).toBeLessThan(anchorBounds!.y + anchorBounds!.height);
  await popup.getByRole("button", { name: "Save word", exact: true }).click();
  await expect(popup.getByRole("button", { name: "Word saved" })).toBeDisabled();
  await page.screenshot({ path: "artifacts/reader-definition.png", fullPage: false });
  await page.keyboard.press("Escape"); await expect(popup).not.toBeVisible();
  popup = await tapWord(page, "universally"); await expect(popup).toContainText("By everyone"); await page.keyboard.press("Escape");
  popup = await tapWord(page, "acknowledged,"); await expect(popup.getByRole("heading")).toHaveText("acknowledged"); await page.keyboard.press("Escape");
  // A word outside the curated examples confirms the full dataset was imported.
  popup = await tapWord(page, "possession"); await expect(popup).toContainText("Webster’s dictionary"); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Reading settings" }).click();
  await page.getByRole("button", { name: "Nightfall" }).click();
  await page.getByLabel("Text size").fill("24");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".reading-content")).toHaveCSS("font-size", "24px");
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  await page.reload(); await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // No network is available for the remaining reading, lookup, and route changes.
  await context.setOffline(true); await page.reload();
  await expect(page.locator(".reading-content")).toContainText("Michaelmas");
  await page.getByLabel("Look up a word").fill("quizzlenestword"); await page.getByRole("button", { name: "Find meaning" }).click();
  popup = page.getByRole("dialog", { name: "Meaning of quizzlenestword" });
  await expect(popup).toContainText("Meaning not available offline");
  await popup.getByRole("button", { name: "Add your meaning" }).click();
  await page.getByLabel("English definition").fill("A made-up word for a cozy reading corner.");
  await page.getByLabel("Roman Urdu meaning").fill("Parhne ka pur-sukoon kona.");
  await page.getByLabel("Personal note").fill("My first custom entry.");
  await page.getByRole("button", { name: "Save meaning & word" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Find meaning" }).click();
  popup = page.getByRole("dialog", { name: "Meaning of quizzlenestword" });
  await expect(popup).toContainText("Parhne ka pur-sukoon kona.");
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Open vocabulary" }).click();
  await expect(page.getByRole("heading", { name: "quizzlenestword", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit quizzlenestword" }).click();
  await page.getByLabel("Personal note").fill("Edited offline."); await page.getByRole("button", { name: "Save meaning & word" }).click();
  await expect(page.getByText("Edited offline.", { exact: true })).toBeVisible();
  await page.getByLabel("Search vocabulary").fill("universally"); await expect(page.locator(".word-card")).toHaveCount(1);
  await page.getByLabel("Search vocabulary").fill("");
  const downloadEvent = page.waitForEvent("download"); await page.getByRole("button", { name: "Export JSON" }).click();
  const download = await downloadEvent; const file = await download.path(); const exported = JSON.parse(await readFile(file!, "utf8")); expect(exported.words).toHaveLength(2);
  await page.locator(".sidebar").getByRole("link", { name: "My library" }).click();
  await expect(page.getByRole("button", { name: "Reading offline" })).toBeVisible();
  await page.getByRole("link", { name: "Continue reading" }).click();
  await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  await context.setOffline(false);
  // Corrupted and scanned replacements leave the existing novel untouched.
  await page.getByRole("link", { name: "Back to library" }).click();
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 broken") });
  await page.getByRole("button", { name: "Replace novel", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "We couldn’t open that novel" })).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.locator(".book-details").getByRole("heading", { name: "Pride and Prejudice", exact: true })).toBeVisible();
  const scan = await PDFDocument.create(); scan.addPage();
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from(await scan.save()) });
  await page.getByRole("button", { name: "Replace novel", exact: true }).last().click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("scanned PDF"); await page.getByRole("button", { name: "Close dialog" }).click();
  await page.locator(".sidebar").getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Clear all local data" }).click(); await page.getByRole("button", { name: "Clear all data", exact: true }).click();
  await expect(page.getByRole("heading", { name: "A space for your next favorite." })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(errors).toEqual([]);
});

test.describe("a phone reading corner", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  test("mobile layout and an edge-positioned definition stay within the screen", async ({ page }) => {
    await page.goto("/"); await expect(page.getByRole("button", { name: "Ready for offline" })).toBeVisible({ timeout:90000 });
    await expect(page.getByRole("button", { name: "Upload your novel", exact:true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.screenshot({ path:"artifacts/library-mobile.png", fullPage:true });
    await page.getByRole("button", { name:"Try a little reading first" }).click();
    await expect(page.locator(".reading-content")).toContainText("universally acknowledged");
    const popup=await tapWord(page,"universally"); await expect(popup).toContainText("By everyone");
    const bounds=await popup.boundingBox(); expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(390);expect(bounds!.y).toBeGreaterThanOrEqual(0);expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(844);
    await page.screenshot({path:"artifacts/reader-mobile.png",fullPage:false});
    await page.keyboard.press("Escape");
    await page.getByRole("button",{name:"Reading settings"}).click();await page.getByRole("button",{name:"Warm paper"}).click();await page.getByRole("button",{name:"Close dialog"}).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme","sepia");
    await page.getByRole("button",{name:"Go to page"}).click();await page.getByRole("spinbutton").fill("3");await page.getByRole("button",{name:"Go",exact:true}).click();
    await expect(page.locator(".page-location>span")).toHaveText("3 / 3");await expect(page.getByRole("button",{name:"Next page"})).toBeDisabled();
  });
});
