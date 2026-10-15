type Intent = "press" | "lookup" | "selection";
const intents = new WeakMap<HTMLElement, Intent>();
let activeRoot: HTMLElement | null = null;

export function readingRoot(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Node)) return null;
  const element = target.nodeType === Node.ELEMENT_NODE ? target as Element : target.parentElement;
  return element?.closest<HTMLElement>(".pdf-text-layer, .pdf-ocr-layer, .reading-content:not(.highlighting)") ?? null;
}

export function beginReadingPress(root: HTMLElement) {
  activeRoot = root;
  const selection = window.getSelection();
  const extending = selection && !selection.isCollapsed && selection.rangeCount && root.contains(selection.getRangeAt(0).commonAncestorContainer) && intents.get(root) !== "lookup";
  intents.set(root, extending ? "selection" : "press");
}

export function allowReadingSelection(root: HTMLElement | null = activeRoot) {
  if (root) { activeRoot = root; intents.set(root, "selection"); }
}

export function beginWordLookup() {
  if (activeRoot) intents.set(activeRoot, "lookup");
  // A short tap can leave a delayed native selection behind on Android. It
  // must not take ownership away from the explicitly requested definition.
  window.getSelection()?.removeAllRanges();
}

export function readingIntent(root: HTMLElement) { return intents.get(root); }
