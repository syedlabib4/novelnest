"use client";
import { useState } from "react";
import { CheckCircle2, CloudOff, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { useApp } from "./AppProvider";
import { Dialog } from "./Dialog";
import { storageError } from "@/lib/storage";
import type { BookSummary } from "@/lib/types";
import { BookCover } from "./BookCover";
import { OfflineStatus } from "./OfflineStatus";

export function Bookshelf() {
  const { books, openBook, removeBook, toast, choosePdf, cloudError, cloudLoading, workPending } = useApp();
  const [removing, setRemoving] = useState<BookSummary | null>(null);
  const [busy, setBusy] = useState(false), [opening, setOpening] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const remove = async () => {
    if (!removing || busy) return;
    setBusy(true);
    try { await removeBook(removing.id); setRemoving(null); toast("Book removed. Your other stories and vocabulary are safe."); }
    catch (error) { toast(storageError(error)); } finally { setBusy(false); }
  };
  const visible = books.filter(book => `${book.title} ${book.filename}`.toLowerCase().includes(search.toLowerCase()));
  return <section className="bookshelf" aria-label="Your books">
    <div className="section-heading home-shelf-heading"><h2>Your books</h2><div className="home-shelf-actions"><button className="button secondary" onClick={choosePdf}><Plus size={15} />Add PDF</button><span className="home-cloud-state" role="status">{cloudError ? <><CloudOff size={15} />Saved locally</> : cloudLoading ? <><LoaderCircle size={15} className="spin" />Syncing…</> : workPending || books.some(book => !book.cloud) ? <><CloudOff size={15} />Pending sync</> : <><CheckCircle2 size={15} />Cloud synced</>}</span></div></div>
    {books.length > 3 && <input className="shelf-search" aria-label="Search your books" placeholder="Find a story on your shelf…" value={search} onChange={e => setSearch(e.target.value)} />}
    <div className="shelf-grid">{visible.map((book, index) => <article key={book.id} className={`shelf-book card tone-${index % 3}`}>
      <BookCover book={book} />
      <div className="shelf-book-details"><h3><button className="shelf-read-link" aria-label={`Read ${book.title}`} disabled={opening !== null} onClick={() => { setOpening(book.id); void openBook(book.id).finally(() => setOpening(null)); }}>{opening === book.id ? "Opening…" : book.title}</button></h3><p title={book.filename}>{book.filename}</p><span className="small muted">Page {book.currentPage} of {book.pageCount}</span>
        <OfflineStatus book={book} />
      </div><button className="icon-button shelf-remove" aria-label={`Remove ${book.title}`} onClick={() => setRemoving(book)}><Trash2 size={16} /></button>
    </article>)}</div>
    {!visible.length && <p className="empty-saved">{books.length ? "No books match your search." : "Your books will appear here. PDFs up to 50 MB · 100 MB cloud library."}</p>}
    {removing && <Dialog title="Remove this book?" onClose={() => setRemoving(null)} dismissible={!busy}><p><strong>{removing.title}</strong> will be removed {removing.cloud ? "from your cloud shelf and this device" : "from this device"}, along with its local reading progress, bookmarks, and highlights.</p><p className="muted small">Your other books will stay.</p><div className="dialog-actions"><button className="button secondary" disabled={busy} onClick={() => setRemoving(null)}>Keep book</button><button className="button danger" disabled={busy} onClick={() => void remove()}>{busy ? "Removing…" : "Remove book"}</button></div></Dialog>}
  </section>;
}
