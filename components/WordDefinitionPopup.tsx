"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Bookmark, BookmarkCheck, Copy, LoaderCircle, PencilLine, Search, X } from "lucide-react";
import { lookup } from "@/lib/dictionary";
import { get, put, storageError } from "@/lib/storage";
import { normalizeWord } from "@/lib/words";
import type { Meaning, Vocabulary } from "@/lib/types";
import { useApp } from "./AppProvider";
import { WordEditor } from "./WordEditor";
import { lookupOnline, lookupGemini } from "@/lib/online-dictionary";
import { WordAiHelp } from "./WordAiHelp";
import { ContextualMeaning } from "./ContextualMeaning";
import type { ReadingContext } from "@/lib/context";

export interface WordAnchor { word: string; context?: ReadingContext; rect: { top: number; left: number; width: number; height: number }; scrollY: number; token: number }
export function WordDefinitionPopup({ anchor, onClose }: { anchor: WordAnchor; onClose: () => void }) {
  const { toast, refreshVocabulary, dictionary, online, preferences } = useApp();
  const [meaning, setMeaning] = useState<Meaning | null>(null), [saved, setSaved] = useState<Vocabulary | undefined>(), [saving, setSaving] = useState(false), [editing, setEditing] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number; below: boolean; arrow: number } | null>(null);
  const [onlineLoading, setOnlineLoading] = useState(false), [onlineError, setOnlineError] = useState("");
  const [onlineStage, setOnlineStage] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false; const controller = new AbortController();
    setMeaning(null); setSaved(undefined); setPosition(null); setOnlineLoading(false); setOnlineError("");
    void (async () => {
      try {
        const [value, entry] = await Promise.all([lookup(anchor.word), get<Vocabulary>("vocabulary", normalizeWord(anchor.word))]);
        if (cancelled) return; setMeaning(value); setSaved(entry);
        // Missing definitions stay local until the reader explicitly asks.
        if (value.source !== "unavailable" || retry === 0 || !online || !preferences.onlineLookup) return;
        setOnlineLoading(true); setOnlineStage("Checking the free dictionary…");
        try {
          let result: Meaning | null = null;
          let dictionaryError = "";
          try { result = await lookupOnline(anchor.word, controller.signal); } catch (error) { if (controller.signal.aborted) throw error; dictionaryError = error instanceof Error ? error.message : "The online dictionary is unavailable."; }
          if (cancelled) return;
          if (!result && preferences.aiLookup) { setOnlineStage("Asking Gemini for a little clarity…"); result = await lookupGemini(anchor.word, controller.signal); }
          if (cancelled) return;
          if (result) {
            setMeaning(result);
            try { await put("state", `online-meaning:${result.word}`, result); } catch { if (!cancelled) toast("Definition found, but it couldn’t be saved for offline use. Check your device storage."); }
          } else setOnlineError(dictionaryError || "No reliable meaning was found online. You can add your own meaning.");
        } catch (error) { if (!cancelled) setOnlineError(error instanceof Error ? error.message : "Online lookup is unavailable. Please try again."); }
        finally { if (!cancelled) setOnlineLoading(false); }
      } catch (error) { if (!cancelled) { toast(storageError(error)); onClose(); } }
    })();
    return () => { cancelled = true; controller.abort(); };
  }, [anchor, toast, onClose, dictionary.state, online, preferences.onlineLookup, preferences.aiLookup, retry]);
  useLayoutEffect(() => {
    const el = card.current; if (!el || editing) return;
    const place = () => {
      const view = window.visualViewport;
      const width = view?.width ?? window.innerWidth, height = view?.height ?? window.innerHeight;
      const offsetTop = view?.offsetTop ?? 0, offsetLeft = view?.offsetLeft ?? 0;
      const mobile = width <= 640;
      el.style.width = `${Math.min(mobile ? 520 : 420, width - 24)}px`;
      const bounds = el.getBoundingClientRect(), margin = 12, gap = 13;
      const anchorTop = anchor.rect.top - (window.scrollY - anchor.scrollY);
      const left = Math.max(offsetLeft + margin, Math.min(anchor.rect.left + anchor.rect.width / 2 - bounds.width / 2, offsetLeft + width - bounds.width - margin));
      const aboveRoom = Math.max(0, anchorTop - offsetTop - margin - gap);
      const belowRoom = Math.max(0, offsetTop + height - margin - anchorTop - anchor.rect.height - gap);
      const below = belowRoom > aboveRoom;
      // Growing explanations must scroll inside the card rather than cover
      // the tapped word when neither side can fit the unrestricted content.
      el.style.maxHeight = `${mobile ? Math.min(height - margin * 2, height * .82, 720) : Math.min(height - margin * 2, below ? belowRoom : aboveRoom)}px`;
      const measured = el.getBoundingClientRect();
      const top = mobile ? offsetTop + height - measured.height - margin : Math.max(offsetTop + margin, Math.min(below ? anchorTop + anchor.rect.height + gap : anchorTop - measured.height - gap, offsetTop + height - measured.height - margin));
      setPosition({ top, left, below, arrow: Math.max(20, Math.min(bounds.width - 20, anchor.rect.left + anchor.rect.width / 2 - left)) });
    };
    const scroll = (event: Event) => { if (!el.contains(event.target as Node)) place(); };
    place(); const observer = new ResizeObserver(place); observer.observe(el);
    window.addEventListener("scroll", scroll, true); window.addEventListener("resize", place); window.visualViewport?.addEventListener("resize", place); window.visualViewport?.addEventListener("scroll", place);
    return () => { observer.disconnect(); window.removeEventListener("scroll", scroll, true); window.removeEventListener("resize", place); window.visualViewport?.removeEventListener("resize", place); window.visualViewport?.removeEventListener("scroll", place); };
  }, [anchor, meaning, editing]);
  useEffect(() => {
    const dismiss = (event: Event) => { if (!editing && !card.current?.contains(event.target as Node)) onClose(); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape" && !editing) onClose(); };
    document.addEventListener("pointerdown", dismiss); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", key); };
  }, [onClose, editing]);
  const save = async () => {
    if (!meaning) return; setSaving(true);
    try { const value = { ...meaning, note: "", savedAt: new Date().toISOString() }; await put("vocabulary", meaning.word, value); setSaved(value); await refreshVocabulary(); toast(`“${meaning.word}” is tucked into your vocabulary.`); } catch (error) { toast(storageError(error)); } finally { setSaving(false); }
  };
  const copyWord = async () => {
    try { await navigator.clipboard.writeText(anchor.word); setCopied(true); }
    catch { toast("Couldn’t copy. Hold the word and use Copy in the selection menu."); }
  };
  if (editing && meaning) return <WordEditor meaning={meaning} existing={saved} onClose={onClose} onSaved={onClose} />;
  const saveButton = <button className={saved ? "saved-button" : ""} disabled={!!saved || saving || !meaning?.definition} onClick={() => void save()}>{saved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}{saved ? "Word saved" : saving ? "Saving…" : "Save word"}</button>;
  return <div ref={card} className={`word-popup ${position?.below ? "below" : "above"}`} role="dialog" aria-label={`Meaning of ${anchor.word}`} style={{ top: position?.top ?? 0, left: position?.left ?? 12, visibility: position ? "visible" : "hidden", "--arrow-left": `${position?.arrow ?? 40}px` } as React.CSSProperties}>
    <div className="word-popup-titlebar"><div><span className="eyebrow">YOUR READING COMPANION</span><h2>{meaning?.word ?? anchor.word}</h2></div><div className="word-title-actions"><button className="copy-word-button" aria-label="Copy word" onClick={() => void copyWord()}><Copy size={14} />{copied ? "Copied" : "Copy"}</button><button className="icon-button" aria-label="Close definition" onClick={onClose}><X size={20} /></button></div></div>
    <div className="word-popup-body">
      {!meaning ? <div className="lookup-loading" role="status"><LoaderCircle className="spin" size={17} />Finding its meaning…</div> : <>
        <section className="meaning-card word-meaning-section" aria-label="Word Meaning">
          <div className="meaning-card-heading"><h3>Word Meaning</h3><span>{meaning.source === "unavailable" ? "Dictionary" : meaning.source}</span></div>
          {meaning.matchedWord && <span className="word-form">From “{meaning.matchedWord}” · suggested base form</span>}
          {meaning.definition ? <><p className={`definition-copy ${expanded || meaning.definition.length <= 260 ? "" : "definition-preview"}`}>{meaning.definition}</p>{meaning.definition.length > 260 && <button className="text-button definition-expand" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? "Show less" : "Read full definition"}</button>}</> : onlineLoading ? <div className="lookup-loading" role="status"><LoaderCircle className="spin" size={16} />{onlineStage}</div> : <p className="missing-definition">Meaning not available offline{dictionary.state !== "ready" && ". Your dictionary download isn’t complete yet"}.</p>}
          {meaning.romanUrdu && <div className="roman-definition"><span className="definition-label">ROMAN URDU</span><p>{meaning.romanUrdu}</p></div>}
          {meaning.source === "Gemini AI" && <p className="ai-help-status">AI explanation · check it against your story.</p>}
        </section>
        {!meaning.definition && <div className="missing-meaning-actions"><button className="button primary" disabled={onlineLoading || !online || !preferences.onlineLookup} onClick={() => setRetry(n => n + 1)}><Search size={15} />{onlineLoading ? "Searching…" : "Search online"}</button><p>{!online ? "Connect to search online." : !preferences.onlineLookup ? "Enable online dictionary lookup in Settings." : "Check the free dictionary first. Your page stays open."}</p></div>}
        {onlineError && !meaning.definition && <p className="online-lookup-error" role="status">{onlineError}</p>}
        <WordAiHelp word={anchor.word} saveButton={saveButton} />
        <details className="sentence-details"><summary>Meaning in This Sentence</summary><ContextualMeaning context={anchor.context} word={anchor.word} /></details>
        <div className="meaning-footer"><span>{["Free Dictionary API", "Gemini AI"].includes(meaning.source) ? "Saved for offline" : "On your device"}</span><button className="text-button" disabled={onlineLoading} onClick={() => setEditing(true)}><PencilLine size={14} />{meaning.definition ? "Edit meaning" : "Add your meaning"}</button></div>
        {meaning.attribution?.length ? <div className="definition-attribution">{meaning.attribution.map(link => <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer">{link.name}</a>)}</div> : null}
      </>}
    </div>
  </div>;
}
