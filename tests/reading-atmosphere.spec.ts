import { test, expect } from "@playwright/test";
import path from "node:path";

test.use({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true });
test("themes preserve PDF taps offline without atmosphere, and default transitions respect reduced motion", async ({ page, context }) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await page.goto("/"); await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 });
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page.locator('.pdf-page-stage[data-reader-active][data-rendered="true"]')).toBeVisible();
  await expect(page.locator(".reader-atmosphere")).toHaveCount(0);
  await page.getByRole("button", { name: "Reading settings" }).click();
  const settings = page.getByRole("dialog", { name: "Make yourself comfortable" });
  await page.keyboard.press("Escape");
  const span = page.locator(".pdf-text-layer[data-reader-active] span").filter({ hasText: "universally" }).first();
  await span.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const point = await span.evaluate(el => { const node = el.firstChild!, start = node.textContent!.indexOf("universally"), range = document.createRange(); range.setStart(node, start); range.setEnd(node, start + 11); const r = range.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.touchscreen.tap(point.x, point.y); await expect(page.getByRole("dialog", { name: "Meaning of universally", exact: true })).toBeVisible(); await page.keyboard.press("Escape");
  await page.screenshot({ path: "artifacts/reading-atmosphere-pink-tablet.png" });
  await context.setOffline(true); await page.reload(); await expect(page.locator(".reader-atmosphere")).toHaveCount(0);
  await expect(page.locator('.pdf-page-stage[data-reader-active][data-rendered="true"]')).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" }); await expect(page.locator(".reader-atmosphere")).toBeHidden();
  await expect(page.locator(".pdf-canvas[data-reader-active] canvas")).toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "no-preference" }); await expect(page.locator(".reader-atmosphere")).toHaveCount(0);
  await page.getByRole("button", { name: "Reading settings" }).click();
  await page.keyboard.press("Escape"); await page.reload();
  await expect(page.locator(".reader-atmosphere")).toHaveCount(0); await expect(page.locator(".reader-layout")).toHaveClass(/page-transitions/);
  expect(errors).toEqual([]);
});
