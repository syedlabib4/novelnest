"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "./Link";
import { ArrowRight, Bookmark, Download, NotebookPen, PencilLine, Search, Trash2 } from "lucide-react";
import { Shell } from "./Shell";
import { Dialog } from "./Dialog";
import { WordEditor } from "./WordEditor";
import { useApp } from "./AppProvider";
import { allVocabulary, remove, storageError } from "@/lib/storage";
import type { Vocabulary } from "@/lib/types";

export function VocabularyNotebook() {
  const { refreshVocabulary, toast } = useApp();
  const [entries, setEntries] = useState<Vocabulary[]>([]), [loaded, setLoaded] = useState(false), [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Vocabulary | null>(null), [deleting, setDeleting] = useState<Vocabulary | null>(null), [removing, setRemoving] = useState(false);
  const load = useCallback(async () => { try { setEntries(await allVocabulary()); } catch (e) { toast(storageError(e)); } finally { setLoaded(true); } }, [toast]);
  useEffect(() => { void load(); }, [load]);
  const filtered = entries.filter(entry => `${entry.word} ${entry.definition} ${entry.romanUrdu} ${entry.note}`.toLowerCase().includes(query.toLowerCase()));
  const exportEntries = (format: "json" | "csv") => {
    const columns: (keyof Vocabulary)[] = ["word", "definition", "romanUrdu", "note", "savedAt", "source", "attribution"];
    // Prevent spreadsheet formula evaluation when opening an exported CSV.
    const csvCell = (value: string) => '"' + (/^[\s]*[=+\-@]/.test(value) ? "'" : "") + value.replace(/"/g, '""') + '"';
    const data = format === "json" ? JSON.stringify({ app: "NovelNest", version: 1, exportedAt: new Date().toISOString(), words: entries }, null, 2) : "\uFEFF" + [columns.join(","), ...entries.map(entry => columns.map(column => csvCell(column === "attribution" ? JSON.stringify(entry.attribution ?? []) : String(entry[column] ?? ""))).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob([data], { type: format === "json" ? "application/json" : "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `novelnest-vocabulary-${new Date().toISOString().slice(0, 10)}.${format}`; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast(`Your ${entries.length} saved words have been exported.`);
  };
  const deleteEntry = async () => {
    if (!deleting) return; setRemoving(true);
    try { await remove("vocabulary", deleting.word); await load(); await refreshVocabulary(); setDeleting(null); toast("Word removed from your notebook. Custom meanings are kept."); } catch (e) { toast(storageError(e)); } finally { setRemoving(false); }
  };
  return <Shell><div className="page-heading"><div><span className="eyebrow">LITTLE DISCOVERIES, KEPT CLOSE</span><h1>My vocabulary<span className="heading-dot">.</span></h1></div><span className="heading-detail"><Bookmark size={16} />{entries.length} {entries.length === 1 ? "word" : "words"} made your own</span></div>
    <div className="notebook-intro"><div><h2>Every new word opens a little door.</h2><p>The words you’ve met between the pages, all in one place.</p></div><NotebookPen size={44} strokeWidth={1} /></div>
    <div className="notebook-toolbar"><label className="search-field"><Search size={18} /><input aria-label="Search vocabulary" placeholder="Find a word, meaning, or note…" value={query} onChange={e => setQuery(e.target.value)} /></label><div className="export-actions"><button className="button secondary" disabled={!entries.length} onClick={() => exportEntries("json")}><Download size={16} />Export JSON</button><button className="button secondary" disabled={!entries.length} onClick={() => exportEntries("csv")}>CSV</button></div></div>
    {!loaded ? <div className="empty-shelf"><p>Opening your notebook…</p></div> : !entries.length ? <div className="notebook-empty card"><div className="empty-book-icon"><NotebookPen size={33} strokeWidth={1.2} /></div><h2>A notebook full of possibility.</h2><p>Tap a word while reading, then choose “Save word”.<br />Your collection will grow one little discovery at a time.</p><Link href="/reader/" className="button primary">Find your next word<ArrowRight size={16} /></Link></div> : !filtered.length ? <div className="notebook-empty"><Search size={29} /><h2>No words found for “{query}”.</h2><button className="text-button" onClick={() => setQuery("")}>Clear search</button></div> : <div className="word-grid">{filtered.map(entry => <article className="word-card card" key={entry.word}><div className="word-card-top"><span className="eyebrow">{entry.source === "custom" ? "IN YOUR OWN WORDS" : "A WORD TO REMEMBER"}</span><div><button className="icon-button" aria-label={`Edit ${entry.word}`} onClick={() => setEditing(entry)}><PencilLine size={16} /></button><button className="icon-button" aria-label={`Delete ${entry.word}`} onClick={() => setDeleting(entry)}><Trash2 size={16} /></button></div></div><h2>{entry.word}</h2><p className="saved-definition">{entry.definition || "Your Roman Urdu meaning is below."}</p>{entry.romanUrdu && <div className="roman-definition"><span className="definition-label">ROMAN URDU</span><p>{entry.romanUrdu}</p></div>}{entry.note && <div className="personal-note"><span>YOUR NOTE</span><p>{entry.note}</p></div>}<div className="word-card-date"><Bookmark size={12} />Saved {new Date(entry.savedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</div></article>)}</div>}
    {editing && <WordEditor meaning={editing} existing={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />}
    {deleting && <Dialog title={`Remove “${deleting.word}”?`} onClose={() => setDeleting(null)} dismissible={!removing}><p>This removes the word from your notebook. Any custom meaning will still be available in the reader.</p><div className="dialog-actions"><button className="button secondary" onClick={() => setDeleting(null)} disabled={removing}>Keep word</button><button className="button danger" onClick={() => void deleteEntry()} disabled={removing}>{removing ? "Removing…" : "Remove word"}</button></div></Dialog>}
  </Shell>;
}
