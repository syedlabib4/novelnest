import { wordAt } from "./words";
import type { TextPoint } from "./types";

interface CaretDocument {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
}
function boundary(element: Element, offset: number): [Node, number] | null {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const length = node.textContent?.length ?? 0;
    if (offset <= length) return [node, offset];
    offset -= length;
  }
  return null;
}
export function passageRange(content: HTMLElement, start: TextPoint, end: TextPoint): Range | null {
  const first = content.querySelector(`[data-paragraph="${start.paragraph}"]`);
  const last = content.querySelector(`[data-paragraph="${end.paragraph}"]`);
  if (!first || !last) return null;
  const from = boundary(first, start.offset), to = boundary(last, end.offset);
  if (!from || !to) return null;
  const range = document.createRange(); range.setStart(...from); range.setEnd(...to); return range;
}
export function hitWord(content: HTMLElement, x: number, y: number) {
  const doc = document as CaretDocument;
  const point = doc.caretPositionFromPoint?.(x, y);
  const fallback = !point ? doc.caretRangeFromPoint?.(x, y) : null;
  const node = point?.offsetNode ?? fallback?.startContainer, offset = point?.offset ?? fallback?.startOffset;
  if (!node || node.nodeType !== Node.TEXT_NODE || offset === undefined || !content.contains(node)) return null;
  const paragraph = node.parentElement?.closest<HTMLElement>("[data-paragraph]");
  if (!paragraph) return null;
  const prefix = document.createRange(); prefix.setStart(paragraph, 0); prefix.setEnd(node, offset);
  const match = wordAt(paragraph.textContent ?? "", prefix.toString().length);
  if (!match) return null;
  const index = Number(paragraph.dataset.paragraph);
  const start = { paragraph: index, offset: match.start }, end = { paragraph: index, offset: match.end };
  const range = passageRange(content, start, end);
  const rect = range && Array.from(range.getClientRects()).find(r => y >= r.top - 3 && y <= r.bottom + 3 && x >= r.left - 4 && x <= r.right + 4);
  return rect && range ? { word: match.word, start, end, range, rect } : null;
}
export function comparePoints(a: TextPoint, b: TextPoint) { return a.paragraph - b.paragraph || a.offset - b.offset; }
export function passageQuote(paragraphs: string[], start: TextPoint, end: TextPoint): string {
  return paragraphs.slice(start.paragraph, end.paragraph + 1).map((text, index) => text.slice(index === 0 ? start.offset : 0, start.paragraph + index === end.paragraph ? end.offset : text.length)).join("\n\n");
}
