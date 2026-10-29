"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { LoaderCircle } from "lucide-react";
import type { Novel, ReadingPage } from "@/lib/types";
import type { WordAnchor } from "./WordDefinitionPopup";
import { saveOcrPage } from "@/lib/storage";
import { contextAt, pdfContextText } from "@/lib/context";
import { selectionText, wordSelectionAt } from "@/lib/reader-selection";
import { allowReadingSelection, beginReadingPress, beginWordLookup, readingIntent, selectReadingWord } from "@/lib/reader-interaction";
import { cachedCanvas, rememberCanvas } from "@/lib/render-cache";
import { completeBookOpen } from "@/lib/performance";

export function PdfPage({ novel, page, zoom, onWord, onRecognized, document: sharedDocument, active = true, draft = false, aspectRatio = 1.414 }: { novel: Novel; page: ReadingPage; zoom: number; active?: boolean; draft?: boolean; aspectRatio?: number; document?: PDFDocumentProxy; onWord: (anchor: Omit<WordAnchor, "token">) => void; onRecognized: (page: ReadingPage) => void }) {
  const host = useRef<HTMLDivElement>(null), surface = useRef<HTMLDivElement>(null), textHost = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null), ocrAbort = useRef<AbortController | null>(null);
  const completed = useRef<{ document: PDFDocumentProxy; key: string; full: boolean } | null>(null);
  const nativeText = useRef("");
  const scrollHost = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; root: HTMLElement } | null>(null), hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), held = useRef(false);
  const ocrHost = useRef<HTMLDivElement>(null);
  const [density, setDensity] = useState(1);
  const ocrModel = useMemo(() => {
    const words = page.ocr?.words ?? [], raw = page.paragraphs.join("\n\n"); let cursor = 0, valid = true;
    const offsets = words.map(word => { const start = raw.indexOf(word.text, cursor); if (start < 0) valid = false; cursor = start + word.text.length; return start; });
    if (valid) return { text: raw, offsets };
    let text = ""; const fallback = words.map(word => { const start = text.length; text += word.text + " "; return start; });
    return { text, offsets: fallback };
  }, [page]);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(sharedDocument ?? null), [width, setWidth] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 }), [rendering, setRendering] = useState(true), [hasText, setHasText] = useState(false);
  const [error, setError] = useState(""), [ocrError, setOcrError] = useState(""), [ocrBusy, setOcrBusy] = useState(false), [progress, setProgress] = useState(0);
  const current = useRef({ book: novel.id, page: page.number }); current.current = { book: novel.id, page: page.number };
  useEffect(() => {
    if (sharedDocument) { setDoc(sharedDocument); return; }
    let active = true; let task: ReturnType<typeof import("pdfjs-dist").getDocument> | undefined;
    setDoc(null); setError("");
    void (async () => {
      const pdfjs = await import("pdfjs-dist"); const bytes = new Uint8Array(await novel.pdf.arrayBuffer());
      if (!active) return;
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      task = pdfjs.getDocument({ data: bytes, cMapUrl: "/cmaps/", cMapPacked: true, standardFontDataUrl: "/standard_fonts/", wasmUrl: "/wasm/" });
      const document = await task.promise; if (active) setDoc(document);
    })().catch(e => { if (active) setError(e instanceof Error ? e.message : "Couldn’t open the PDF page. Try reopening the book."); });
    return () => { active = false; void task?.destroy(); };
  }, [novel.id, novel.pdf, sharedDocument]);
  useEffect(() => {
    const element = host.current; if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.getBoundingClientRect().width));
    observer.observe(element); return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const signature = `${page.number}:${width}:${zoom}:${density}:${window.devicePixelRatio || 1}`;
    if (canvas.current && completed.current?.document === doc && completed.current.key === signature && completed.current.full) return;
    if (draft && canvas.current && nativeText.current) return;
    let active = true; let render: import("pdfjs-dist").RenderTask | undefined, layer: import("pdfjs-dist").TextLayer | undefined;
    setRendering(true); setHasText(false); setError(""); setOcrError(""); setOcrBusy(false); nativeText.current = "";
    clearTimeout(hold.current); press.current = null; held.current = false;
    ocrAbort.current?.abort(); canvas.current = null;
    surface.current?.replaceChildren(); textHost.current?.replaceChildren();
    if (!doc || !width) return;
    const scroll = scrollHost.current;
    const center = scroll ? (scroll.scrollLeft + scroll.clientWidth / 2) / Math.max(scroll.scrollWidth, scroll.clientWidth) : .5;
    void (async () => {
      const pdfjs = await import("pdfjs-dist"); const pdfPage = await doc.getPage(page.number); if (!active) return;
      const base = pdfPage.getViewport({ scale: 1 }), viewport = pdfPage.getViewport({ scale: width * zoom / base.width });
      const ratio = Math.min(Math.max(1, window.devicePixelRatio || 1) * density * (draft ? .55 : 1), Math.sqrt((draft ? 2_000_000 : 16_000_000) / (viewport.width * viewport.height)), 8192 / Math.max(viewport.width, viewport.height));
      const key = `${page.number}:${viewport.width}:${viewport.height}:${ratio}`;
      const cached = cachedCanvas(doc, key), element = cached ?? document.createElement("canvas");
      if (!cached) { element.width = Math.ceil(viewport.width * ratio); element.height = Math.ceil(viewport.height * ratio); }
      element.setAttribute("aria-label", `PDF page ${page.number}`);
      element.style.width = "100%"; element.style.height = "100%";
      canvas.current = element; surface.current!.replaceChildren(element); setSize({ width: viewport.width, height: viewport.height });
      if (!cached) { render = pdfPage.render({ canvas: element, viewport, transform: [element.width / viewport.width, 0, 0, element.height / viewport.height, 0, 0] }); await render.promise; }
      if (!active) return;
      const text = await pdfPage.getTextContent(); if (!active) return;
      const selectable = text.items.some(item => "str" in item && item.str.trim()); setHasText(selectable);
      if (selectable) {
        const container = textHost.current!; container.style.setProperty("--total-scale-factor", String(viewport.scale));
        layer = new pdfjs.TextLayer({ textContentSource: text, container, viewport }); await layer.render();
        if (!active) return;
        const model = pdfContextText(text.items.filter(item => "str" in item)); nativeText.current = model.text; selectionText.set(container, model.text);
        layer.textDivs.forEach((span, index) => { span.dataset.contextStart = String(model.offsets[index]); });
      }
      if (active) { completed.current = { document: doc, key: signature, full: !draft }; rememberCanvas(doc, key, element); setRendering(false); if (page.number === novel.currentPage) completeBookOpen(novel.id); }
      requestAnimationFrame(() => { if (active && scroll) scroll.scrollLeft = Math.max(0, center * viewport.width - scroll.clientWidth / 2); });
    })().catch(e => { if (active && e?.name !== "RenderingCancelledException") { setRendering(false); setError("Couldn’t display this PDF page. Reopen the book to try again."); } });
    return () => { active = false; render?.cancel(); layer?.cancel(); ocrAbort.current?.abort(); clearTimeout(hold.current); press.current = null; };
  }, [doc, width, page.number, density, zoom, draft]);
  useEffect(() => {
    const element = ocrHost.current; if (element) selectionText.set(element, ocrModel.text);
    return () => { if (element) selectionText.delete(element); };
  }, [ocrModel, hasText]);
  useEffect(() => {
    const view = window.visualViewport; let timer: ReturnType<typeof setTimeout>;
    const update = () => { clearTimeout(timer); timer = setTimeout(() => setDensity(Math.min(4, Math.max(1, view?.scale ?? 1))), 180); };
    update(); view?.addEventListener("resize", update);
    return () => { clearTimeout(timer); view?.removeEventListener("resize", update); };
  }, []);
  const finishPress = () => { clearTimeout(hold.current); press.current = null; };
  const startPress = (event: React.PointerEvent<HTMLDivElement>) => {
    finishPress(); held.current = false; if (event.button === 2) { allowReadingSelection(event.currentTarget); return; } if (!event.isPrimary || event.button !== 0) return;
    beginReadingPress(event.currentTarget);
    const touch = event.pointerType === "touch";
    const point = { x: event.clientX, y: event.clientY, root: event.currentTarget }; press.current = point;
    // Replacing a live mouse range resets Chrome's drag anchor. Let the browser
    // own mouse/trackpad selection; custom word holds are for touch handles only.
    if (!touch) return;
    hold.current = setTimeout(() => {
      if (press.current !== point) return;
      const hit = wordSelectionAt(point.root, point.x, point.y);
      if (hit) { held.current = true; selectReadingWord(point.root, hit.range, touch); }
    }, 450);
  };
  const movePress = (event: React.PointerEvent<HTMLDivElement>) => { const point = press.current; if (point && Math.hypot(event.clientX - point.x, event.clientY - point.y) > 10) { if (event.pointerType !== "touch") allowReadingSelection(point.root); finishPress(); } };
  const lookupAt = (root: HTMLElement, x: number, y: number) => {
    const hit = wordSelectionAt(root, x, y); if (!hit) return;
    const { word, node, start, rect } = hit;
    const span = node.parentElement?.closest<HTMLElement>("[data-context-start]");
    const text = root.classList.contains("pdf-ocr-layer") ? ocrModel.text : nativeText.current;
    const context = span ? contextAt(text, Number(span.dataset.contextStart) + start) : undefined;
    onWord({ word, context, rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height }, scrollY: window.scrollY });
  };
  const lookup = (event: React.MouseEvent<HTMLDivElement>) => { if (!held.current && window.getSelection()?.isCollapsed && event.detail <= 1) lookupAt(event.currentTarget, event.clientX, event.clientY); };
  const release = (event: React.PointerEvent<HTMLDivElement>) => { const point = press.current; finishPress(); if (point && event.pointerType === "touch" && !held.current && readingIntent(point.root) === "press") { beginWordLookup(); lookupAt(point.root, event.clientX, event.clientY); held.current = true; } };
  const pointerHandlers = { onPointerDown: startPress, onPointerMove: movePress, onPointerUp: release, onPointerCancel: finishPress, onPointerLeave: () => { if (press.current) finishPress(); }, onDoubleClick: (event: React.MouseEvent<HTMLDivElement>) => allowReadingSelection(event.currentTarget) };
  const recognize = async () => {
    if (!canvas.current || ocrBusy) return;
    const bookId = novel.id, number = page.number, controller = new AbortController(); ocrAbort.current = controller;
    setOcrBusy(true); setOcrError(""); setProgress(0);
    try {
      const { recognizePage } = await import("@/lib/ocr");
      const result = await recognizePage(canvas.current, controller.signal, setProgress);
      if (controller.signal.aborted || current.current.book !== bookId || current.current.page !== number) return;
      if (!result.ocr.words.length) { setOcrError("No readable English words were found. The original page is still displayed."); return; }
      const updated = { ...page, paragraphs: [result.text], ocr: result.ocr };
      await saveOcrPage(bookId, updated);
      if (!controller.signal.aborted) onRecognized(updated);
    } catch { if (!controller.signal.aborted) setOcrError("Text recognition couldn’t finish. Go online for the first OCR download, then try again. The PDF page is still available."); }
    finally { if (ocrAbort.current === controller && current.current.book === bookId && current.current.page === number) setOcrBusy(false); }
  };
  return <div ref={host} className="pdf-page-view">
    <div ref={scrollHost} className="pdf-page-scroll" aria-label="PDF page viewport" data-reader-active={active || undefined}>
    <div className="pdf-page-stage" style={{ width: size.width || "100%", height: size.height || undefined, aspectRatio: `1 / ${aspectRatio}` }} data-page={page.number} data-rendered={!rendering && !error} data-reader-active={active || undefined}>
      <div ref={surface} className="pdf-canvas" data-reader-active={active || undefined} />
      <div ref={textHost} className="pdf-text-layer" onClick={lookup} {...pointerHandlers} data-reader-active={active || undefined} />
      {!hasText && page.ocr && <div ref={ocrHost} className="pdf-ocr-layer" data-reader-active={active || undefined} onClick={lookup} {...pointerHandlers}>{page.ocr.words.map((word, index) => <span key={index} data-context-start={ocrModel.offsets[index]} style={{ left: `${word.x / page.ocr!.width * 100}%`, top: `${word.y / page.ocr!.height * 100}%`, width: `${word.width / page.ocr!.width * 100}%`, height: `${word.height / page.ocr!.height * 100}%`, fontSize: word.height / page.ocr!.height * size.height }}>{word.text} </span>)}</div>}
    </div>
    </div>
    {rendering && !error && <p className="pdf-page-status" role="status"><LoaderCircle className="spin" size={15} />Displaying page…</p>}
    {error && <p className="pdf-page-status" role="alert">{error}</p>}
    {!rendering && !error && !hasText && <div className="pdf-ocr-controls"><p>{page.ocr ? "Recognized text · tap words to look them up. OCR may contain mistakes." : "This page is displayed as an image. Recognize its text to enable word lookup."}</p>{!page.ocr && <button className="button secondary" disabled={ocrBusy} onClick={() => void recognize()}>{ocrBusy ? `Recognizing… ${progress}%` : "Recognize text on this page"}</button>}{ocrBusy && <button className="text-button" onClick={() => { ocrAbort.current?.abort(); setOcrBusy(false); }}>Cancel OCR</button>}<small>English OCR runs on your device. First use downloads the recognition files.</small>{ocrError && <p role="status">{ocrError}</p>}</div>}
  </div>;
}
