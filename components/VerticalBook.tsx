"use client";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { LoaderCircle } from "lucide-react";
import { PdfPage } from "./PdfPage";
import { getPage, saveOcrPage, storageError } from "@/lib/storage";
import type { Novel, ReadingPage } from "@/lib/types";
import type { WordAnchor } from "./WordDefinitionPopup";
import { useScrollQuality } from "./useScrollQuality";

export interface VerticalBookHandle { go: (number: number, offset?: number, smooth?: boolean) => void; offset: (number: number) => number }
interface Props { novel: Novel; zoom: number; activePage: number; afterPage: ReactNode; onPosition: (number: number, offset: number) => void; onWord: (value: Omit<WordAnchor, "token">, page: number) => void; onRecognized: (page: ReadingPage) => void }

function PageSlot({ number, novel, doc, zoom, ratio, active, draft, afterPage, onWord, onRecognized }: { number: number; novel: Novel; doc: PDFDocumentProxy; zoom: number; ratio: number; active: boolean; draft: boolean; afterPage: ReactNode; onWord: Props["onWord"]; onRecognized: Props["onRecognized"] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false), [page, setPage] = useState<ReadingPage | null>(null), [error, setError] = useState("");
  const [measuredRatio, setMeasuredRatio] = useState(0);
  useEffect(() => {
    const element = ref.current; if (!element) return;
    const observer = new IntersectionObserver(entries => { for (const entry of entries) setNear(entry.isIntersecting); }, { rootMargin: "700px 0px" });
    observer.observe(element); return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let live = true;
    void (async () => {
      let value = await getPage(novel.id, number);
      if (!value) {
        const source = await doc.getPage(number), content = await source.getTextContent();
        value = { number, paragraphs: content.items.filter(item => "str" in item).map(item => "str" in item ? item.str : "").join(" ").trim().split(/\n\s*\n/) };
        await saveOcrPage(novel.id, value);
      }
      if (live) setPage(value);
    })().catch(e => { if (live) setError(storageError(e)); });
    return () => { live = false; };
  }, [near, novel.id, number]);
  useEffect(() => {
    const element = ref.current; if (!near || !element) return;
    const observer = new ResizeObserver(() => { const bounds = element.getBoundingClientRect(); if (element.firstElementChild && bounds.width) setMeasuredRatio(bounds.height / bounds.width); });
    observer.observe(element); return () => observer.disconnect();
  }, [near]);
  useEffect(() => { setMeasuredRatio(0); }, [zoom]);
  return <section ref={ref} className="vertical-book-page" data-book-page={number} aria-label={`Book page ${number}`} style={{ aspectRatio: near ? undefined : `1 / ${measuredRatio || ratio * zoom}` }}>
    {near ? <>{error ? <p role="alert">{error}</p> : page ? <PdfPage aspectRatio={ratio} active={active} draft={draft} novel={novel} page={page} zoom={zoom} document={doc} onWord={value => onWord(value, number)} onRecognized={value => { setPage(value); onRecognized(value); }} /> : <div className="vertical-page-loading" style={{ aspectRatio: `1 / ${ratio * zoom}` }}><LoaderCircle className="spin" />Page {number}</div>}{active && afterPage}</> : <span className="vertical-page-placeholder">Page {number}</span>}
  </section>;
}

