"use client";
import { useState } from "react";
import Link from "./Link";
import { ArrowDownToLine, ArrowRight, BookOpen, BookOpenText, Check, CheckCircle2, ChevronRight, FileText, Fingerprint, Hand, Leaf, LoaderCircle, LockKeyhole, NotebookPen, Plus, RefreshCw, Sparkles, Upload, WifiOff } from "lucide-react";
import { useApp } from "./AppProvider";
import { Shell } from "./Shell";
import { BookIllustration } from "./BookIllustration";
import { Bookshelf } from "./Bookshelf";
import { ReadingProgress } from "./ReadingProgress";

export function Library() {
  const { novel, books, loaded, choosePdf, acceptFile, openSample } = useApp();
  const [dragging, setDragging] = useState(false);
  return <Shell><div className="page-heading"><div><span className="eyebrow">A QUIET CORNER, JUST FOR YOU</span><h1>My library<span className="heading-dot">.</span></h1></div><span className="heading-detail"><Leaf size={16} />A good day for a good book</span></div>
    <section className={`welcome-card ${dragging ? "dragging" : ""}`} aria-label="Upload your novel" onDragOver={e => { e.preventDefault(); setDragging(true); }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }} onDrop={e => { e.preventDefault(); setDragging(false); const file = e.dataTransfer.files[0]; if (file) acceptFile(file); }}>
      <div className="welcome-copy"><span className="hero-kicker"><span />YOUR NEXT CHAPTER STARTS HERE</span><h2>A little escape.<br />A world of <em>words.</em></h2><p>Get lost in a story, never in a word.<br className="desktop-break" /> Your novels and their meanings, together in one cozy place.</p><button className="button primary upload-button" disabled={!loaded} onClick={choosePdf}><Plus size={20} />{novel ? "Upload a new novel" : "Upload your novel"}<ArrowRight size={18} /></button><div className="upload-caption"><LockKeyhole size={12} />PDF up to 50 MB · Two-book cloud shelf</div></div>
      <div className="hero-art"><BookIllustration /><span className="art-caption">a whole world between the pages</span></div>
      {dragging && <div className="drop-overlay"><Upload size={38} /><strong>Drop your next adventure here</strong><span>One PDF. Endless possibilities.</span></div>}
    </section>
    <ReadingProgress />
    <div className="library-grid"><section className="current-section"><div className="section-heading"><h2>{novel ? "Pick up where you left off" : "Your reading shelf"}</h2><span className="subtle-label">{books.length ? `${books.length} ${books.length === 1 ? "NOVEL" : "NOVELS"}` : "A FRESH START"}</span></div>
      {!loaded ? <div className="empty-shelf"><LoaderCircle className="spin" /><p>Finding your bookmark…</p></div> : novel ? <article className="current-book card"><div className="book-cover"><span className="cover-author">YOUR PERSONAL EDITION</span><BookOpenText size={30} strokeWidth={1} /><h3>{novel.title}</h3><span className="cover-rule" /><span className="cover-bottom">A NOVEL TO GET LOST IN</span></div><div className="book-details"><span className="reading-badge"><span />{novel.currentPage === novel.pageCount ? "LAST PAGE" : "CURRENTLY READING"}</span><h3>{novel.title}</h3><p className="book-file"><FileText size={13} /><span>{novel.filename}</span></p><div className="book-progress-label"><span>Page {novel.currentPage} of {novel.pageCount}</span><strong>{Math.round(novel.currentPage / novel.pageCount * 100)}%</strong></div><div className="progress-track"><div style={{ width: `${novel.currentPage / novel.pageCount * 100}%` }} /></div><div className="book-actions"><Link href="/reader/" className="button primary"><BookOpen size={17} />Continue reading<ArrowRight size={16} /></Link><button className="text-button" onClick={choosePdf}><Plus size={14} />Add another novel</button></div></div></article> : <div className="empty-shelf card"><div className="empty-book-icon"><BookOpen size={31} strokeWidth={1.4} /><span><Plus size={13} /></span></div><h3>A space for your next favorite.</h3><p>Your novel will be right here, with a bookmark<br />waiting whenever you come back.</p><button className="text-button" onClick={() => void openSample()}>Try a little reading first<ArrowRight size={15} /></button><span className="sample-label">A free excerpt from Pride and Prejudice</span></div>}
    </section></div>
    <Bookshelf />

  </Shell>;
}
