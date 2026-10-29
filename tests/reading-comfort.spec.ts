import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

async function openFixture(page: Page) {
  await page.route("**/api/books**", route => route.fulfill({ status: 503, json: { configured: false } }));
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 });
  const pdf = await PDFDocument.create(), sheet = pdf.addPage([600, 800]);
  sheet.drawText("A quieter reading corner", { x: 60, y: 680, size: 23 });
  sheet.drawText("The story fills the page. The controls rest while you read.", { x: 60, y: 630, size: 12 });
  sheet.drawText("Move the mouse to bring them back whenever you need them.", { x: 60, y: 606, size: 12 });
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "reading-comfort.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await expect(page.locator('.pdf-page-stage[data-rendered="true"]')).toBeVisible();
}

test("controls fade, wake for input, stay usable in dialogs and chat; PDF colours persist without changing width", async ({ page }) => {
  await openFixture(page);
  const layout = page.locator(".reader-layout"), settings = page.getByRole("button", { name: "Reading settings", exact: true });
  const ask = page.getByRole("button", { name: "Open book chat", exact: true });
  const counter = page.getByRole("button", { name: "Go to page", exact: true });
  await page.mouse.move(30, 300);
  await expect(layout).toHaveClass(/reader-controls-hidden/, { timeout: 6000 });
  for (const control of [settings, ask, counter]) { await expect(control).toHaveCSS("pointer-events", "none"); }
  await expect(page.locator(".reader-header")).toHaveCSS("opacity", "0");
  await expect(ask).toHaveCSS("opacity", "0");
  await page.mouse.move(40, 310); await expect(ask).toHaveCSS("opacity", "1");
  const width = (await page.locator(".pdf-page-stage").boundingBox())!.width;
  await settings.click();
  const dialog = page.getByRole("dialog", { name: "Make yourself comfortable", exact: true });
  await expect(dialog.getByText("Reading theme", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("group", { name: "PDF page colour" }).getByRole("button")).toHaveCount(3);
  await page.mouse.move(30, 300); await page.waitForTimeout(3300);
  await expect(layout).not.toHaveClass(/reader-controls-hidden/);
  await dialog.getByRole("button", { name: "Warm ivory", exact: true }).click();
  await expect(layout).toHaveAttribute("data-pdf-color", "ivory");
  await expect(page.locator(".pdf-canvas")).toHaveCSS("filter", "brightness(0.92) sepia(0.25) saturate(0.85)");
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.mouse.move(30, 300);
  await expect(layout).toHaveClass(/reader-controls-hidden/, { timeout: 6000 });
  await page.screenshot({ path: "artifacts/reading-ivory-preview.png" });
  expect((await page.locator(".pdf-page-stage").boundingBox())!.width).toBe(width);
  await page.keyboard.press("Tab"); await expect(layout).not.toHaveClass(/reader-controls-hidden/);
  await page.mouse.move(40, 310); await settings.click();
  await dialog.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator(".pdf-canvas")).toHaveCSS("filter", "invert(1) hue-rotate(180deg)");
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await page.reload(); await expect(page.locator('.pdf-page-stage[data-rendered="true"]')).toBeVisible();
  await expect(layout).toHaveAttribute("data-pdf-color", "grey");
  await page.mouse.move(30, 300); await expect(layout).toHaveClass(/reader-controls-hidden/, { timeout: 6000 });
  await page.screenshot({ path: "artifacts/reading-grey-preview.png" });
  await page.mouse.move(40, 310); await ask.click();
  await page.mouse.move(30, 300); await page.waitForTimeout(3300);
  await expect(page.getByRole("complementary", { name: "Book companion" })).toBeVisible();
  await expect(layout).not.toHaveClass(/reader-controls-hidden/);
  await page.getByRole("button", { name: "Close book chat panel", exact: true }).click();
  await settings.click(); await dialog.getByRole("button", { name: "Original white", exact: true }).click();
  await expect(page.locator(".pdf-canvas")).toHaveCSS("filter", "none");
});

test.describe("touch controls", () => {
  test.use({ viewport: { width: 800, height: 1000 }, hasTouch: true, isMobile: true });
  test("a tap on the page reveals idle controls without intercepting the PDF", async ({ page }) => {
    await openFixture(page);
    await expect(page.locator(".reader-layout")).toHaveClass(/reader-controls-hidden/, { timeout: 6000 });
    await page.touchscreen.tap(20, 500);
    await expect(page.locator(".reader-layout")).not.toHaveClass(/reader-controls-hidden/);
    await page.getByRole("button", { name: "Reading settings", exact: true }).tap();
    await expect(page.getByLabel("PDF page colour", { exact: true })).toBeVisible();
  });
});
