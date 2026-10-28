import { test, expect } from "@playwright/test";
import path from "node:path";
test("minimal reader controls retain settings and zoom without an opaque header or footer", async ({ page }) => {
  await page.route("**/api/books**", route => route.fulfill({ status: 503, json: { configured: false } }));
  await page.goto("/"); await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page.locator('[data-book-page="1"] .pdf-page-stage')).toHaveAttribute("data-rendered", "true");
  await expect(page.locator(".reader-header")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.locator(".reader-footer")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const before = (await page.locator(".reading-paper").boundingBox())!.width;
  await page.getByRole("button", { name: "Reading settings" }).click();
  await page.getByRole("button", { name: "Nightfall", exact: true }).click(); await page.keyboard.press("Escape");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reset PDF zoom" })).toHaveText("125%");
  expect((await page.locator(".reading-paper").boundingBox())!.width).toBe(before);
  await expect(page.getByRole("button", { name: "Enter focus mode" })).toHaveCount(0);
});
