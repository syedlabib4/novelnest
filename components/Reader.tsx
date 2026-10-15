"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "./Link";
import { ArrowRight, Bookmark, BookmarkCheck, BookOpen, ChevronLeft, ChevronRight, Fingerprint, Highlighter, List, LoaderCircle, Maximize2, Minimize2, Minus, NotebookPen, Plus, Search, Settings2 } from "lucide-react";
import { useApp } from "./AppProvider";
import { Brand } from "./Shell";
import { Dialog } from "./Dialog";
import { WordDefinitionPopup, type WordAnchor } from "./WordDefinitionPopup";
import { bookAnnotations, getPage, remove, saveAnnotation, savePosition, storageError } from "@/lib/storage";
import type { Annotation, HighlightColor, PassageHighlight, ReadingPage, TextPoint } from "@/lib/types";
import { comparePoints, hitWord, passageQuote } from "@/lib/passages";
import { ReadingText, type HighlightDraft } from "./ReadingText";
import { SavedPassages } from "./SavedPassages";
import { PdfPage } from "./PdfPage";
import { contextAt, endsSentence, extendPageContext } from "@/lib/context";
import { PassageExplanation } from "./PassageExplanation";
import { SelectionActions } from "./SelectionActions";
import { allowReadingSelection, beginReadingPress, beginWordLookup, readingIntent, selectReadingWord } from "@/lib/reader-interaction";
import { useReadingClock } from "./useReadingClock";
import { ReadingAtmosphere } from "./ReadingAtmosphere";

