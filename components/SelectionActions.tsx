"use client";
import { useEffect, useRef, useState } from "react";
import { Copy, Sparkles, X } from "lucide-react";
import { selectedExcerpt, type PassageSelection } from "@/lib/reader-selection";
import { useApp } from "./AppProvider";
import { allowReadingSelection, readingIntent, readingRoot, touchSelectionRoot } from "@/lib/reader-interaction";
import { TouchSelectionHandles } from "./TouchSelectionHandles";

export function SelectionActions({ onExplain, onSelect }: { onExplain: (selection: PassageSelection) => void; onSelect: () => void }) {
  const [value, setValue] = useState<(PassageSelection & { sentence?: string; top: number; left: number; width: number }) | null>(null), [copied, setCopied] = useState(false);
  const selecting = useRef(false);
  const [dragging, setDragging] = useState(false);
  const refresh = useRef<() => void>(() => {});
  const callbacks = useRef({ onExplain, onSelect }); callbacks.current = { onExplain, onSelect };
  const { toast } = useApp();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      if (selecting.current) { setValue(null); return; }
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || !selection.rangeCount) { setValue(null); return; }
      const range = selection.getRangeAt(0);
      const element = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer as Element : range.startContainer.parentElement;
      const root = element?.closest<HTMLElement>(".pdf-text-layer, .pdf-ocr-layer, .reading-content:not(.highlighting)");
      if (!root || !root.contains(range.endContainer)) { setValue(null); return; }
      const intent = readingIntent(root);
      if (intent === "lookup" || intent === "press") {
        if (intent === "lookup") selection.removeAllRanges();
        setValue(null); return;
      }
      const excerpt = selectedExcerpt(root, range); if (!excerpt.text) { setValue(null); return; }
      const rect = range.getBoundingClientRect(), view = window.visualViewport;
      const width = view?.width ?? innerWidth, height = view?.height ?? innerHeight, top = view?.offsetTop ?? 0, left = view?.offsetLeft ?? 0;
      const barWidth = Math.min(370, width - 24), below = rect.bottom + (root === touchSelectionRoot() ? 48 : 12);
      setValue({ ...excerpt, width: barWidth, top: Math.max(top + 76, Math.min(below + 90 < top + height - 90 ? below : rect.top - 100, top + height - 180)), left: Math.max(left + 12, Math.min(rect.left + rect.width / 2 - barWidth / 2, left + width - barWidth - 12)) });
      setCopied(false); callbacks.current.onSelect();
    };
    refresh.current = update;
    const changed = () => { clearTimeout(timer); timer = setTimeout(update, 160); };
    const down = (event: PointerEvent) => { if (event.button === 0 && event.pointerType !== "touch" && readingRoot(event.target)) { selecting.current = true; setValue(null); } };
    const up = () => { selecting.current = false; changed(); };
    const selectStart = (event: Event) => { const root = readingRoot(event.target); if (root && readingIntent(root) === "lookup") event.preventDefault(); };
    const contextMenu = (event: Event) => {
      const root = readingRoot(event.target); if (!root) return;
      if (readingIntent(root) === "lookup" || root === touchSelectionRoot()) event.preventDefault();
      else { allowReadingSelection(root); changed(); }
    };
    const key = (event: KeyboardEvent) => { if ((event.shiftKey && event.key.startsWith("Arrow")) || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a")) allowReadingSelection(); };
    document.addEventListener("selectionchange", changed); window.addEventListener("scroll", changed, true);
    document.addEventListener("pointerdown", down, true); document.addEventListener("pointerup", up, true); document.addEventListener("pointercancel", up, true); window.addEventListener("blur", up);
    document.addEventListener("selectstart", selectStart, true); document.addEventListener("contextmenu", contextMenu, true); document.addEventListener("keydown", key);
    return () => { clearTimeout(timer); document.removeEventListener("selectionchange", changed); window.removeEventListener("scroll", changed, true); document.removeEventListener("pointerdown", down, true); document.removeEventListener("pointerup", up, true); document.removeEventListener("pointercancel", up, true); window.removeEventListener("blur", up); document.removeEventListener("selectstart", selectStart, true); document.removeEventListener("contextmenu", contextMenu, true); document.removeEventListener("keydown", key); };
  }, []);
  if (!value) return null;
  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value.text);
      else if (!document.execCommand("copy")) throw new Error();
      setCopied(true);
    } catch { toast("Couldn’t copy automatically. Use Copy in your browser’s selection menu."); }
  };
  return <><TouchSelectionHandles onDragging={setDragging} onCommit={() => refresh.current()} /><div className="reader-selection-actions" role="toolbar" aria-label="Selected text actions" style={{ top: value.top, left: value.left, width: value.width, visibility: dragging ? "hidden" : undefined }} onPointerDown={event => event.preventDefault()}>
    <div className="selection-caption"><span>{value.text.split(/\s+/).length === 1 ? "Word selected · drag the handles for more" : `${value.text.split(/\s+/).length} words selected`}</span><button className="icon-button" aria-label="Dismiss selection" onClick={() => window.getSelection()?.removeAllRanges()}><X size={15} /></button></div>
    <div className="selection-action-buttons"><button onClick={() => void copy()}><Copy size={15} />{copied ? "Copied" : "Copy"}</button><button className="selection-primary" onClick={() => { const text = value.text.split(/\s+/).length === 1 ? value.sentence ?? value.text : value.text; callbacks.current.onExplain({ text, mode: value.mode }); window.getSelection()?.removeAllRanges(); setValue(null); }}><Sparkles size={15} />{value.mode === "paragraphs" ? "Summarize paragraphs" : value.mode === "paragraph" ? "Summarize paragraph" : "Explain this sentence"}</button></div>
  </div></>;
}
