"use client";
import { useState } from "react";
import { ArrowRight, BookOpen, Trash2 } from "lucide-react";
import { useApp } from "./AppProvider";
import { Dialog } from "./Dialog";
import { storageError } from "@/lib/storage";
import type { BookSummary } from "@/lib/types";

export function Bookshelf() {
  const { books, novel, openBook, removeBook, toast } = useApp();
  const [removing, setRemoving] = useState<BookSummary | null>(null);
  const [busy, setBusy] = useState(false), [opening, setOpening] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const remove = async () => {
    if (!removing || busy) return;
    setBusy(true);
    try { await removeBook(removing.id); setRemoving(null); toast("Book removed. Your other stories and vocabulary are safe."); }
    catch (error) { toast(storageError(error)); } finally { setBusy(false); }
  };
  if (!books.length) return null;
  const visible = books.filter(book => `${book.title} ${book.filename}`.toLowerCase().includes(search.toLowerCase()));
  return <section className="bookshelf" aria-label="Your books">
    <div className="section-heading"><div><h2>All your stories</h2><p className="muted small">A place for every book. A bookmark for every return.</p></div><span className="subtle-label">{books.length} {books.length === 1 ? "BOOK" : "BOOKS"} · YOUR SHELF</span></div>
    {books.length > 3 && <input className="shelf-search" aria-label="Search your books" placeholder="Find a story on your shelf…" value={search} onChange={e => setSearch(e.target.value)} />}
    <div className="shelf-grid">{visible.map((book, index) => <article key={book.id} className={`shelf-book card tone-${index % 3}`}>
      <div className="shelf-spine"><BookOpen size={24} strokeWidth={1.3} /></div>
      <div className="shelf-book-details"><span className="eyebrow">{book.id === novel?.id ? "CURRENTLY READING" : book.cloud ? "ON YOUR CLOUD SHELF" : "SAVED OFFLINE"}</span><h3>{book.title}</h3><p title={book.filename}>{book.filename}</p><span className="small muted">Page {book.currentPage} of {book.pageCount}</span><div className="progress-track"><div style={{ width: `${book.currentPage / book.pageCount * 100}%` }} /></div>
        <button className="text-button" aria-label={`Read ${book.title}`} disabled={opening !== null} onClick={() => { setOpening(book.id); void openBook(book.id).finally(() => setOpening(null)); }}>{opening === book.id ? "Opening…" : book.currentPage > 1 ? "Continue reading" : "Open book"}<ArrowRight size={14} /></button>
      </div><button className="icon-button shelf-remove" aria-label={`Remove ${book.title}`} onClick={() => setRemoving(book)}><Trash2 size={16} /></button>
    </article>)}</div>
    {!visible.length && <p className="empty-saved">No books match your search.</p>}
    {removing && <Dialog title="Remove this book?" onClose={() => setRemoving(null)} dismissible={!busy}><p><strong>{removing.title}</strong> will be removed {removing.cloud ? "from your cloud shelf and this device" : "from this device"}, along with its local reading progress, bookmarks, and highlights.</p><p className="muted small">Your other books will stay.</p><div className="dialog-actions"><button className="button secondary" disabled={busy} onClick={() => setRemoving(null)}>Keep book</button><button className="button danger" disabled={busy} onClick={() => void remove()}>{busy ? "Removing…" : "Remove book"}</button></div></Dialog>}
  </section>;
}
