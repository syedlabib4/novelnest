"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "./Link";
import { ArrowLeft, ArrowRight, BookOpen, ChevronLeft, ChevronRight, Fingerprint, Home, List, LoaderCircle, NotebookPen, Search, Settings2, Type, X } from "lucide-react";
import { useApp } from "./AppProvider";
import { Brand } from "./Shell";
import { Dialog } from "./Dialog";
import { WordDefinitionPopup, type WordAnchor } from "./WordDefinitionPopup";
import { getPage, savePosition, storageError } from "@/lib/storage";
import type { ReadingPage } from "@/lib/types";
import { wordAt } from "@/lib/words";

interface CaretDocument {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
}
export function Reader() {
  const { novel, setNovel, loaded, choosePdf, preferences, setPreferences, showSettings, dictionary, toast } = useApp();
  const [page, setPage] = useState<ReadingPage | null>(null), [error, setError] = useState("");
  const [anchor, setAnchor] = useState<WordAnchor | null>(null), [navigation, setNavigation] = useState(false), [jump, setJump] = useState("1"), [search, setSearch] = useState("");
  const [keyboardWord, setKeyboardWord] = useState("");
  const content = useRef<HTMLDivElement>(null), lookupInput = useRef<HTMLInputElement>(null), token = useRef(0);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const press = useRef<{ id: number; x: number; y: number } | null>(null);
  const skipClick = useRef(false);
  const current = useRef(novel); current.current = novel;
  const closeDefinition = useCallback(() => {
    setAnchor(null); window.getSelection()?.removeAllRanges();
    CSS.highlights?.delete("reader-word");
  }, []);
  const pageNumber = novel?.currentPage, bookId = novel?.id;
  useEffect(() => () => {
    clearTimeout(hold.current); press.current = null;
    CSS.highlights?.delete("reader-word");
  }, [bookId, pageNumber]);
  useEffect(() => {
    let active = true; setPage(null); setError(""); closeDefinition();
    if (!bookId || !pageNumber) return;
    getPage(pageNumber).then(value => {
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
      if ((e.target as HTMLElement).matches("input, textarea, select, button, a") || navigation || anchor) return;
      if (e.key === "ArrowRight") go((current.current?.currentPage ?? 0) + 1);
      if (e.key === "ArrowLeft") go((current.current?.currentPage ?? 0) - 1);
    }; window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [go, navigation, anchor]);
  const selectWord = (x: number, y: number) => {
    const doc = document as CaretDocument;
    const point = doc.caretPositionFromPoint?.(x, y);
    const fallback = !point ? doc.caretRangeFromPoint?.(x, y) : null;
    const node = point?.offsetNode ?? fallback?.startContainer, offset = point?.offset ?? fallback?.startOffset;
    if (!node || node.nodeType !== Node.TEXT_NODE || offset === undefined || !content.current?.contains(node)) return;
    const match = wordAt(node.textContent ?? "", offset); if (!match) return;
    const range = document.createRange(); range.setStart(node, match.start); range.setEnd(node, match.end);
    const rects = Array.from(range.getClientRects());
    const rect = rects.find(r => y >= r.top - 3 && y <= r.bottom + 3 && x >= r.left - 4 && x <= r.right + 4);
    if (!rect) return;
    // A painted highlight never activates the browser's selection toolbar.
    window.getSelection()?.removeAllRanges();
    if (CSS.highlights && typeof Highlight !== "undefined") CSS.highlights.set("reader-word", new Highlight(range));
    setAnchor({ word: match.word, rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height }, scrollY: window.scrollY, token: ++token.current });
  };
  const cancelPress = () => {
    clearTimeout(hold.current); press.current = null; skipClick.current = true;
  };
  const startPress = (event: React.PointerEvent<HTMLDivElement>) => {
    clearTimeout(hold.current);
    if (!event.isPrimary || event.button !== 0) { cancelPress(); return; }
    skipClick.current = false;
    const point = { id: event.pointerId, x: event.clientX, y: event.clientY };
    press.current = point;
    hold.current = setTimeout(() => {
      if (press.current !== point) return;
      skipClick.current = true;
      selectWord(point.x, point.y);
    }, 450);
  };
  const movePress = (event: React.PointerEvent<HTMLDivElement>) => {
    const point = press.current;
    if (point && point.id === event.pointerId && Math.hypot(event.clientX - point.x, event.clientY - point.y) > 10) cancelPress();
  };
  const finishPress = () => { clearTimeout(hold.current); press.current = null; };
  const leavePress = () => { if (press.current) cancelPress(); };
  const showWord = (event: React.MouseEvent<HTMLDivElement>) => {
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
    const rect = lookupInput.current!.getBoundingClientRect();
    setAnchor({ word: value, rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height }, scrollY: window.scrollY, token: ++token.current });
  };
  if (!loaded) return <div className="reader-loading"><LoaderCircle className="spin" /><p>Finding your place in the story…</p></div>;
  if (!novel) return <div className="reader-empty"><Brand /><BookOpen size={54} strokeWidth={1} /><h1>A story is waiting for you.</h1><p>Upload a novel to settle into your reading corner.</p><button className="button primary" onClick={choosePdf}>Choose a PDF<ArrowRight size={17} /></button><Link className="text-button" href="/">Back to your library</Link></div>;
  return <div className="reader-layout"><header className="reader-header"><Link href="/" className="reader-back" aria-label="Back to library"><ChevronLeft size={20} /><span>My library</span></Link><div className="reader-title"><BookOpen size={16} /><span>{novel.title}</span></div><div className="reader-header-actions"><Link className="icon-button" href="/vocabulary/" aria-label="Open vocabulary"><NotebookPen size={20} /></Link><button className="icon-button" aria-label="Reading settings" onClick={showSettings}><Settings2 size={20} /></button></div></header>
    <div className="reading-topline"><span><span className="status-dot ready" />YOUR QUIET READING TIME</span><button className="text-button" onClick={() => { setJump(String(novel.currentPage)); setNavigation(true); }}><List size={15} />Page {novel.currentPage} of {novel.pageCount}</button></div>
    <div className="reading-paper"><div className="reading-book-title">{novel.title}</div><div className="reading-ornament"><span />✦<span /></div>
      {error ? <div className="reader-page-error" role="alert"><p>{error}</p><button className="button secondary" onClick={choosePdf}>Import again</button></div> : !page ? <div className="reader-loading"><LoaderCircle className="spin" /><p>Turning the page…</p></div> : page.paragraphs.length ? <div ref={content} className={`reading-content ${preferences.font}`} style={{ fontSize: `${preferences.fontSize}px`, lineHeight: preferences.lineHeight }} onPointerDown={startPress} onPointerMove={movePress} onPointerUp={finishPress} onPointerCancel={cancelPress} onPointerLeave={leavePress} onClick={showWord} onContextMenu={showHeldWord} onDoubleClick={e => e.preventDefault()} onDragStart={e => e.preventDefault()}>
        {page.paragraphs.map((text, i) => /^(chapter|part|book)\s+([ivxlcdm]+|\d+)\b/i.test(text) && text.length < 100 ? <h2 key={i}>{text}</h2> : <p key={i}>{text}</p>)}
      </div> : <div className="blank-page"><BookOpen size={30} /><p>This page has no selectable text.</p><span>It may be an illustration or a scanned page. Continue to the next page.</span></div>}
      <div className="printed-page-number">{novel.currentPage}</div>
    </div>
    <div className="reader-extras"><span><Fingerprint size={17} />Tap or hold any word. Stay in the story.</span><form className="inline-lookup" onSubmit={lookupTyped}><Search size={15} /><input ref={lookupInput} aria-label="Look up a word" placeholder="Or look up a word…" value={keyboardWord} maxLength={80} onChange={e => setKeyboardWord(e.target.value)} /><button className="icon-button" type="submit" aria-label="Find meaning"><ArrowRight size={16} /></button></form></div>
    <footer className="reader-footer"><div className="reader-progress"><span style={{ width: `${novel.currentPage / novel.pageCount * 100}%` }} /></div><div className="reader-footer-inner"><button className="page-turn" disabled={novel.currentPage <= 1} onClick={() => go(novel.currentPage - 1)}><ChevronLeft size={19} /><span>Previous</span></button><button className="page-location" aria-label="Go to page" onClick={() => { setJump(String(novel.currentPage)); setNavigation(true); }}><span>{novel.currentPage} <i>/ {novel.pageCount}</i></span><small>{Math.round(novel.currentPage / novel.pageCount * 100)}% THROUGH YOUR STORY</small></button><button className="page-turn" disabled={novel.currentPage >= novel.pageCount} onClick={() => go(novel.currentPage + 1)}><span>Next page</span><ChevronRight size={19} /></button></div></footer>
    {anchor && <WordDefinitionPopup key={anchor.token} anchor={anchor} onClose={closeDefinition} />}
    {navigation && <Dialog title="Find your place" onClose={() => setNavigation(false)}><form onSubmit={e => { e.preventDefault(); const number = Number(jump); if (Number.isInteger(number)) go(number); }}><label className="field-label" htmlFor="page-jump">Go to page <span>1–{novel.pageCount}</span></label><div className="jump-row"><input id="page-jump" type="number" min="1" max={novel.pageCount} step="1" value={jump} onChange={e => setJump(e.target.value)} required /><button className="button primary" type="submit">Go<ArrowRight size={17} /></button></div></form>{novel.outline.length ? <div className="contents"><h3>Table of contents</h3><input aria-label="Search chapters" placeholder="Find a chapter…" value={search} onChange={e => setSearch(e.target.value)} /><div className="contents-list">{novel.outline.filter(item => item.title.toLowerCase().includes(search.toLowerCase())).map((item, index) => <button key={index} onClick={() => go(item.page)}><span>{item.title}</span><small>{item.page}</small></button>)}</div></div> : <p className="small muted">This PDF doesn’t have a table of contents. You can jump to any page above.</p>}</Dialog>}
  </div>;
}
