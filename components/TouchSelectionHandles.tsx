"use client";
import { useEffect, useRef, useState } from "react";
import { touchSelectionRoot } from "@/lib/reader-interaction";
import { extendReadingSelection } from "@/lib/reader-selection";

type Edge = "start" | "end";
type Point = { x: number; y: number };
type Drag = { id: number; edge: Edge; root: HTMLElement; fixed: Range; x: number; y: number; dx: number; dy: number };

export function TouchSelectionHandles({ onDragging, onCommit }: { onDragging: (value: boolean) => void; onCommit: () => void }) {
  const [points, setPoints] = useState<{ start: Point | null; end: Point | null } | null>(null);
  const drag = useRef<Drag | null>(null), frame = useRef(0), refreshFrame = useRef(0);
  const refreshNow = useRef<() => void>(() => {});
  const callbacks = useRef({ onDragging, onCommit }); callbacks.current = { onDragging, onCommit };
  useEffect(() => {
    const update = () => {
        const root = touchSelectionRoot(), selection = window.getSelection();
        if (!root || !selection?.rangeCount || selection.isCollapsed || !root.contains(selection.getRangeAt(0).commonAncestorContainer)) { setPoints(null); return; }
        const range = selection.getRangeAt(0), rects = Array.from(range.getClientRects()).filter(r => r.width > 0 && r.height > 0);
        if (!rects.length) { setPoints(null); return; }
        const view = visualViewport, left = view?.offsetLeft ?? 0, top = view?.offsetTop ?? 0;
        const right = left + (view?.width ?? innerWidth), bottom = top + (view?.height ?? innerHeight);
        const clip = root.closest(".pdf-page-scroll")?.getBoundingClientRect();
        const point = (rect: DOMRect, end: boolean): Point | null => {
          const x = end ? rect.right : rect.left, y = rect.bottom;
          if (x < Math.max(left, clip?.left ?? left) - 1 || x > Math.min(right, clip?.right ?? right) + 1 || y < top + 65 || y > bottom - 115) return null;
          return { x: Math.max(left + 16, Math.min(x, right - 16)), y };
        };
        setPoints({ start: point(rects[0], false), end: point(rects[rects.length - 1], true) });
    };
    refreshNow.current = update;
    const refresh = () => { cancelAnimationFrame(refreshFrame.current); refreshFrame.current = requestAnimationFrame(update); };
    document.addEventListener("selectionchange", refresh); window.addEventListener("scroll", refresh, true);
    window.addEventListener("resize", refresh); visualViewport?.addEventListener("resize", refresh); visualViewport?.addEventListener("scroll", refresh);
    refresh();
    return () => {
      cancelAnimationFrame(frame.current); cancelAnimationFrame(refreshFrame.current); drag.current = null;
      callbacks.current.onDragging(false);
      document.removeEventListener("selectionchange", refresh); window.removeEventListener("scroll", refresh, true);
      window.removeEventListener("resize", refresh); visualViewport?.removeEventListener("resize", refresh); visualViewport?.removeEventListener("scroll", refresh);
    };
  }, []);
  const step = () => {
    const value = drag.current;
    if (!value || !value.root.isConnected || !value.fixed.startContainer.isConnected) { drag.current = null; callbacks.current.onDragging(false); return; }
    const view = visualViewport, top = (view?.offsetTop ?? 0) + 95, bottom = (view?.offsetTop ?? 0) + (view?.height ?? innerHeight) - 160;
    const speed = value.y < top ? -Math.min(12, (top - value.y) / 4) : value.y > bottom ? Math.min(12, (value.y - bottom) / 4) : 0;
    if (speed) window.scrollBy(0, speed);
    const scroll = value.root.closest<HTMLElement>(".pdf-page-scroll"), box = scroll?.getBoundingClientRect();
    if (scroll && box) {
      if (value.x < box.left + 28) scroll.scrollLeft -= 8;
      else if (value.x > box.right - 28) scroll.scrollLeft += 8;
    }
    extendReadingSelection(value.root, value.fixed, value.edge, value.x - value.dx, value.y - value.dy - 2);
    frame.current = requestAnimationFrame(step);
  };
  const start = (event: React.PointerEvent<HTMLButtonElement>, edge: Edge, point: Point) => {
    if (!event.isPrimary || event.button !== 0) return;
    const root = touchSelectionRoot(), selection = window.getSelection(); if (!root || !selection?.rangeCount || selection.isCollapsed) return;
    event.preventDefault(); event.stopPropagation();
    const fixed = selection.getRangeAt(0).cloneRange(); fixed.collapse(edge === "end");
    drag.current = { id: event.pointerId, edge, root, fixed, x: event.clientX, y: event.clientY, dx: event.clientX - point.x, dy: event.clientY - point.y };
    event.currentTarget.setPointerCapture(event.pointerId); callbacks.current.onDragging(true);
    cancelAnimationFrame(frame.current); step();
  };
  const finish = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    event.preventDefault(); event.stopPropagation(); cancelAnimationFrame(frame.current);
    const value = drag.current;
    if (value.root.isConnected && value.fixed.startContainer.isConnected) extendReadingSelection(value.root, value.fixed, value.edge, value.x - value.dx, value.y - value.dy - 2);
    drag.current = null; refreshNow.current(); callbacks.current.onCommit(); callbacks.current.onDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return <>{points && (["start", "end"] as const).map(edge => {
    const point = points[edge];
    return point && <button key={edge} tabIndex={-1} className={`reader-selection-handle ${edge}`} aria-label={`Drag selection ${edge}`} title={`Drag to change selection ${edge}`} style={{ left: point.x, top: point.y }}
      onPointerDown={event => start(event, edge, point)} onPointerMove={event => { if (drag.current?.id === event.pointerId) { event.preventDefault(); drag.current.x = event.clientX; drag.current.y = event.clientY; } }}
      onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish} onContextMenu={event => event.preventDefault()} onClick={event => { event.preventDefault(); event.stopPropagation(); }} />;
  })}</>;
}
