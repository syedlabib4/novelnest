import { type Page } from "@playwright/test";
export async function waitForPdfLayout(page: Page) {
  await page.waitForFunction(() => {
    const stage = document.querySelector<HTMLElement>(".pdf-page-stage[data-reader-active]"), host = stage?.closest(".pdf-page-view");
    const zoom = parseFloat(document.querySelector('[aria-label="Reset PDF zoom"]')?.textContent || "100") / 100;
    return !!stage && !!host && stage.dataset.rendered === "true" && Math.abs(stage.getBoundingClientRect().width - host.getBoundingClientRect().width * zoom) < 1;
  });
}
export async function goToPage(page: Page, number: number) {
  await page.getByRole("button", { name: "Go to page", exact: true }).click();
  await page.getByRole("spinbutton").fill(String(number));
  await page.getByRole("button", { name: "Go", exact: true }).click();
  await page.locator(`[data-book-page="${number}"] .pdf-page-stage[data-rendered="true"]`).waitFor();
  await page.waitForFunction(number => {
    const element = document.querySelector(`[data-book-page="${number}"]`); if (!element) return false;
    const top = element.getBoundingClientRect().top;
    const target = Math.min(scrollY + top, document.documentElement.scrollHeight - innerHeight);
    return Math.abs(scrollY - target) < 3;
  }, number);
}
export async function wordPoint(page: Page, word: string) {
  await waitForPdfLayout(page);
  await page.locator(".pdf-page-stage[data-reader-active]").filter({ has: page.locator("canvas") }).waitFor({ state: "visible" });
  await page.locator('.pdf-page-stage[data-reader-active][data-rendered="true"]').waitFor({ state: "visible" });
  const paragraph = page.locator(".pdf-text-layer[data-reader-active] span").filter({ hasText: new RegExp(word) }).first();
  await paragraph.waitFor({ state: "visible" });
  await paragraph.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
  return paragraph.evaluate((el, target) => {
    const start = el.textContent!.indexOf(target);
    const boundary = (offset: number): [Node, number] => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let node: Node | null;
      while ((node = walker.nextNode())) { if (offset <= node.textContent!.length) return [node, offset]; offset -= node.textContent!.length; }
      throw new Error("Word boundary not found");
    };
    const range = document.createRange(); range.setStart(...boundary(start)); range.setEnd(...boundary(start + target.length));
    const rect = range.getClientRects()[0]; return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, word);
}
export async function tapWord(page: Page, word: string) {
  const point = await wordPoint(page, word); await page.mouse.click(point.x, point.y);
  return page.getByRole("dialog", { name: `Meaning of ${word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")}`, exact: true });
}
