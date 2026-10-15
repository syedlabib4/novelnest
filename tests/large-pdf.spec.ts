import { test, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import path from "node:path";

test("a PDF beyond the former 1,500-page limit imports, opens its last page offline, and can be cancelled safely", async ({ page, context }) => {
  test.setTimeout(180000);
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await page.goto("/"); await expect(page.getByRole("button", { name: "Ready for offline" })).toBeVisible({ timeout: 90000 });
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await page.getByRole("button", { name: "Next page" }).click();
  await page.getByRole("link", { name: "Back to library" }).click();
  const pdf = await PDFDocument.create(); pdf.setTitle("A Very Long Story");
  for (let i = 1; i <= 1501; i++) {
    const sheet = pdf.addPage();
    if (i === 1) sheet.drawText("A quiet beginning for a very long story.", { x: 40, y: 700, size: 14 });
    if (i === 1501) sheet.drawText("The final chapter ends with a beautiful discovery.", { x: 40, y: 700, size: 14 });
  }
  const file = { name: "long-story.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) };
  await page.getByLabel("Choose a novel PDF").setInputFiles(file);
  await expect(page.locator(".reading-content")).toContainText("A quiet beginning", { timeout: 90000 });
  await expect(page.locator(".page-location>span")).toHaveText("1 / 1501");
  await page.getByRole("button", { name: "Go to page" }).click(); await page.getByRole("spinbutton").fill("1501"); await page.getByRole("button", { name: "Go", exact: true }).click();
  await expect(page.locator(".reading-content")).toContainText("beautiful discovery");
  await page.getByRole("button", { name: "Bookmark page", exact: true }).click();
  await context.setOffline(true); await page.reload();
  await expect(page.locator(".page-location>span")).toHaveText("1501 / 1501"); await expect(page.locator(".reading-content")).toContainText("beautiful discovery"); await expect(page.getByRole("button", { name: "Remove page bookmark" })).toBeVisible();
  await page.getByRole("link", { name: "Back to library" }).click(); await expect(page.locator(".shelf-book")).toHaveCount(2);
  await page.getByRole("button", { name: "Read Pride and Prejudice", exact: true }).click(); await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  await page.getByRole("link", { name: "Back to library" }).click();
  await page.getByLabel("Choose a novel PDF").setInputFiles({ ...file, name: "cancelled-long-story.pdf" });
  await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0); await expect(page.locator(".shelf-book")).toHaveCount(2);
  await page.reload(); await expect(page.locator(".shelf-book")).toHaveCount(2);
  expect(errors).toEqual([]);
});
