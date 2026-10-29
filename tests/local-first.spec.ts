import { test, expect } from "@playwright/test";
import path from "node:path";

test("PDF opens locally while a cloud upload is still pending", async ({ page }) => {
  let started = false, release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/books**", async route => {
    if (route.request().method() === "POST") { started = true; await gate; await route.fulfill({ json: { alreadyUploaded: true } }); }
    else await route.fulfill({ json: { configured: true, books: [] } });
  });
  await page.goto("/");
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page.locator('[data-book-page="1"] .pdf-page-stage')).toHaveAttribute("data-rendered", "true");
  await expect.poll(() => started).toBe(true);
  await expect(page.getByRole("dialog", { name: "Making room for a good story" })).toHaveCount(0);
  release();
});
