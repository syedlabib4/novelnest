"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";

export function Dialog({ title, children, onClose, wide = false, dismissible = true }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean; dismissible?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const [viewport, setViewport] = useState<{ width: number; height: number; top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const view = window.visualViewport;
    const place = () => setViewport({ width: view?.width ?? innerWidth, height: view?.height ?? innerHeight, top: view?.offsetTop ?? 0, left: view?.offsetLeft ?? 0 });
    place(); view?.addEventListener("resize", place); view?.addEventListener("scroll", place); window.addEventListener("resize", place);
    return () => { view?.removeEventListener("resize", place); view?.removeEventListener("scroll", place); window.removeEventListener("resize", place); };
  }, []);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dismissible) { event.stopPropagation(); closeRef.current(); }
      if (event.key !== "Tab") return;
      const elements = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select, textarea, a[href], [tabindex="0"]') ?? []);
      const first = elements[0], last = elements.at(-1);
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === ref.current)) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = overflow; document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [dismissible]);
  return <div className="dialog-backdrop" style={viewport ? { inset: "auto", top: viewport.top, left: viewport.left, width: viewport.width, height: viewport.height } : undefined} onClick={e => { if (e.target === e.currentTarget && dismissible) onClose(); }}>
    <div ref={ref} className={`dialog ${wide ? "dialog-wide" : ""}`} style={viewport ? { maxHeight: viewport.height - 32 } : undefined} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
      <div className="dialog-heading"><h2>{title}</h2>{dismissible && <button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={20} /></button>}</div>
      {children}
    </div>
  </div>;
}
