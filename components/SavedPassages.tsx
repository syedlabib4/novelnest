"use client";
import { useState } from "react";
import { Bookmark, Highlighter, Trash2 } from "lucide-react";
import { Dialog } from "./Dialog";
import type { Annotation } from "@/lib/types";

export function SavedPassages({ annotations, onClose, onVisit, onRemove }: { annotations: Annotation[]; onClose: () => void; onVisit: (item: Annotation) => void; onRemove: (item: Annotation) => Promise<void> }) {
  const [filter, setFilter] = useState<"bookmark" | "highlight">("bookmark");
  const [busy, setBusy] = useState<string | null>(null);
  const visible = annotations.filter(item => item.kind === filter);
  return <Dialog title="Your saved places" onClose={onClose}>
    <div className="saved-tabs" role="group" aria-label="Saved places type">{(["bookmark", "highlight"] as const).map(kind => <button key={kind} className={kind === filter ? "selected" : ""} aria-pressed={kind === filter} onClick={() => setFilter(kind)}>{kind === "bookmark" ? <Bookmark size={16} /> : <Highlighter size={16} />}{kind === "bookmark" ? "Bookmarks" : "Highlights"}<span>{annotations.filter(item => item.kind === kind).length}</span></button>)}</div>
    <p className="small muted">Saved in this book, on this device. Ready whenever you are.</p>
    {visible.length ? <div className="saved-passages">{visible.map(item => <article className="saved-passage" key={item.id}><button className="saved-passage-visit" onClick={() => onVisit(item)}><span className="eyebrow">PAGE {item.page}{item.kind === "highlight" && <i className={`highlight-dot ${item.color}`} />}</span><p>{item.quote || "A little place to return to."}</p><span className="small">Return to this {item.kind === "bookmark" ? "page" : "passage"} →</span></button><button className="icon-button" aria-label={`Remove ${item.kind} on page ${item.page}`} disabled={busy !== null} onClick={() => { setBusy(item.id); void onRemove(item).finally(() => setBusy(null)); }}><Trash2 size={16} /></button></article>)}</div> : <div className="empty-saved">{filter === "bookmark" ? <Bookmark size={28} /> : <Highlighter size={28} />}<p>{filter === "bookmark" ? "Keep a page close." : "A line worth remembering."}</p><span>{filter === "bookmark" ? "Use Bookmark page in the reader to save a place." : "Choose Highlight passage, then tap its first and last words."}</span></div>}
  </Dialog>;
}
