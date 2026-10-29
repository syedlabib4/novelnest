import { test, expect } from "@playwright/test";
import path from "node:path";

test("Ctrl+F toggles browser fullscreen while reading", async ({ page }) => {
  await page.route("**/api/books**", route => route.fulfill({ status: 503, json: { configured: false } }));
  await page.goto("/");
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page.locator('[data-book-page="1"] .pdf-page-stage')).toHaveAttribute("data-rendered", "true");
  await page.keyboard.press("Control+f");
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
  expect(Math.abs((await page.locator('[data-book-page="1"]').boundingBox())!.y)).toBeLessThan(2);
  await page.screenshot({ path: "artifacts/reader-fullscreen-preview.png" });
  await page.keyboard.press("Control+f");
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
});

test("full-width pages scroll vertically and the current page survives reload", async ({ page }) => {
  await page.route("**/api/books**", route => route.fulfill({ status: 503, json: { configured: false } }));
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/");
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  const first = page.locator('[data-book-page="1"]'), second = page.locator('[data-book-page="2"]'), third = page.locator('[data-book-page="3"]');
  await expect(first.locator(".pdf-page-stage")).toHaveAttribute("data-rendered", "true");
  const width = await first.boundingBox(); expect(width!.width).toBeGreaterThan(1400);
  expect((await second.boundingBox())!.y).toBeGreaterThan(width!.y + width!.height - 1);
  await second.evaluate(element => element.scrollIntoView({ block: "start", behavior: "instant" }));
  await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  await expect(second.locator(".pdf-page-stage")).toHaveAttribute("data-rendered", "true");
  const before = await page.evaluate(() => window.scrollY);
  await third.evaluate(element => element.scrollIntoView({ block: "start", behavior: "instant" }));
  await expect(page.locator(".page-location>span")).toHaveText("3 / 3");
  await expect.poll(async () => Math.abs((await third.boundingBox())!.y)).toBeLessThan(15);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
  expect((await third.boundingBox())!.width).toBe(width!.width);
  await third.evaluate(element => window.scrollTo(0, scrollY + element.getBoundingClientRect().top - 240));
  await expect(page.locator(".page-location>span")).toHaveText("3 / 3");
  await page.waitForTimeout(500); await page.reload();
  await expect(page.locator(".page-location>span")).toHaveText("3 / 3");
  await expect(third.locator(".pdf-page-stage")).toHaveAttribute("data-rendered", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(async () => Math.abs((await third.boundingBox())!.y + (await third.boundingBox())!.height - await page.evaluate(() => window.innerHeight))).toBeLessThan(2);
});

test("book chat overlays the unchanged reader, sends follow-ups and spoiler boundaries, and saves replies offline", async ({ page, context }) => {
  const requests: { bookId: string; throughPage?: number; messages: { role: string; content: string }[] }[] = [];
  await page.route("**/api/books**", route => route.fulfill({ json: route.request().method() === "POST" ? { alreadyUploaded: true } : { configured: true, books: [] } }));
  await page.route("**/api/chat", route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: { answer: requests.length === 1 ? "The Bennets discuss their new neighbour. [p. 1] The story continues on [p. 3]." : "Mrs. Bennet hopes her daughters will marry well. [p. 1]", provider: requests.length === 1 ? "Groq" : "Cloudflare", coverage: "whole book", readablePages: 3, totalPages: 3 } });
  });
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 });
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page.locator('[data-book-page="1"] .pdf-page-stage')).toHaveAttribute("data-rendered", "true");
  expect(Math.abs((await page.locator('[data-book-page="1"]').boundingBox())!.y)).toBeLessThan(2);
  const width = (await page.locator(".reading-paper").boundingBox())!.width;
  await page.getByRole("button", { name: "Open book chat", exact: true }).click();
  const chat = page.getByRole("complementary", { name: "Book companion" });
  await expect(chat).toBeVisible(); expect((await page.locator(".reading-paper").boundingBox())!.width).toBe(width);
  await chat.getByLabel(/Avoid spoilers after page/).check();
  await chat.getByRole("textbox", { name: "Ask about this book" }).fill("Give me a summary.");
  await chat.getByRole("button", { name: "Send book question" }).click();
  await expect(chat.getByRole("log")).toContainText("The Bennets discuss");
  expect(requests[0].throughPage).toBe(1); expect(requests[0].bookId).toBeTruthy();
  await chat.getByRole("textbox", { name: "Ask about this book" }).fill("Tell me more about Mrs. Bennet.");
  await chat.getByRole("textbox", { name: "Ask about this book" }).press("Enter");
  await expect(chat.getByRole("log")).toContainText("hopes her daughters");
  await expect(chat.locator(".book-chat-footnote")).toContainText("Cloudflare");
  expect(requests[1].messages).toHaveLength(3);
  await chat.getByRole("button", { name: "Read page 3" }).click();
  await expect(page.locator(".page-location>span")).toHaveText("3 / 3");
  await page.screenshot({ path: "artifacts/book-chat-conversation-preview.png" });
  await context.setOffline(true); await page.reload();
  await page.getByRole("button", { name: "Open book chat", exact: true }).click();
  await expect(page.getByRole("log", { name: "Book conversation" })).toContainText("hopes her daughters");
  await expect(page.getByRole("button", { name: "Send book question" })).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const box = (await page.locator("#book-chat-panel").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(390);
});

