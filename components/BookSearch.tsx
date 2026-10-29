"use client";
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Dialog } from "./Dialog";
import { getBookTextPages } from "@/lib/storage";

export function BookSearch({ bookId, onPage }: { bookId: string; onPage: (page: number) => void }) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState("");
  const [results, setResults] = useState<{ page: number; before: string; match: string; after: string }[]>([]);
  const [status, setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setResults([]);
    const term = query.trim();
    if (!term) { setStatus("Search for a word, name or phrase in this book."); return; }
    setStatus("Searching…");
    const timer = setTimeout(() => {
      void getBookTextPages(bookId).then(pages => {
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
      <input ref={input} type="search" aria-label="Search book text" placeholder="Word, name or phrase…" value={query} maxLength={200} onChange={event => setQuery(event.target.value)} />
      <p className="small muted" role="status">{status}</p>
      <div className="book-search-results">{results.map(result => <button key={result.page} onClick={() => { onPage(result.page); setOpen(false); }}><strong>Page {result.page}</strong><span>{result.before}<mark>{result.match}</mark>{result.after}</span></button>)}</div>
    </Dialog>}
  </>;
}
