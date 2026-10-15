"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Bookmark, BookmarkCheck, LoaderCircle, PencilLine, X } from "lucide-react";
import { lookup } from "@/lib/dictionary";
import { get, put, storageError } from "@/lib/storage";
import { normalizeWord } from "@/lib/words";
import type { Meaning, Vocabulary } from "@/lib/types";
import { useApp } from "./AppProvider";
import { WordEditor } from "./WordEditor";

export interface WordAnchor { word: string; rect: { top: number; left: number; width: number; height: number }; scrollY: number; token: number }
export function WordDefinitionPopup({ anchor, onClose }: { anchor: WordAnchor; onClose: () => void }) {
  const { toast, refreshVocabulary, dictionary } = useApp();
  const [meaning, setMeaning] = useState<Meaning | null>(null), [saved, setSaved] = useState<Vocabulary | undefined>(), [saving, setSaving] = useState(false), [editing, setEditing] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number; below: boolean; arrow: number } | null>(null);
  useEffect(() => {
    let cancelled = false; setMeaning(null); setSaved(undefined); setPosition(null);
    Promise.all([lookup(anchor.word), get<Vocabulary>("vocabulary", normalizeWord(anchor.word))]).then(([value, entry]) => { if (!cancelled) { setMeaning(value); setSaved(entry); } }).catch(error => { if (!cancelled) { toast(storageError(error)); onClose(); } });
    return () => { cancelled = true; };
  }, [anchor, toast, onClose]);
  useLayoutEffect(() => {
    const el = card.current; if (!el || editing) return;
    const place = () => {
      const view = window.visualViewport;
      const width = view?.width ?? window.innerWidth, height = view?.height ?? window.innerHeight;
      const offsetTop = view?.offsetTop ?? 0, offsetLeft = view?.offsetLeft ?? 0;
      const bounds = el.getBoundingClientRect(), margin = 12, gap = 13;
      const anchorTop = anchor.rect.top - (window.scrollY - anchor.scrollY);
      const left = Math.max(offsetLeft + margin, Math.min(anchor.rect.left + anchor.rect.width / 2 - bounds.width / 2, offsetLeft + width - bounds.width - margin));
      const above = anchorTop - bounds.height - gap;
      const below = above < offsetTop + 78;
      const top = Math.max(offsetTop + margin, Math.min(below ? anchorTop + anchor.rect.height + gap : above, offsetTop + height - bounds.height - margin));
      setPosition({ top, left, below, arrow: Math.max(20, Math.min(bounds.width - 20, anchor.rect.left + anchor.rect.width / 2 - left)) });
    };
    const scroll = (event: Event) => { if (!el.contains(event.target as Node)) place(); };
    place(); const observer = new ResizeObserver(place); observer.observe(el);
    window.addEventListener("scroll", scroll, true);
    return () => { observer.disconnect(); window.removeEventListener("scroll", scroll, true); };
  }, [anchor, meaning, editing]);
  useEffect(() => {
    const dismiss = (event: Event) => { if (!editing && !card.current?.contains(event.target as Node)) onClose(); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape" && !editing) onClose(); };
    document.addEventListener("pointerdown", dismiss); document.addEventListener("keydown", key);
    window.addEventListener("resize", onClose);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", key); window.removeEventListener("resize", onClose); };
  }, [onClose, editing]);
  const save = async () => {
    if (!meaning) return; setSaving(true);
    try { const value = { ...meaning, note: "", savedAt: new Date().toISOString() }; await put("vocabulary", meaning.word, value); setSaved(value); await refreshVocabulary(); toast(`“${meaning.word}” is tucked into your vocabulary.`); } catch (error) { toast(storageError(error)); } finally { setSaving(false); }
  };
  if (editing && meaning) return <WordEditor meaning={meaning} existing={saved} onClose={onClose} onSaved={onClose} />;
  return <div ref={card} className={`word-popup ${position?.below ? "below" : "above"}`} role="dialog" aria-label={`Meaning of ${anchor.word}`} style={{ top: position?.top ?? 0, left: position?.left ?? 12, visibility: position ? "visible" : "hidden", "--arrow-left": `${position?.arrow ?? 40}px` } as React.CSSProperties}>
    <div className="word-popup-heading"><span className="eyebrow">A LITTLE CLARITY</span><button className="icon-button" aria-label="Close definition" onClick={onClose}><X size={17} /></button></div>
    <h2>{meaning?.word ?? anchor.word}</h2>
    {!meaning ? <div className="lookup-loading" role="status"><LoaderCircle className="spin" size={16} />Finding its meaning…</div> : <><div className="definition-scroll">{meaning.matchedWord && <span className="word-form">From “{meaning.matchedWord}” · suggested base form</span>}{meaning.definition ? <><span className="definition-label">ENGLISH</span><p>{meaning.definition}</p></> : <p className="missing-definition">Meaning not available offline{dictionary.state !== "ready" && ". Your dictionary download isn’t complete yet"}.</p>}{meaning.romanUrdu && <div className="roman-definition"><span className="definition-label">ROMAN URDU</span><p>{meaning.romanUrdu}</p></div>}</div>
      <div className="word-popup-actions">{meaning.definition || meaning.romanUrdu ? <button className={`button ${saved ? "saved-button" : "primary"}`} disabled={!!saved || saving} onClick={() => void save()}>{saved ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}{saved ? "Word saved" : "Save word"}</button> : null}<button className="text-button" onClick={() => setEditing(true)}><PencilLine size={14} />{meaning.definition ? "Edit meaning" : "Add your meaning"}</button></div><span className="definition-source">{meaning.source === "unavailable" ? "Your words, in your own words." : meaning.source === "custom" ? "Your personal meaning · on this device" : `${meaning.source} · offline`}</span></>}
  </div>;
}
