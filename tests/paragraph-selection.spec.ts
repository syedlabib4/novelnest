import { test, expect, type Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

const first = ["On a bright morning, Lina reached the old building.", "She hurried through the doors to escape the cold wind,", "but a cloud of dust followed her into the hallway."];
const second = ["Inside, a faded poster covered the wall beside the stairs.", "The broken lift meant that Lina had to climb on foot."];

async function point(page: Page, text: string, end = false) {
  return page.locator(".pdf-text-layer[data-reader-active] span").filter({ hasText: text }).first().evaluate((element, end) => {
    const range = document.createRange(); range.selectNodeContents(element); const rect = range.getBoundingClientRect();
    return { x: end ? rect.right - .5 : rect.left + .5, y: rect.top + rect.height / 2 };
  }, end);
}

test("holding then dragging selects only the intended paragraph, including in reverse", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => localStorage.setItem("novelnest-preferences", JSON.stringify({ theme: "black" })));
  const requests: { text: string; type: string }[] = [];
  await page.route("**/api/context", route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: { simpleEnglish: "### Plain-English summary\n\n**Lina enters the building** to escape the wind, but dust follows her inside.\n\n### Key ideas\n\n- The weather explains why she hurries.\n- The building offers only partial shelter.\n\n### Difficult parts made clear\n\nA **cloud of dust** means dust carried through the air, not a rain cloud.", romanUrdu: "Lina imarat ke andar jati hai.", wordMeaning: "", provider: "Gemini" } });
  });
  await page.route("**/api/books**", route => route.fulfill({ status: 503, json: { configured: false } }));
  await page.goto("/");
  const pdf = await PDFDocument.create(), sheet = pdf.addPage([600, 800]);
  sheet.drawText("Chapter One", { x: 60, y: 740, size: 24 });
  first.forEach((text, index) => sheet.drawText(text, { x: 60, y: 680 - index * 18, size: 12 }));
  second.forEach((text, index) => sheet.drawText(text, { x: 60, y: 585 - index * 18, size: 12 }));
  sheet.drawText("An unrelated paragraph must remain unselected.", { x: 60, y: 480, size: 12 });
  await page.getByLabel("Choose a novel PDF").setInputFiles({ name: "paragraph-selection.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await expect(page.locator('.pdf-page-stage[data-rendered="true"]')).toBeVisible();
  const start = await point(page, first[0]), end = await point(page, first[2], true);
  for (const reverse of [false, true]) {
    const from = reverse ? end : start, to = reverse ? start : end;
    await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.waitForTimeout(650);
    await page.mouse.move(to.x, to.y, { steps: 20 }); await page.mouse.up();
    const toolbar = page.getByRole("toolbar", { name: "Selected text actions" });
    await expect(toolbar).toBeVisible(); await toolbar.getByRole("button", { name: "Copy", exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(first.join(" "));
    await toolbar.getByRole("button", { name: "Dismiss selection" }).click();
  }
  const toolbar = page.getByRole("toolbar", { name: "Selected text actions" });
  const selectThrough = async (last: string) => {
    const to = await point(page, last, true);
    await page.mouse.move(start.x, start.y); await page.mouse.down(); await page.waitForTimeout(650);
    await page.mouse.move(to.x, to.y, { steps: 20 });
    await expect(toolbar).toHaveCount(0);
    await page.mouse.up(); await expect(toolbar).toBeVisible();
  };
  await selectThrough(first[2]);
  await toolbar.getByRole("button", { name: "Summarize paragraph", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Paragraph summary", exact: true });
  await expect(dialog.getByRole("heading", { name: "Plain-English summary" })).toBeVisible();
  expect(requests[0]).toMatchObject({ text: first.join(" "), type: "paragraph" });
  await expect(dialog).toContainText("saved on this device");
  await dialog.screenshot({ path: "artifacts/paragraph-concepts-preview.png" });
  await page.keyboard.press("Escape");
  await selectThrough(second[1]);
  await toolbar.getByRole("button", { name: "Summarize paragraphs", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Paragraph summaries", exact: true });
  await expect(dialog.getByRole("heading", { name: "Key ideas", exact: true })).toBeVisible();
  expect(requests[1]).toMatchObject({ text: first.join(" ") + "\n\n" + second.join(" "), type: "selection" });
  await expect(dialog).toContainText("saved on this device");
  await page.keyboard.press("Escape"); await context.setOffline(true);
  await selectThrough(second[1]); await toolbar.getByRole("button", { name: "Summarize paragraphs", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Paragraph summaries", exact: true })).toContainText("cloud of dust");
  expect(requests).toHaveLength(2);
});
