import { cleanExcerpt, contextAt } from "./context";
import { wordAt } from "./words";

export function wordSelectionAt(root: HTMLElement, x: number, y: number) {
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
  const caret = doc.caretPositionFromPoint?.(x, y), fallback = !caret ? doc.caretRangeFromPoint?.(x, y) : null;
  const node = caret?.offsetNode ?? fallback?.startContainer, offset = caret?.offset ?? fallback?.startOffset;
  if (!node || offset === undefined || node.nodeType !== Node.TEXT_NODE || !root.contains(node)) return null;
  const word = wordAt(node.textContent ?? "", offset); if (!word) return null;
  const range = document.createRange(); range.setStart(node, word.start); range.setEnd(node, word.end);
  const rect = Array.from(range.getClientRects()).find(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
  return rect ? { ...word, node, range, rect } : null;
}

// PDF spans often omit the spaces between runs. Keep their logical text local
// so a dragged selection sends actual words rather than concatenated spans.
export const selectionText = new WeakMap<HTMLElement, string>();
export function selectedExcerpt(root: HTMLElement, range: Range) {
  const point = (node: Node, offset: number) => {
    const span = (node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement)?.closest<HTMLElement>("[data-context-start]");
    if (!span) return null;
    const prefix = document.createRange(); prefix.setStart(span, 0); prefix.setEnd(node, offset);
    return Number(span.dataset.contextStart) + prefix.toString().length;
  };
  const model = selectionText.get(root), start = point(range.startContainer, range.startOffset), end = point(range.endContainer, range.endOffset);
  const text = cleanExcerpt(model !== undefined && start !== null && end !== null ? model.slice(start, end) : range.toString());
  let sentence: string | undefined;
  if (model !== undefined && start !== null) sentence = contextAt(model, start)?.sentence;
  else {
    const paragraph = range.startContainer.parentElement?.closest("[data-paragraph]");
    if (paragraph) { const prefix = document.createRange(); prefix.setStart(paragraph, 0); prefix.setEnd(range.startContainer, range.startOffset); sentence = contextAt(paragraph.textContent ?? "", prefix.toString().length)?.sentence; }
  }
  return { text, sentence };
}
