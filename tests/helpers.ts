import { type Page } from "@playwright/test";
export async function wordPoint(page: Page, word: string) {
  await page.locator(".pdf-page-stage").filter({ has: page.locator("canvas") }).waitFor({ state: "visible" });
  await page.locator('.pdf-page-stage[data-rendered="true"]').waitFor({ state: "visible" });
  const paragraph = page.locator(".reading-content p").filter({ hasText: word }).first();
  await paragraph.waitFor({ state: "attached" });
  await paragraph.evaluate(element => { const details = element.closest("details"); if (details) details.open = true; element.scrollIntoView({ block: "center", behavior: "instant" }); });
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