test("cloud upload limits preserve the existing offline library", async ({ page }) => {
  let full = false;
  await page.route("**/api/books**", route => route.fulfill(full && route.request().method() === "POST" ? { status: 409, json: { error: "Not enough cloud storage. Your library has a 100 MB PDF limit. Delete some books to free up space, then try again." } } : { status: 503, json: { configured: false } }));
  await page.goto("/"); await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page.locator('[data-book-page="1"] .pdf-page-stage')).toHaveAttribute("data-rendered", "true");
  await page.goBack(); full = true;
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page.getByRole("dialog")).toContainText("Delete some books to free up space");
  await expect(page.getByRole("dialog", { name: "Free up library space" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Go to library", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.locator(".shelf-book")).toHaveCount(1);
});

test("settings hide atmosphere and enable the three reading options despite older saved preferences", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("novelnest-preferences", JSON.stringify({ readingAmbience: "stars", onlineLookup: false, aiLookup: false, pageTransitions: false })));
  await page.route("**/api/books**", route => route.fulfill({ status: 503, json: { configured: false } }));
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  for (const name of ["Reading atmosphere", "Smooth page transitions", "Online dictionary fallback", "AI assistance"]) await expect(page.getByLabel(name, { exact: true })).toHaveCount(0);
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page.locator('[data-book-page="1"] .pdf-page-stage')).toHaveAttribute("data-rendered", "true");
  await expect(page.locator(".reader-atmosphere")).toHaveCount(0);
});

test("the simplified library and reader have no vocabulary or redundant navigation controls", async ({ page }) => {
  await page.route("**/api/books**", route => route.fulfill({ status: 503, json: { configured: false } }));
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Vocabulary/ })).toHaveCount(0);
  await expect(page.locator(".how-section,.library-quote,.site-footer,.vocabulary-card")).toHaveCount(0);
  await expect(page.locator(".companion-section,.offline-card")).toHaveCount(0);
  await expect(page.locator(".sidebar,.mobile-nav")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "NovelNest home" })).toBeVisible();
  await expect(page.getByRole("button", { name: "How it works", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Install the app", exact: true })).toHaveCount(0);
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page.locator('[data-book-page="1"] .pdf-page-stage')).toHaveAttribute("data-rendered", "true");
  await expect(page.locator(".reader-tools,.reading-topline")).toHaveCount(0);
  for (const name of ["Bookmark page", "Highlight passage", "Saved places"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  for (const name of ["Enter focus mode", "Previous page", "Next page"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  for (const name of ["Back to library", "Open vocabulary"]) await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reading settings" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open book chat", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open book chat", exact: true })).toHaveText("Ask");
  await expect(page.locator(".book-chat-toggle svg,.pdf-zoom-controls")).toHaveCount(0);
  await page.screenshot({ path: "artifacts/simplified-reader-preview.png" });
});

test("Jet black uses a pure black background and persists after reload", async ({ page }) => {
  await page.route("**/api/books**", route => route.fulfill({ status: 503, json: { configured: false } }));
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Jet black", exact: true }).click();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "black");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "black");
  await page.screenshot({ path: "artifacts/jet-black-library-preview.png", fullPage: true });
});
