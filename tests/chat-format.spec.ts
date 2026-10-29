import { test, expect } from "@playwright/test";
import path from "node:path";

test("book answers format Markdown safely, open at the beginning, and preserve page citations offline", async ({ page, context }) => {
  await page.addInitScript(() => { if (!localStorage.getItem("novelnest-preferences")) localStorage.setItem("novelnest-preferences", JSON.stringify({ theme: "black" })); });
  await page.route("**/api/books**", route => route.fulfill({ json: route.request().method() === "POST" ? { alreadyUploaded: true } : { configured: true, books: [] } }));
  const answer = [
    "## Main characters", "",
    "**Winston Smith** questions the world around him. [p. 1]", "",
    "- **Julia:** Values personal freedom. [pp. 2–3]",
    "- **O’Brien:** Represents the Party’s power. [p. 3]", "",
    "### Main ideas", "",
    "1. **Surveillance:** Citizens are constantly watched.",
    "2. **Truth:** Official records are rewritten.", "",
    "> Freedom and memory are central themes.", "",
    "Type `help` to ask another question.", "",
    ...Array.from({ length: 12 }, (_, index) => `### Discussion ${index + 1}\n\nThe story explores how power shapes ordinary lives, and how memory helps people question the accounts they are given. [p. 1]`), "",
    "[Unsafe link](javascript:alert(1))", "",
    '<script>window.chatUnsafe = true</script>', "",
    '<img src="invalid" onerror="window.chatUnsafe = true">', "",
    "An invalid reference [p. 999] must not navigate.",
  ].join("\n");
  await page.route("**/api/chat", route => route.fulfill({ json: { answer, coverage: "whole book", readablePages: 3, totalPages: 3 } }));
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 });
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page.locator('[data-book-page="1"] .pdf-page-stage')).toHaveAttribute("data-rendered", "true");
  const bookWidth = (await page.locator(".reading-paper").boundingBox())!.width;
  await page.getByRole("button", { name: "Open book chat", exact: true }).click();
  const chat = page.getByRole("complementary", { name: "Book companion" });
  await chat.getByRole("textbox", { name: "Ask about this book" }).fill("Who are the main characters and what are the themes?");
  await chat.getByRole("button", { name: "Send book question" }).click();
  await expect(chat.getByRole("button", { name: "More detail", exact: true })).toBeEnabled({ timeout: 30000 });
  const heading = chat.getByRole("heading", { name: "Main characters", exact: true });
  await expect(heading).toBeVisible();
  await expect(chat.locator(".chat-answer strong").first()).toHaveText("Winston Smith");
  await expect(chat.locator(".chat-answer ul>li")).toHaveCount(2);
  await expect(chat.locator(".chat-answer ol>li")).toHaveCount(2);
  await expect(chat.locator(".chat-answer code")).toHaveText("help");
  await expect(chat.locator("script,img,a")).toHaveCount(0);
  expect(await page.evaluate(() => "chatUnsafe" in window)).toBe(false);
  await expect(chat.getByRole("button", { name: "Read page 999", exact: true })).toHaveCount(0);
  const log = chat.getByRole("log"), logBox = (await log.boundingBox())!;
  expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(logBox.y);
  expect((await heading.boundingBox())!.y).toBeLessThan(logBox.y + logBox.height / 2);
  expect(await log.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeGreaterThan(500);
  expect((await page.locator(".reading-paper").boundingBox())!.width).toBe(bookWidth);
  await chat.screenshot({ path: "artifacts/readable-chat-black-preview.png" });
  await chat.getByRole("button", { name: "Read page 2", exact: true }).click();
  await expect(page.locator(".page-location>span")).toHaveText("2 / 3");
  await context.setOffline(true); await page.reload();
  await page.getByRole("button", { name: "Open book chat", exact: true }).click();
  await expect(heading).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(chat.getByRole("button", { name: "Read page 2", exact: true })).toHaveText("pp. 2–3");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(await chat.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await chat.screenshot({ path: "artifacts/readable-chat-phone-preview.png" });
});
