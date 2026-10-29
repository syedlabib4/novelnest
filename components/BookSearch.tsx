"use client";
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Dialog } from "./Dialog";
import { getBookTextPages, get } from "@/lib/storage";
import { ensureBookIndexed } from "@/lib/book-indexing";
import type { Novel } from "@/lib/types";

export function BookSearch({ bookId, onPage }: { bookId: string; onPage: (page: number) => void }) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState("");
  const [results, setResults] = useState<{ page: number; before: string; match: string; after: string }[]>([]);
  const [status, setStatus] = useState("");
  const [hit, setHit] = useState<{ page: number; term: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!hit || !CSS.highlights) return;
    let frame = 0;
    const paint = () => {
      CSS.highlights.delete("book-search");
      const root = document.querySelector(`[data-book-page="${hit.page}"] .pdf-text-layer`);
      const ocr = document.querySelector(`[data-book-page="${hit.page}"] .pdf-ocr-layer`);
      const layer = ocr ?? root; if (!layer) return;
      const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
      const positions: { node: Node; offset: number }[] = [];
      let text = "", node: Node | null;
      while ((node = walker.nextNode())) {
        const value = node.textContent ?? "";
        for (let i = 0; i < value.length; i++) {
          const char = /\s/.test(value[i]) ? " " : value[i];
          if (char === " " && text.endsWith(" ")) continue;
          text += char; positions.push({ node, offset: i });
        }
        if (!text.endsWith(" ") && value.length) { text += " "; positions.push({ node, offset: value.length }); }
      }
      const term = hit.term.toLowerCase().replace(/\s+/g, " "), lower = text.toLowerCase(), ranges: Range[] = [];
      let start = lower.indexOf(term);
      while (start >= 0 && ranges.length < 1000) {
        const first = positions[start], last = positions[start + term.length - 1];
        if (first && last) { const range = document.createRange(); range.setStart(first.node, first.offset); range.setEnd(last.node, Math.min(last.offset + 1, last.node.textContent?.length ?? 0)); ranges.push(range); }
        start = lower.indexOf(term, start + term.length);
      }
      CSS.highlights.set("book-search", new Highlight(...ranges));
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(paint); };
    const observer = new MutationObserver(schedule);
    const book = document.querySelector(".vertical-book");
    if (book) observer.observe(book, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-rendered"] });
    schedule();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); CSS.highlights.delete("book-search"); };
  }, [hit, bookId]);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setResults([]);
    const term = query.trim();
    if (!term) { setStatus("Search for a word, name or phrase in this book."); return; }
    setStatus("Searching…");
    const timer = setTimeout(() => {
      void (async () => { const book = await get<Novel>("books", bookId); if (book) await ensureBookIndexed(book, undefined, setStatus); return getBookTextPages(bookId); })().then(pages => {
        if (cancelled) return;
        const matches: typeof results = [];
        for (const page of pages) {
          const text = page.paragraphs.join(" ").replace(/\s+/g, " ");
          const at = text.toLowerCase().indexOf(term.toLowerCase());
          if (at >= 0) matches.push({ page: page.number, before: (at > 65 ? "…" : "") + text.slice(Math.max(0, at - 65), at), match: text.slice(at, at + term.length), after: text.slice(at + term.length, at + term.length + 110) + (at + term.length + 110 < text.length ? "…" : "") });
        }
        setResults(matches); setStatus(matches.length ? `${matches.length} matching ${matches.length === 1 ? "page" : "pages"}` : "No matches in the readable text. Scanned pages need text recognition first.");
      }).catch(() => { if (!cancelled) setStatus("Couldn’t search this book. Please try again."); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [bookId, open, query]);
  return <>
    <button className="book-search-toggle icon-button" aria-label="Search this book" onClick={() => setOpen(true)}><Search size={19} /></button>
    {open && <Dialog title="Search this book" onClose={() => setOpen(false)}>
      <input ref={input} type="search" aria-label="Search book text" placeholder="Word, name or phrase…" value={query} maxLength={200} onChange={event => { setQuery(event.target.value); setHit(null); }} />
      <p className="small muted" role="status">{status}</p>
      <div className="book-search-results">{results.map(result => <button key={result.page} onClick={() => { setHit({ page: result.page, term: query.trim() }); onPage(result.page); setOpen(false); }}><strong>Page {result.page}</strong><span>{result.before}<mark>{result.match}</mark>{result.after}</span></button>)}</div>
    </Dialog>}
  </>;
}