export const VerticalBook = forwardRef<VerticalBookHandle, Props>(function VerticalBook({ novel, zoom, activePage, afterPage, onPosition, onWord, onRecognized }, ref) {
  const draft = useScrollQuality();
  useEffect(() => { const retry = () => { if (novel.remotePdf) void import("@/lib/cloud-books").then(module => module.cacheRemoteBook(novel.id)).catch(() => {}); }; window.addEventListener("online", retry); return () => window.removeEventListener("online", retry); }, [novel.id, novel.remotePdf]);
  const host = useRef<HTMLDivElement>(null), [doc, setDoc] = useState<PDFDocumentProxy | null>(null), [error, setError] = useState("");
  const [ratio, setRatio] = useState(1.414);
  const initial = useRef({ page: novel.currentPage, offset: novel.scroll });
  const callbacks = useRef({ onPosition }); callbacks.current = { onPosition };
  const pending = useRef(0);
  const offset = useCallback((number: number) => { const element = host.current?.querySelector<HTMLElement>(`[data-book-page="${number}"]`); return element ? Math.max(0, -element.getBoundingClientRect().top) : 0; }, []);
  const go = useCallback((number: number, distance = 0, smooth = false) => {
    const element = host.current?.querySelector<HTMLElement>(`[data-book-page="${number}"]`);
    if (!element) { initial.current = { page: number, offset: distance }; return; }
    pending.current = Date.now() + (smooth ? 650 : 150);
    window.scrollTo({ top: window.scrollY + element.getBoundingClientRect().top + distance, behavior: smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant" });
    callbacks.current.onPosition(number, distance);
  }, []);
  useImperativeHandle(ref, () => ({ go, offset }), [go, offset]);
  useEffect(() => {
    let live = true; let task: ReturnType<typeof import("pdfjs-dist").getDocument> | undefined;
    void (async () => {
      const pdfjs = await import("pdfjs-dist");
      const bytes = novel.remotePdf ? undefined : new Uint8Array(await novel.pdf.arrayBuffer()); if (!live) return;
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      task = pdfjs.getDocument({ ...(bytes ? { data: bytes } : { url: `/api/books?id=${encodeURIComponent(novel.id)}&pdf=1`, rangeChunkSize: 262144, disableAutoFetch: true, disableStream: true }), cMapUrl: "/cmaps/", cMapPacked: true, standardFontDataUrl: "/standard_fonts/", wasmUrl: "/wasm/" });
      const document = await task.promise, first = await document.getPage(1), view = first.getViewport({ scale: 1 });
      if (live) {
        setRatio(view.height / view.width); setDoc(document);
        if (novel.remotePdf) setTimeout(() => { void import("@/lib/cloud-books").then(module => module.cacheRemoteBook(novel.id)).catch(() => {}); }, 1000);
      }
    })().catch(() => { if (live) setError("This PDF could not be opened. Please reopen the book."); });
    return () => { live = false; void task?.destroy(); };
  }, [novel.id, novel.pdf]);
  useEffect(() => {
    if (!doc) return;
    const frame = requestAnimationFrame(() => go(initial.current.page, initial.current.offset));
    return () => cancelAnimationFrame(frame);
  }, [doc, go]);
  useEffect(() => {
    const root = host.current; if (!doc || !root) return;
    const visible = new Set<HTMLElement>(); let frame = 0, settle: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      frame = 0;
      if (Date.now() < pending.current) { clearTimeout(settle); settle = setTimeout(update, pending.current - Date.now() + 10); return; }
      const candidates = [...visible].map(element => ({ element, bounds: element.getBoundingClientRect() })).filter(value => value.bounds.bottom > 0 && value.bounds.top < innerHeight);
      const visibleHeight = (bounds: DOMRect) => Math.min(innerHeight, bounds.bottom) - Math.max(0, bounds.top);
      const selected = candidates.sort((a, b) => visibleHeight(b.bounds) - visibleHeight(a.bounds))[0];
      if (selected) callbacks.current.onPosition(Number(selected.element.dataset.bookPage), Math.max(0, -selected.bounds.top));
    };
    const changed = () => { if (!frame) frame = requestAnimationFrame(update); };
    const observer = new IntersectionObserver(entries => { for (const entry of entries) { if (entry.isIntersecting) visible.add(entry.target as HTMLElement); else visible.delete(entry.target as HTMLElement); } changed(); });
    root.querySelectorAll<HTMLElement>("[data-book-page]").forEach(element => observer.observe(element));
    window.addEventListener("scroll", changed, { passive: true });
    return () => { observer.disconnect(); window.removeEventListener("scroll", changed); cancelAnimationFrame(frame); clearTimeout(settle); };
  }, [doc]);
  if (error) return <p role="alert">{error}</p>;
  if (!doc) return <div className="reader-loading"><LoaderCircle className="spin" /><p>Opening your book…</p></div>;
  return <div ref={host} className="vertical-book">{Array.from({ length: novel.pageCount }, (_, index) => <PageSlot key={`${novel.id}:${index + 1}`} number={index + 1} novel={novel} doc={doc} ratio={ratio} zoom={zoom} active={activePage === index + 1} draft={draft} afterPage={afterPage} onWord={onWord} onRecognized={onRecognized} />)}</div>;
});
