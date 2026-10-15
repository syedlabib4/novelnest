import { test, expect } from "@playwright/test";
import path from "node:path";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
test("reading time counts active reading, pauses away, and persists offline on the library card", async ({ page, context }) => {
  await page.addInitScript(() => {
    Object.defineProperty(document, "hasFocus", { value: () => !(window as unknown as { away: boolean }).away });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Ready for offline" })).toBeVisible({ timeout: 90000 });
  const card = page.getByRole("region", { name: "Your Reading Progress" });
  await expect(card.locator("dd")).toHaveText(["0m", "0m", "0m"]);
  await page.clock.install({ time: new Date(2026, 9, 15, 12) });
  await page.clock.runFor(65000);
  await expect(card.locator("dd")).toHaveText(["0m", "0m", "0m"]); // Library time never counts.
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page.locator(".pdf-text-layer")).toContainText("universally acknowledged");
  await page.clock.runFor(65000);
  await page.evaluate(() => { (window as unknown as { away: boolean }).away = true; window.dispatchEvent(new Event("blur")); });
  const total = () => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("novelnest"); r.onsuccess = () => resolve(r.result); });
    const value = await new Promise<{ days: Record<string, number> }>(resolve => { const r = db.transaction("state").objectStore("state").get("reading-time-v1"); r.onsuccess = () => resolve(r.result); });
    db.close(); return Object.values(value?.days ?? {}).reduce((a, b) => a + b, 0);
  });
  await expect.poll(total).toBeGreaterThanOrEqual(60000);
  const paused = await total();
  await page.clock.runFor(65000); expect(await total()).toBe(paused);
  await page.evaluate(() => { (window as unknown as { away: boolean }).away = false; window.dispatchEvent(new Event("focus")); });
  await page.clock.runFor(65000);
  await expect.poll(total).toBeGreaterThanOrEqual(120000);
  await context.setOffline(true);
  await page.getByRole("link", { name: "Back to library" }).click();
  await expect(card.locator("dd")).toHaveText(["2m", "2m", "2m"]);
  await page.reload(); await expect(card.locator("dd")).toHaveText(["2m", "2m", "2m"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await card.screenshot({ path: "artifacts/reading-time-mobile.png" });
});
