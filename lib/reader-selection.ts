import { cleanExcerpt, cleanPassage, contextAt } from "./context";
import { wordAt } from "./words";

export function caretAt(root: HTMLElement, x: number, y: number) {
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
  const caret = doc.caretPositionFromPoint?.(x, y), fallback = !caret ? doc.caretRangeFromPoint?.(x, y) : null;
  const node = caret?.offsetNode ?? fallback?.startContainer, offset = caret?.offset ?? fallback?.startOffset;
  if (!node || offset === undefined || node.nodeType !== Node.TEXT_NODE || !root.contains(node)) return null;
  return { node, offset };
}
export function wordSelectionAt(root: HTMLElement, x: number, y: number) {
  const caret = caretAt(root, x, y); if (!caret) return null;
  const { node, offset } = caret;
  const word = wordAt(node.textContent ?? "", offset); if (!word) return null;
  const range = document.createRange(); range.setStart(node, word.start); range.setEnd(node, word.end);
  const rect = Array.from(range.getClientRects()).find(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
  return rect ? { ...word, node, range, rect } : null;
}

export function extendReadingSelection(root: HTMLElement, fixed: Range, edge: "start" | "end", x: number, y: number) {
  let hit = wordSelectionAt(root, x, y), caret = hit ? null : caretAt(root, x, y);
  // PDF lines are positioned separately. At their empty margins the browser
  // can return the layer element instead of a text caret, especially while
  // the zoomed page scrolls. Snap to the closest real text line in that case.
  if (!hit && !caret) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let node: Node | null;
    let closest: { x: number; y: number; distance: number } | undefined;
    while ((node = walker.nextNode())) {
      if (!node.textContent?.trim()) continue;
      const range = document.createRange(); range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height) continue;
        const px = Math.max(rect.left + .5, Math.min(x, rect.right - .5)), py = Math.max(rect.top + .5, Math.min(y, rect.bottom - .5));
        const distance = Math.hypot(x - px, (y - py) * 4);
        if (!closest || distance < closest.distance) closest = { x: px, y: py, distance };
      }
    }
    if (closest) { hit = wordSelectionAt(root, closest.x, closest.y); caret = hit ? null : caretAt(root, closest.x, closest.y); }
  }
  if (!hit && !caret) return;
  const moving = document.createRange();
  if (hit) { moving.setStart(hit.node, edge === "start" ? hit.start : hit.end); moving.collapse(true); }
  else { moving.setStart(caret!.node, caret!.offset); moving.collapse(true); }
  const before = moving.compareBoundaryPoints(Range.START_TO_START, fixed) < 0;
  // Keep the handles ordered and a nonempty selection when they meet.
  if ((edge === "start") !== before) return;
  const range = document.createRange();
  range.setStart(before ? moving.startContainer : fixed.startContainer, before ? moving.startOffset : fixed.startOffset);
  range.setEnd(before ? fixed.startContainer : moving.startContainer, before ? fixed.startOffset : moving.startOffset);
  if (!range.collapsed) {
    const selection = window.getSelection(), current = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (current && current.compareBoundaryPoints(Range.START_TO_START, range) === 0 && current.compareBoundaryPoints(Range.END_TO_END, range) === 0) return;
    selection?.removeAllRanges(); selection?.addRange(range);
  }
}

// PDF spans often omit the spaces between runs. Keep their logical text local
// so a dragged selection sends actual words rather than concatenated spans.
export const selectionText = new WeakMap<HTMLElement, string>();
export interface PassageSelection { text: string; mode: "sentence" | "paragraph" | "paragraphs" }
export function passageSelection(text: string, paragraphCount = 1): PassageSelection {
  const words = text.trim().split(/\s+/).length;
  const sentence = contextAt(text, Math.max(0, text.search(/[\p{L}\p{N}]/u)))?.sentence;
  const multipleSentences = sentence !== undefined && cleanExcerpt(sentence).length < cleanExcerpt(text).length;
  return { text, mode: paragraphCount > 1 ? "paragraphs" : multipleSentences || words >= 35 ? "paragraph" : "sentence" };
}
export function selectedExcerpt(root: HTMLElement, range: Range) {
  const point = (node: Node, offset: number) => {
    const span = (node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement)?.closest<HTMLElement>("[data-context-start]");
    if (!span) return null;
    const prefix = document.createRange(); prefix.setStart(span, 0); prefix.setEnd(node, offset);
    return Number(span.dataset.contextStart) + prefix.toString().length;
  };
  const model = selectionText.get(root), start = point(range.startContainer, range.startOffset), end = point(range.endContainer, range.endOffset);
  const raw = model !== undefined && start !== null && end !== null ? model.slice(start, end) : range.toString();
  const text = cleanPassage(raw);
  const paragraphCount = Math.max(1, raw.trim().split(/\n\s*\n/).filter(part => part.trim()).length);
  let sentence: string | undefined;
  if (model !== undefined && start !== null) sentence = contextAt(model, start)?.sentence;
  else {
    const paragraph = range.startContainer.parentElement?.closest("[data-paragraph]");
    if (paragraph) { const prefix = document.createRange(); prefix.setStart(paragraph, 0); prefix.setEnd(range.startContainer, range.startOffset); sentence = contextAt(paragraph.textContent ?? "", prefix.toString().length)?.sentence; }
  }
  return { ...passageSelection(text, paragraphCount), sentence };
}
