"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, LoaderCircle, Minus, Plus, Settings2 } from "lucide-react";
import { useApp } from "./AppProvider";
import { Brand } from "./Shell";
import { Dialog } from "./Dialog";
import { WordDefinitionPopup, type WordAnchor } from "./WordDefinitionPopup";
import { getPage, savePosition, storageError } from "@/lib/storage";
import { VerticalBook, type VerticalBookHandle } from "./VerticalBook";
import { BookChat } from "./BookChat";
import { syncRecognizedPage } from "@/lib/cloud-books";
import { endsSentence, extendPageContext } from "@/lib/context";
import { PassageExplanation } from "./PassageExplanation";
import { SelectionActions } from "./SelectionActions";
import { beginWordLookup } from "@/lib/reader-interaction";
import { useReadingClock } from "./useReadingClock";
import { ReadingAtmosphere } from "./ReadingAtmosphere";

export function Reader() {
  const { novel, setNovel, loaded, choosePdf, preferences, setPreferences, showSettings, toast } = useApp();
  useReadingClock(Boolean(loaded && novel));
  const [anchor, setAnchor] = useState<WordAnchor | null>(null), [navigation, setNavigation] = useState(false), [jump, setJump] = useState("1"), [search, setSearch] = useState("");
  const [selectedPassage, setSelectedPassage] = useState<string | null>(null);
  const vertical = useRef<VerticalBookHandle>(null), token = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastPosition = useRef<{ id: string; number: number; offset: number } | null>(null);
  const current = useRef(novel); current.current = novel;
  const closeDefinition = useCallback(() => { token.current++; setAnchor(null); CSS.highlights?.delete("reader-word"); }, []);
  const openWord = useCallback(async (value: Omit<WordAnchor, "token">, sourcePage = current.current?.currentPage ?? 1) => {
    beginWordLookup();
    const id = ++token.current, book = current.current; let context = value.context;
    if (book && context && (context.atPageStart || (context.atPageEnd && !endsSentence(context.sentence)))) {
      try {
        const [previous, next] = await Promise.all([
          context.atPageStart && sourcePage > 1 ? getPage(book.id, sourcePage - 1) : undefined,
          context.atPageEnd && !endsSentence(context.sentence) && sourcePage < book.pageCount ? getPage(book.id, sourcePage + 1) : undefined,
        ]);
        context = extendPageContext(context, value.word, previous?.paragraphs.at(-1), next?.paragraphs[0]);
      } catch { /* An unavailable adjacent page leaves the context marked partial. */ }
    }
    if (id === token.current) setAnchor({ ...value, context, token: id });
  }, []);
  const bookId = novel?.id;
  useEffect(() => {
    if (!bookId) return;
    const fullscreen = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.metaKey || event.key.toLowerCase() !== "f" || event.isComposing) return;
      event.preventDefault();
      if (event.repeat) return;
      const action = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen?.();
      if (!action) { toast("Use F11 to enter fullscreen in this browser."); return; }
      void action.catch(() => toast("Fullscreen could not open. Try F11 instead."));
    };
    window.addEventListener("keydown", fullscreen);
    return () => window.removeEventListener("keydown", fullscreen);
  }, [bookId, toast]);
  useEffect(() => {
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => { history.scrollRestoration = previous; };
  }, []);
  useEffect(() => { closeDefinition(); setSelectedPassage(null); }, [bookId, closeDefinition]);
  useEffect(() => () => { CSS.highlights?.delete("reader-word"); }, []);
  useEffect(() => {
    const lookup = (event: Event) => {
      const word = (event as CustomEvent<string>).detail;
      if (typeof word === "string" && word.trim()) void openWord({ word: word.trim().slice(0, 80), rect: { top: 70, left: Math.max(12, innerWidth - 460), width: 100, height: 20 }, scrollY: window.scrollY });
    };
    window.addEventListener("novelnest-lookup", lookup); return () => window.removeEventListener("novelnest-lookup", lookup);
  }, [openWord]);
  const onPosition = useCallback((number: number, offset: number) => {
    const book = current.current; if (!book) return;
    lastPosition.current = { id: book.id, number, offset };
    setNovel(previous => previous && previous.currentPage !== number ? { ...previous, currentPage: number, scroll: offset } : previous);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { void savePosition(book.id, number, offset).catch(e => toast(storageError(e))); }, 350);
  }, [setNovel, toast]);
  useEffect(() => {
    const flush = () => { const position = lastPosition.current; if (position) void savePosition(position.id, position.number, position.offset).catch(() => {}); };
    const hidden = () => { if (document.hidden) flush(); };
    window.addEventListener("pagehide", flush); document.addEventListener("visibilitychange", hidden);
    return () => { clearTimeout(saveTimer.current); window.removeEventListener("pagehide", flush); document.removeEventListener("visibilitychange", hidden); flush(); };
  }, [bookId]);
  const go = useCallback((number: number) => {
    const book = current.current; if (!book || number < 1 || number > book.pageCount) return;
    vertical.current?.go(number, 0, preferences.pageTransitions);
    setNovel(previous => previous && { ...previous, currentPage: number, scroll: 0 });
    void savePosition(book.id, number, 0).catch(e => toast(storageError(e)));
    setNavigation(false); closeDefinition();
  }, [setNovel, toast, closeDefinition, preferences.pageTransitions]);
  const changeZoom = (value: number) => { closeDefinition(); window.getSelection()?.removeAllRanges(); setPreferences({ ...preferences, pdfZoom: Math.max(.75, Math.min(3, value)) }); };
  if (!loaded) return <div className="reader-loading"><LoaderCircle className="spin" /><p>Finding your place in the story…</p></div>;
  if (!novel) return <div className="reader-empty"><Brand /><BookOpen size={54} strokeWidth={1} /><h1>A story is waiting for you.</h1><p>Upload a book to start reading.</p><button className="button primary" onClick={choosePdf}>Choose a PDF<ArrowRight size={17} /></button></div>;
  return <div className={"reader-layout " + (preferences.pageTransitions ? "page-transitions" : "")}>
    <ReadingAtmosphere mode={preferences.readingAmbience} theme={preferences.theme} />
    <header className="reader-header"><div className="reader-header-actions"><button className="icon-button" aria-label="Reading settings" onClick={showSettings}><Settings2 size={20} /></button></div></header>
    <main className="reading-paper" aria-label={novel.title}>
      <VerticalBook key={novel.id} ref={vertical} novel={novel} zoom={preferences.pdfZoom} activePage={novel.currentPage} afterPage={null} onPosition={onPosition} onWord={(value, number) => { onPosition(number, vertical.current?.offset(number) ?? 0); void openWord(value, number); }} onRecognized={value => { if (novel.cloud) void syncRecognizedPage(novel.id, value).catch(() => toast("Recognized text is saved offline. Its cloud copy could not be updated yet.")); }} />
    </main>
    <footer className="reader-footer"><div className="reader-footer-inner"><div className="page-center-controls">
      <button className="page-location" aria-label="Go to page" onClick={() => { setJump(String(novel.currentPage)); setNavigation(true); }}><span>{novel.currentPage} <i>/ {novel.pageCount}</i></span></button>
      <div className="pdf-zoom-controls" role="group" aria-label="PDF zoom"><button className="icon-button" aria-label="Zoom out" disabled={preferences.pdfZoom <= .75} onClick={() => changeZoom(preferences.pdfZoom - .25)}><Minus size={15} /></button><button className="zoom-percentage" aria-label="Reset PDF zoom" title="Reset to fit width" onClick={() => changeZoom(1)}>{Math.round(preferences.pdfZoom * 100)}%</button><button className="icon-button" aria-label="Zoom in" disabled={preferences.pdfZoom >= 3} onClick={() => changeZoom(preferences.pdfZoom + .25)}><Plus size={15} /></button></div>
    </div></div></footer>
    <BookChat key={novel.id} novel={novel} onPage={go} />
    <SelectionActions onSelect={closeDefinition} onExplain={text => { closeDefinition(); setSelectedPassage(text); }} />
    {anchor && <WordDefinitionPopup key={anchor.token} anchor={anchor} onClose={closeDefinition} />}
    {selectedPassage && <PassageExplanation text={selectedPassage} onClose={() => setSelectedPassage(null)} />}
    {navigation && <Dialog title="Find your place" onClose={() => setNavigation(false)}><form onSubmit={e => { e.preventDefault(); const number = Number(jump); if (Number.isInteger(number)) go(number); }}><label className="field-label" htmlFor="page-jump">Go to page <span>1–{novel.pageCount}</span></label><div className="jump-row"><input id="page-jump" type="number" min="1" max={novel.pageCount} step="1" value={jump} onChange={e => setJump(e.target.value)} required /><button className="button primary" type="submit">Go<ArrowRight size={17} /></button></div></form>{novel.outline.length > 0 && <div className="contents"><h3>Table of contents</h3><input aria-label="Search chapters" placeholder="Find a chapter…" value={search} onChange={e => setSearch(e.target.value)} /><div className="contents-list">{novel.outline.filter(item => item.title.toLowerCase().includes(search.toLowerCase())).map((item, index) => <button key={index} onClick={() => go(item.page)}><span>{item.title}</span><small>{item.page}</small></button>)}</div></div>}</Dialog>}
  </div>;
}
