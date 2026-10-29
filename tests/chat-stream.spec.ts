import { test, expect } from "@playwright/test";
import path from "node:path";

test("chat shows partial text, supports More detail, and discards cancelled answers", async ({ page }) => {
  await page.route("**/api/books**", route => route.fulfill({ json: route.request().method() === "POST" ? { alreadyUploaded: true } : { configured: true, books: [] } }));
  await page.route("**/api/progress", route => route.fulfill({ json: { days: {}, positions: [] } }));
  await page.addInitScript(() => {
    const original = window.fetch;
    const state = window as unknown as { finishAnswer: () => void; lastQuestion: string };
    window.fetch = async (...args) => {
      if (args[0] !== "/api/chat") return original(...args);
      state.lastQuestion = JSON.parse(String(args[1]?.body)).messages.at(-1).content;
      const encoder = new TextEncoder();
      return new Response(new ReadableStream({ start(controller) {
        controller.enqueue(encoder.encode(JSON.stringify({ type: "delta", text: "**A clear idea:** " }) + "\n"));
        state.finishAnswer = () => {
          controller.enqueue(encoder.encode(JSON.stringify({ type: "done", answer: "**A clear idea:** Reading helps us understand. [p. 1]", readablePages: 3, totalPages: 3 }) + "\n")); controller.close();
        };
        args[1]?.signal?.addEventListener("abort", () => controller.error(new DOMException("Aborted", "AbortError")));
      } }), { headers: { "Content-Type": "application/x-ndjson" } });
    };
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-offline-ready", "true", { timeout: 90000 });
  await page.getByLabel("Choose a novel PDF").setInputFiles(path.resolve("public/sample.pdf"));
  await expect(page.locator('[data-book-page="1"] .pdf-page-stage')).toHaveAttribute("data-rendered", "true");
  await page.getByRole("button", { name: "Open book chat", exact: true }).click();
  const chat = page.getByRole("complementary", { name: "Book companion" });
  await chat.getByRole("textbox", { name: "Ask about this book" }).fill("Explain this page.");
  await chat.getByRole("button", { name: "Send book question" }).click();
  await expect(chat.locator(".chat-answer strong")).toHaveText("A clear idea:");
  await expect(chat.getByRole("button", { name: "Stop book answer" })).toBeVisible();
  await page.evaluate(() => (window as unknown as { finishAnswer: () => void }).finishAnswer());
  await expect(chat.getByRole("button", { name: "More detail", exact: true })).toBeVisible();
  await chat.getByRole("button", { name: "More detail", exact: true }).click();
  await expect(chat.getByRole("button", { name: "Stop book answer" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { lastQuestion: string }).lastQuestion)).toContain("more detail");
  await chat.getByRole("button", { name: "Stop book answer" }).click();
  await expect(chat.locator(".book-chat-message.assistant")).toHaveCount(1);
  await expect(chat.locator(".book-chat-message.user")).toHaveCount(1);
});
