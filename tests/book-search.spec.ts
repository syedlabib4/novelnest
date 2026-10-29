import { test, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

test("search results jump to a page and highlight each matching word", async ({ page }) => {
  await page.route("**/api/books**", route => route.fulfill({ status: 503, json: { configured: false } }));
  await page.goto("/");
  const pdf = await PDFDocument.create();
  pdf.addPage([600, 800]).drawText("A quiet house.", { x: 60, y: 650, size: 20 });
  pdf.addPage([600, 800]).drawText("The garden is green. A garden of flowers.", { x: 60, y: 650, size: 20 });
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "search.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await expect(page.locator('.pdf-page-stage[data-rendered="true"]').first()).toBeVisible();
  await page.mouse.move(50, 100);
  await page.getByRole("button", { name: "Search this book", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search book text" }).fill("GARDEN");
  await page.getByRole("button", { name: /Page 2 The garden/ }).click();
  await expect(page.getByRole("dialog", { name: "Search this book", exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => Array.from(CSS.highlights.get("book-search") ?? []).map(range => range.toString()))).toEqual(["garden", "garden"]);
  await expect(page.locator('[data-book-page="2"]')).toBeInViewport();
});
