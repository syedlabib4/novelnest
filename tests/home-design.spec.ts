import { test, expect } from "@playwright/test";

test("reference home layout prioritizes reading and stays compact across screen sizes", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("novelnest-preferences", JSON.stringify({ theme: "black" })));
  const books = [
    { id: "sql", title: "Database System Implementation", filename: "advanced-sql.pdf", currentPage: 14, pageCount: 77, progressUpdatedAt: 100 },
    { id: "systems", title: "Thinking in Systems", filename: "thinking-in-systems.pdf", currentPage: 5, pageCount: 235, progressUpdatedAt: 10 },
  ].map(book => ({ ...book, size: 1000, scroll: 0, addedAt: new Date().toISOString(), cloud: true, outline: [] }));
  await page.route("**/api/books**", route => route.fulfill({ json: { configured: true, books } }));
  await page.route("**/api/progress", route => route.fulfill({ json: { days: { [new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())]: 47 * 60000 }, positions: [] } }));
  await page.goto("/");
  await expect(page).toHaveTitle("NovelNest — Read Freely");
  await expect(page.locator(".library-header .brand-icon img")).toBeVisible();
  await expect(page.getByRole("heading", { name: "A good story awaits." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue reading", exact: true })).toBeVisible();
  await expect(page.locator(".shelf-book")).toHaveCount(2);
  await expect(page.locator(".home-cloud-state")).toHaveText("Cloud synced");
  await expect(page.locator(".reading-time-stats")).toContainText("47m");
  await expect(page.locator(".welcome-card,.hero-art,.library-quote")).toHaveCount(0);
  for (const width of [1440, 457, 390]) {
    await page.setViewportSize({ width, height: 1050 });
    const reading = (await page.locator(".home-continue").boundingBox())!, timer = (await page.locator(".reading-time-card").boundingBox())!, shelf = (await page.locator(".bookshelf").boundingBox())!;
    expect(reading.y + reading.height).toBeLessThanOrEqual(timer.y);
    expect(timer.y + timer.height).toBeLessThan(shelf.y);
    expect(timer.height).toBeLessThan(110);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: `artifacts/home-redesign-${width}.png`, fullPage: true });
  }
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Make yourself comfortable" })).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Remove Thinking in Systems", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Remove this book?" })).toContainText("Thinking in Systems");
});