export function Reader() {
  const { novel, setNovel, loaded, choosePdf, preferences, setPreferences, showSettings, toast } = useApp();
  const [page, setPage] = useState<ReadingPage | null>(null), [error, setError] = useState("");
  useReadingClock(Boolean(loaded && novel && page));
  const [anchor, setAnchor] = useState<WordAnchor | null>(null), [navigation, setNavigation] = useState(false), [jump, setJump] = useState("1"), [search, setSearch] = useState("");
  const [keyboardWord, setKeyboardWord] = useState("");
  const [focusMode, setFocusMode] = useState(false);
  const [selectedPassage, setSelectedPassage] = useState<string | null>(null);
  const [annotations, setAnnotations] = useState<Annotation[]>([]), [annotationBook, setAnnotationBook] = useState<string | null>(null);
  const [savedOpen, setSavedOpen] = useState(false), [savingPassage, setSavingPassage] = useState(false);
  const [highlightMode, setHighlightMode] = useState(false), [highlightColor, setHighlightColor] = useState<HighlightColor>("yellow");
  const [highlightStart, setHighlightStart] = useState<{ start: TextPoint; end: TextPoint } | null>(null);
  const [draft, setDraft] = useState<HighlightDraft | null>(null), [highlightComplete, setHighlightComplete] = useState(false);
  const [destination, setDestination] = useState<Annotation | null>(null);
  const content = useRef<HTMLDivElement>(null), lookupInput = useRef<HTMLInputElement>(null), token = useRef(0);
  const transcript = useRef<HTMLDetailsElement>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const press = useRef<{ id: number; x: number; y: number } | null>(null);
  const skipClick = useRef(false);
  const current = useRef(novel); current.current = novel;
  const closeDefinition = useCallback(() => {
    token.current++;
    setAnchor(null);
    CSS.highlights?.delete("reader-word");
  }, []);
  const openWord = async (value: Omit<WordAnchor, "token">) => {
    beginWordLookup();
    const id = ++token.current;
    let context = value.context;
    const book = current.current;
    if (book && context && (context.atPageStart || (context.atPageEnd && !endsSentence(context.sentence)))) {
      try {
        const [previous, next] = await Promise.all([
          context.atPageStart && book.currentPage > 1 ? getPage(book.id, book.currentPage - 1) : undefined,
          context.atPageEnd && !endsSentence(context.sentence) && book.currentPage < book.pageCount ? getPage(book.id, book.currentPage + 1) : undefined,
        ]);
        context = extendPageContext(context, value.word, previous?.paragraphs.at(-1), next?.paragraphs[0]);
      } catch { /* Missing adjacent text leaves a clearly labelled partial sentence. */ }
    }
    if (id === token.current) setAnchor({ ...value, context, token: id });
  };
  const pageNumber = novel?.currentPage, bookId = novel?.id;
  const cancelHighlight = useCallback(() => { setHighlightMode(false); setHighlightStart(null); setDraft(null); setHighlightComplete(false); }, []);
  useEffect(() => { if (highlightMode && transcript.current) { transcript.current.open = true; content.current?.scrollIntoView({ block: "start" }); } }, [highlightMode]);
  useEffect(() => {
    let active = true; setAnnotations([]); setAnnotationBook(null); setSavedOpen(false);
    if (bookId) void bookAnnotations(bookId).then(value => { if (active) { setAnnotations(value); setAnnotationBook(bookId); } }).catch(e => { if (active) toast(storageError(e)); });
    return () => { active = false; };
  }, [bookId, toast]);
  useEffect(() => { cancelHighlight(); }, [bookId, pageNumber, cancelHighlight]);
  useEffect(() => {
    if (!destination || !page || page.number !== destination.page || bookId !== destination.bookId) return;
    const frame = requestAnimationFrame(() => {
      if (destination.kind === "bookmark") window.scrollTo({ top: destination.scroll, behavior: "instant" });
      else { if (transcript.current) transcript.current.open = true; content.current?.querySelector(`[data-highlight-ids~="${destination.id}"]`)?.scrollIntoView({ block: "center", behavior: "instant" }); }
      setDestination(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [destination, page, bookId]);
  useEffect(() => () => {
    clearTimeout(hold.current); press.current = null;
    CSS.highlights?.delete("reader-word");
  }, [bookId, pageNumber]);
  useEffect(() => {
    let active = true; setPage(null); setError(""); setSelectedPassage(null); closeDefinition();
    if (!bookId || !pageNumber) return;
    getPage(bookId, pageNumber).then(value => {
      if (!active) return;
      if (!value) throw new Error("This page couldn’t be found on your device. Please import the PDF again.");
      setPage(value);
      requestAnimationFrame(() => { if (active) window.scrollTo({ top: current.current?.scroll ?? 0, behavior: "instant" }); });
    }).catch(e => { if (active) setError(storageError(e)); });
    return () => { active = false; };
  }, [bookId, pageNumber, closeDefinition]);
  useEffect(() => {
    if (!bookId || !pageNumber || !page) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let latest = window.scrollY;
    const save = () => { if (current.current?.id === bookId && current.current.currentPage === pageNumber) void savePosition(bookId, pageNumber, latest).catch(e => toast(storageError(e))); };
    const onScroll = () => { latest = window.scrollY; clearTimeout(timer); timer = setTimeout(save, 300); };
    const onHidden = () => { if (document.visibilityState === "hidden") save(); };
    window.addEventListener("scroll", onScroll, { passive: true }); window.addEventListener("pagehide", save); document.addEventListener("visibilitychange", onHidden);
    return () => { clearTimeout(timer); window.removeEventListener("scroll", onScroll); window.removeEventListener("pagehide", save); document.removeEventListener("visibilitychange", onHidden); save(); setNovel(previous => previous?.id === bookId && previous.currentPage === pageNumber ? { ...previous, scroll: latest } : previous); };
  }, [bookId, pageNumber, page, setNovel, toast]);
  const go = useCallback((number: number) => {
    const book = current.current; if (!book || number < 1 || number > book.pageCount) return;
    setNovel(previous => previous && { ...previous, currentPage: number, scroll: 0 });
    void savePosition(book.id, number, 0).catch(e => toast(storageError(e)));
    setNavigation(false); closeDefinition();
  }, [setNovel, toast, closeDefinition]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && highlightMode) { cancelHighlight(); return; }
      if (e.key === "Escape" && focusMode && !document.querySelector('[role="dialog"]')) { setFocusMode(false); return; }
      if ((e.target as HTMLElement).closest("input, textarea, select, button:not(.reader-focus-toggle), a, [role=dialog]") || document.querySelector('[role="dialog"]') || navigation || anchor || savedOpen || selectedPassage) return;
      if (e.key === "ArrowRight") { e.preventDefault(); go((current.current?.currentPage ?? 0) + 1); }
      if (e.key === "ArrowLeft") { e.preventDefault(); go((current.current?.currentPage ?? 0) - 1); }
    }; window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [go, navigation, anchor, savedOpen, selectedPassage, highlightMode, cancelHighlight, focusMode]);
  const selectWord = (x: number, y: number) => {
    const hit = content.current && hitWord(content.current, x, y);
    if (!hit || savingPassage) return;
    const { range, rect } = hit;
    if (highlightMode) {
      window.getSelection()?.removeAllRanges();
      if (!highlightStart) { setHighlightStart({ start: hit.start, end: hit.end }); setDraft({ start: hit.start, end: hit.end, color: highlightColor }); }
      else {
        const forward = comparePoints(highlightStart.start, hit.start) <= 0;
        setDraft({ start: forward ? highlightStart.start : hit.start, end: forward ? hit.end : highlightStart.end, color: highlightColor });
        setHighlightComplete(true);
      }
      return;
    }
    // A painted highlight never activates the browser's selection toolbar.
    window.getSelection()?.removeAllRanges();
    if (CSS.highlights && typeof Highlight !== "undefined") CSS.highlights.set("reader-word", new Highlight(range));
    const text = page?.paragraphs.join("\n\n") ?? "";
    const offset = (page?.paragraphs.slice(0, hit.start.paragraph).reduce((sum, part) => sum + part.length + 2, 0) ?? 0) + hit.start.offset;
    void openWord({ word: hit.word, context: contextAt(text, offset), rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height }, scrollY: window.scrollY });
  };
  const cancelPress = () => {
    clearTimeout(hold.current); press.current = null; skipClick.current = true;
  };
  const startPress = (event: React.PointerEvent<HTMLDivElement>) => {
    clearTimeout(hold.current);
    if (event.button === 2 && !highlightMode) allowReadingSelection(event.currentTarget);
    if (!event.isPrimary || event.button !== 0) { cancelPress(); return; }
    skipClick.current = false;
    if (!highlightMode) beginReadingPress(event.currentTarget);
    const point = { id: event.pointerId, x: event.clientX, y: event.clientY };
    const touch = event.pointerType === "touch";
    press.current = point;
    hold.current = setTimeout(() => {
      if (press.current !== point) return;
      skipClick.current = true;
      if (highlightMode) selectWord(point.x, point.y);
      else {
        const hit = content.current && hitWord(content.current, point.x, point.y);
        if (hit && content.current) selectReadingWord(content.current, hit.range, touch);
      }
    }, 450);
  };
  const movePress = (event: React.PointerEvent<HTMLDivElement>) => {
    const point = press.current;
    if (point && point.id === event.pointerId && Math.hypot(event.clientX - point.x, event.clientY - point.y) > 10) { if (!highlightMode && event.pointerType !== "touch") allowReadingSelection(event.currentTarget); cancelPress(); }
  };
  const finishPress = (event: React.PointerEvent<HTMLDivElement>) => {
    const point = press.current;
    clearTimeout(hold.current); press.current = null;
    // Native touch selection can suppress the following compatibility click.
    // Resolve a clean short touch on release, then consume any duplicate click.
    if (point && event.pointerType === "touch" && !highlightMode && !skipClick.current && readingIntent(event.currentTarget) === "press") {
      beginWordLookup();
      selectWord(event.clientX, event.clientY); skipClick.current = true;
    }
  };
  const leavePress = () => { if (press.current) cancelPress(); };
  const showWord = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!window.getSelection()?.isCollapsed || event.detail > 1) return;
    event.preventDefault();
    if (!skipClick.current) selectWord(event.clientX, event.clientY);
  };
  const showHeldWord = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault(); clearTimeout(hold.current);
    // Some mobile browsers emit contextmenu during a hold; consume it too.
    if (!skipClick.current) selectWord(event.clientX, event.clientY);
    skipClick.current = true;
  };
  const lookupTyped = (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault(); const value = keyboardWord.trim(); if (!value) return;
    beginWordLookup();
    cancelHighlight();
    const rect = lookupInput.current!.getBoundingClientRect();
    setAnchor({ word: value, rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height }, scrollY: window.scrollY, token: ++token.current });
  };
  const changeZoom = (value: number) => { closeDefinition(); window.getSelection()?.removeAllRanges(); setPreferences({ ...preferences, pdfZoom: Math.max(.75, Math.min(3, value)) }); };
  const pageBookmark = annotations.find(item => item.kind === "bookmark" && item.page === pageNumber);
  const toggleBookmark = async () => {
    if (!novel || !page || savingPassage || annotationBook !== novel.id) return;
    setSavingPassage(true);
    try {
      if (pageBookmark) { await remove("annotations", pageBookmark.id); setAnnotations(previous => previous.filter(item => item.id !== pageBookmark.id)); toast("Bookmark removed."); }
      else {
        const bookmark: Annotation = { id: `bookmark:${novel.id}:${page.number}`, bookId: novel.id, page: page.number, kind: "bookmark", scroll: window.scrollY, quote: page.paragraphs.find(text => text.length > 60)?.slice(0, 220) ?? page.paragraphs[0] ?? "", createdAt: new Date().toISOString() };
        await saveAnnotation(bookmark); setAnnotations(previous => [...previous, bookmark].sort((a, b) => a.page - b.page)); toast("Page bookmarked. Your place is safe.");
      }
    } catch (e) { toast(storageError(e)); } finally { setSavingPassage(false); }
  };
  const saveHighlight = async () => {
    if (!novel || !page || !draft || !highlightComplete || savingPassage) return;
    setSavingPassage(true);
    const highlight: Annotation = { ...draft, id: crypto.randomUUID(), bookId: novel.id, page: page.number, kind: "highlight", quote: passageQuote(page.paragraphs, draft.start, draft.end), createdAt: new Date().toISOString() };
    try { await saveAnnotation(highlight); setAnnotations(previous => [...previous, highlight]); cancelHighlight(); toast("Passage highlighted. Saved for offline reading."); }
    catch (e) { toast(storageError(e)); } finally { setSavingPassage(false); }
  };
  const removePassage = async (item: Annotation) => {
    try { await remove("annotations", item.id); setAnnotations(previous => previous.filter(value => value.id !== item.id)); }
    catch (e) { toast(storageError(e)); }
  };
  const highlights = annotations.filter((item): item is PassageHighlight => item.kind === "highlight" && item.page === pageNumber);
  if (!loaded) return <div className="reader-loading"><LoaderCircle className="spin" /><p>Finding your place in the story…</p></div>;
  if (!novel) return <div className="reader-empty"><Brand /><BookOpen size={54} strokeWidth={1} /><h1>A story is waiting for you.</h1><p>Upload a novel to settle into your reading corner.</p><button className="button primary" onClick={choosePdf}>Choose a PDF<ArrowRight size={17} /></button><Link className="text-button" href="/">Back to your library</Link></div>;
  return <div className={`reader-layout ${focusMode ? "reader-focus" : ""} ${preferences.pageTransitions ? "page-transitions" : ""}`}><ReadingAtmosphere mode={preferences.readingAmbience} theme={preferences.theme} /><button className="reader-focus-toggle" aria-label={focusMode ? "Show reading controls" : "Enter focus mode"} aria-pressed={focusMode} title={focusMode ? "Show controls (Escape)" : "Focus mode: hide header and footer"} onClick={() => setFocusMode(value => !value)}>{focusMode ? <Minimize2 size={17} /> : <Maximize2 size={17} />}<span>{focusMode ? "Show controls" : "Focus mode"}</span></button><header className="reader-header"><Link href="/" className="reader-back" aria-label="Back to library"><ChevronLeft size={20} /><span>My library</span></Link><div className="reader-title"><BookOpen size={16} /><span>{novel.title}</span></div><div className="reader-header-actions"><Link className="icon-button" href="/vocabulary/" aria-label="Open vocabulary"><NotebookPen size={20} /></Link><button className="icon-button" aria-label="Reading settings" onClick={showSettings}><Settings2 size={20} /></button></div></header>
    <div className="reading-topline"><span><span className="status-dot ready" />YOUR QUIET READING TIME</span><button className="text-button" onClick={() => { setJump(String(novel.currentPage)); setNavigation(true); }}><List size={15} />Page {novel.currentPage} of {novel.pageCount}</button></div>
    <div className="reader-tools" role="group" aria-label="Reading tools"><button className={`reader-tool ${pageBookmark ? "selected" : ""}`} aria-label={pageBookmark ? "Remove page bookmark" : "Bookmark page"} aria-pressed={!!pageBookmark} disabled={!page || savingPassage || annotationBook !== novel.id} onClick={() => void toggleBookmark()}>{pageBookmark ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}{pageBookmark ? "Bookmarked" : "Bookmark page"}</button><button className={`reader-tool ${highlightMode ? "selected" : ""}`} aria-pressed={highlightMode} disabled={!page || savingPassage || annotationBook !== novel.id} onClick={() => { closeDefinition(); if (highlightMode) cancelHighlight(); else setHighlightMode(true); }}><Highlighter size={16} />Highlight passage</button><button className="reader-tool" disabled={annotationBook !== novel.id} onClick={() => { closeDefinition(); cancelHighlight(); setSavedOpen(true); }}><List size={16} />Saved places<span className="saved-count">{annotations.length}</span></button></div>
    {highlightMode && <div className="highlight-bar"><p role="status">{highlightComplete ? "Passage selected. Choose a color and save." : highlightStart ? "First word chosen. Now tap the last word." : "Tap the first word of your passage."}</p><div className="highlight-controls"><div className="highlight-colors" role="group" aria-label="Highlight color">{(["yellow", "pink", "green"] as const).map(color => <button key={color} className={`highlight-swatch ${color}`} aria-label={`${color} highlight`} aria-pressed={highlightColor === color} onClick={() => { setHighlightColor(color); setDraft(previous => previous && { ...previous, color }); }} />)}</div><button className="text-button" disabled={savingPassage} onClick={cancelHighlight}>Cancel</button><button className="text-button" disabled={!highlightComplete || !draft} onClick={() => { if (draft && page) setSelectedPassage(passageQuote(page.paragraphs, draft.start, draft.end)); }}>Explain selected lines</button><button className="button primary" disabled={!highlightComplete || savingPassage} onClick={() => void saveHighlight()}>{savingPassage ? "Saving…" : "Save highlight"}</button></div></div>}
    <div className="reading-paper"><div className="reading-book-title">{novel.title}</div><div className="reading-ornament"><span />✦<span /></div>
      {error ? <div className="reader-page-error" role="alert"><p>{error}</p><button className="button secondary" onClick={choosePdf}>Import again</button></div> : !page ? <div className="reader-loading"><LoaderCircle className="spin" /><p>Turning the page…</p></div> : <><PdfPage key={novel.id} novel={novel} page={page} zoom={preferences.pdfZoom} onWord={value => void openWord(value)} onRecognized={setPage} />{page.paragraphs.length > 0 && <details ref={transcript} key={page.number} className="reading-transcript"><summary>Reading text &amp; highlights</summary><div ref={content} className={`reading-content ${preferences.font} ${highlightMode ? "highlighting" : ""}`} style={{ fontSize: `${preferences.fontSize}px`, lineHeight: preferences.lineHeight }} onPointerDown={startPress} onPointerMove={movePress} onPointerUp={finishPress} onPointerCancel={cancelPress} onPointerLeave={leavePress} onClick={showWord} onContextMenu={highlightMode ? showHeldWord : undefined} onDoubleClick={highlightMode ? undefined : event => allowReadingSelection(event.currentTarget)}>
        <ReadingText paragraphs={page.paragraphs} highlights={highlights} draft={draft} />
      </div></details>}</>}
      <div className="printed-page-number">{novel.currentPage}</div>
    </div>
    <div className="reader-extras"><span><Fingerprint size={17} />Tap for meaning. Hold to copy or select a sentence.</span><form className="inline-lookup" onSubmit={lookupTyped}><Search size={15} /><input ref={lookupInput} aria-label="Look up a word" placeholder="Or look up a word…" value={keyboardWord} maxLength={80} onChange={e => setKeyboardWord(e.target.value)} /><button className="icon-button" type="submit" aria-label="Find meaning"><ArrowRight size={16} /></button></form></div>
    <footer className="reader-footer"><div className="reader-progress"><span style={{ width: `${novel.currentPage / novel.pageCount * 100}%` }} /></div><div className="reader-footer-inner"><button className="page-turn" aria-label="Previous page" disabled={novel.currentPage <= 1} onClick={() => go(novel.currentPage - 1)}><ChevronLeft size={19} /><span>Previous</span></button><div className="page-center-controls"><button className="page-location" aria-label="Go to page" onClick={() => { setJump(String(novel.currentPage)); setNavigation(true); }}><span>{novel.currentPage} <i>/ {novel.pageCount}</i></span><small>{Math.round(novel.currentPage / novel.pageCount * 100)}% THROUGH YOUR STORY</small></button><div className="pdf-zoom-controls" role="group" aria-label="PDF zoom"><button className="icon-button" aria-label="Zoom out" disabled={preferences.pdfZoom <= .75} onClick={() => changeZoom(preferences.pdfZoom - .25)}><Minus size={15} /></button><button className="zoom-percentage" aria-label="Reset PDF zoom" title="Reset to fit page" onClick={() => changeZoom(1)}>{Math.round(preferences.pdfZoom * 100)}%</button><button className="icon-button" aria-label="Zoom in" disabled={preferences.pdfZoom >= 3} onClick={() => changeZoom(preferences.pdfZoom + .25)}><Plus size={15} /></button></div></div><button className="page-turn" aria-label="Next page" disabled={novel.currentPage >= novel.pageCount} onClick={() => go(novel.currentPage + 1)}><span>Next page</span><ChevronRight size={19} /></button></div></footer>
    <SelectionActions onSelect={closeDefinition} onExplain={text => { closeDefinition(); setSelectedPassage(text); }} />
    {anchor && <WordDefinitionPopup key={anchor.token} anchor={anchor} onClose={closeDefinition} />}
    {selectedPassage && <PassageExplanation text={selectedPassage} onClose={() => setSelectedPassage(null)} />}
    {savedOpen && <SavedPassages annotations={annotations} onClose={() => setSavedOpen(false)} onRemove={removePassage} onVisit={item => { setSavedOpen(false); setDestination(item); go(item.page); }} />}
    {navigation && <Dialog title="Find your place" onClose={() => setNavigation(false)}><form onSubmit={e => { e.preventDefault(); const number = Number(jump); if (Number.isInteger(number)) go(number); }}><label className="field-label" htmlFor="page-jump">Go to page <span>1–{novel.pageCount}</span></label><div className="jump-row"><input id="page-jump" type="number" min="1" max={novel.pageCount} step="1" value={jump} onChange={e => setJump(e.target.value)} required /><button className="button primary" type="submit">Go<ArrowRight size={17} /></button></div></form>{novel.outline.length ? <div className="contents"><h3>Table of contents</h3><input aria-label="Search chapters" placeholder="Find a chapter…" value={search} onChange={e => setSearch(e.target.value)} /><div className="contents-list">{novel.outline.filter(item => item.title.toLowerCase().includes(search.toLowerCase())).map((item, index) => <button key={index} onClick={() => go(item.page)}><span>{item.title}</span><small>{item.page}</small></button>)}</div></div> : <p className="small muted">This PDF doesn’t have a table of contents. You can jump to any page above.</p>}</Dialog>}
  </div>;
}
