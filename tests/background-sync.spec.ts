import { test, expect } from "@playwright/test";

test("hidden tabs skip periodic cloud requests and refresh immediately on return", async ({ page }) => {
  let requests = 0;
  await page.addInitScript(() => {
    Object.defineProperty(document, "hidden", { get: () => Boolean((window as unknown as { testHidden: boolean }).testHidden) });
    Object.defineProperty(document, "visibilityState", { get: () => (window as unknown as { testHidden: boolean }).testHidden ? "hidden" : "visible" });
  });
  await page.route("**/api/books**", route => { requests++; return route.fulfill({ json: { configured: true, books: [] } }); });
  await page.route("**/api/progress", route => { requests++; return route.fulfill({ json: { days: {}, positions: [] } }); });
  await page.goto("/");
  await expect(page.getByText("Cloud synced", { exact: true })).toBeVisible();
  await page.clock.install();
  await page.evaluate(() => { (window as unknown as { testHidden: boolean }).testHidden = true; document.dispatchEvent(new Event("visibilitychange")); });
  await page.waitForTimeout(300);
  const before = requests;
  await page.clock.runFor(35000);
  expect(requests).toBe(before);
  await page.evaluate(() => { (window as unknown as { testHidden: boolean }).testHidden = false; document.dispatchEvent(new Event("visibilitychange")); });
  await expect.poll(() => requests).toBeGreaterThan(before);
});
