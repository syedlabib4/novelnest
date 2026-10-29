"use client";
import { useState } from "react";
import { ArrowRight, LoaderCircle, Plus, Upload } from "lucide-react";
import { useApp } from "./AppProvider";
import { Shell } from "./Shell";
import { BookCover } from "./BookCover";
import { Bookshelf } from "./Bookshelf";
import { ReadingProgress } from "./ReadingProgress";

export function Library() {
  const { novel, books, loaded, choosePdf, acceptFile, openSample, openBook, cloudError, cloudLoading, retryCloud, syncLocalBooks, syncingLocal } = useApp();
  const [dragging, setDragging] = useState(false), [opening, setOpening] = useState(false);
  const featured = novel ?? [...books].sort((a, b) => (b.progressUpdatedAt ?? 0) - (a.progressUpdatedAt ?? 0))[0];
  const percent = featured ? Math.round(featured.currentPage / featured.pageCount * 100) : 0;
  return <Shell>
    <div className="home-heading"><h1>{featured ? "A good story awaits." : "Your next chapter awaits."}</h1></div>
    <section className={`home-continue card ${dragging ? "is-dragging" : ""}`} aria-label="Continue reading" onDragOver={e => { e.preventDefault(); setDragging(true); }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }} onDrop={e => { e.preventDefault(); setDragging(false); const file = e.dataTransfer.files[0]; if (file) acceptFile(file); }}>
      <h2>{featured ? "Continue reading" : "Make room for a good book"}</h2>
      {!loaded ? <div className="home-empty"><LoaderCircle className="spin" /><p>Finding your place…</p></div> : featured ? <div className="home-continue-row">
        <BookCover book={featured} />
        <div className="home-continue-details"><span className="home-format">PDF</span><h3>{featured.title}</h3><p>Page {featured.currentPage} of {featured.pageCount}</p>
          <div className="home-progress-row"><div className="progress-track" role="progressbar" aria-label="Book progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><div style={{ width: `${percent}%` }} /></div><span>{percent}%</span></div>
          <button className="button primary" disabled={opening} onClick={() => { setOpening(true); void openBook(featured.id).finally(() => setOpening(false)); }}>{opening ? "Opening…" : "Continue reading"}{opening ? <LoaderCircle size={17} className="spin" /> : <ArrowRight size={17} />}</button>
        </div>
      </div> : <div className="home-empty"><Upload size={30} strokeWidth={1.3} /><p>Bring a book or your study notes. We’ll keep your place.</p><button className="button primary" onClick={choosePdf}><Plus size={17} />Add your first PDF</button><button className="text-button" onClick={() => void openSample()}>Try a sample book<ArrowRight size={15} /></button></div>}
      {dragging && <div className="drop-overlay"><Upload size={30} /><strong>Drop your PDF here</strong></div>}
    </section>
    <ReadingProgress />
    {cloudError && <div className="cloud-sync-notice" role="alert"><p>{cloudError} Books saved on this device remain available.</p><button className="button secondary" onClick={retryCloud}>Retry cloud sync</button></div>}
    {cloudLoading && !books.length && <p className="small muted" role="status">Loading your cloud library…</p>}
    {!cloudError && !cloudLoading && books.some(book => !book.cloud) && <div className="cloud-sync-notice"><p>Some books are saved only on this device. Sync them to make them available on your other devices.</p><button className="button secondary" disabled={syncingLocal} onClick={() => void syncLocalBooks()}>{syncingLocal ? "Syncing books…" : "Sync local books"}</button></div>}
    <Bookshelf />
  </Shell>;
}
