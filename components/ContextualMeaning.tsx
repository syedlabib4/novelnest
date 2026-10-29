"use client";
import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Sparkles } from "lucide-react";
import { CONTEXT_LIMIT, cleanExcerpt, cleanPassage, contextCacheKey, isContextExplanation, type ContextExplanation, type ExplanationType, type ReadingContext } from "@/lib/context";
import dynamic from "next/dynamic";
import { get, put } from "@/lib/storage";
import { useApp } from "./AppProvider";

const FormattedExplanation = dynamic(() => import("./ChatAnswer").then(module => module.ChatAnswer), { loading: () => <p>Formatting explanation…</p> });

export function ExplanationPanel({ text, type, word = "", autoExplain = false, concepts = type !== "sentence" }: { text: string; type: ExplanationType; word?: string; autoExplain?: boolean; concepts?: boolean }) {
  const { online, preferences } = useApp();
  const [result, setResult] = useState<ContextExplanation | null>(null), [checked, setChecked] = useState(false);
  const [savedOffline, setSavedOffline] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState(""), [limited, setLimited] = useState(false);
  const request = useRef<AbortController | null>(null), cooldown = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const excerpt = type === "sentence" ? cleanExcerpt(text) : cleanPassage(text), tooLong = excerpt.length > CONTEXT_LIMIT;
  useEffect(() => {
    let active = true;
    void (async () => {
      try { const key = await contextCacheKey(excerpt, type, word), cached = await get<ContextExplanation>("state", key); if (active && isContextExplanation(cached) && (type !== "sentence" || cached.wordMeaning.trim())) { setResult(cached); setSavedOffline(true); } }
      catch { /* Storage can be disabled; online explanations must still work. */ }
      finally { if (active) setChecked(true); }
    })();
    return () => { active = false; request.current?.abort(); clearTimeout(cooldown.current); };
  }, [excerpt, type, word]);
  const autoRequested = useRef(false);
  const available = online && preferences.onlineLookup && preferences.aiLookup;
  const ask = async () => {
    if (busy || !checked || !available || !excerpt || tooLong || limited) return;
    setError(""); setNotice(""); setBusy(true);
    const controller = new AbortController(); request.current = controller;
    try {
      const response = await fetch("/api/context", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: excerpt, type, word: type === "sentence" ? word : "", language: "en+ur-Latn" }), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]), cache: "no-store", referrerPolicy: "no-referrer" });
      const data = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (response.status === 429) { setLimited(true); cooldown.current = setTimeout(() => setLimited(false), 60000); }
      if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "Contextual explanations are unavailable on this server. Dictionary lookup still works.");
      if (!isContextExplanation(data) || (type === "sentence" && !data.wordMeaning.trim())) throw new Error("The explanation was incomplete. Please try again.");
      setResult(data);
      try { await put("state", await contextCacheKey(excerpt, type, word), data); if (!controller.signal.aborted) setSavedOffline(true); }
      catch { if (!controller.signal.aborted) setNotice("Explanation found, but device storage couldn’t save it for offline use."); }
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error && e.name !== "TimeoutError" ? e.message : "The explanation took too long. Please try again when connected."); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  };
  useEffect(() => { if (autoExplain && checked && available && !result && !busy && !autoRequested.current && !tooLong && excerpt) { autoRequested.current = true; void ask(); } }, [autoExplain, checked, available, result, busy, tooLong, excerpt]);
  return <div className="context-explanation">
    {tooLong ? <p className="ai-help-status">This excerpt is longer than 4,000 characters. Select just two or three lines to explain.</p> : !excerpt ? <p className="ai-help-status">No readable text is available. Try recognizing this page’s text first.</p> : <>
      {!result && <button className="ai-help-button context-ask" disabled={busy || !checked || !available || limited} onClick={() => void ask()}>{busy ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}{busy ? "Explaining…" : type === "sentence" ? "Explain this sentence" : type === "paragraph" ? "Explain this paragraph" : "Summarize selection"}</button>}
      {busy && <p className="ai-help-status" role="status">Finding a little clarity… <button className="text-button" onClick={() => { request.current?.abort(); setBusy(false); }}>Cancel</button></p>}
      {!result && !busy && <p className="ai-help-status">{!online ? "You’re offline. Previously saved explanations are available; connect for a new one." : !available ? "Enable online lookup and AI assistance in Settings for new explanations." : "Only this excerpt is sent to the configured AI services when you ask."}</p>}
    </>}
    {error && <p className="online-lookup-error" role="status">{error}</p>}
    {result && <div className="context-result" aria-live="polite">
      {type === "sentence" && <div className="context-word-sense"><span className="definition-label">“{word}” HERE</span><p>{result.wordMeaning}</p></div>}
      <div className="meaning-card explanation-english"><span className="definition-label">{concepts ? "SUMMARY & KEY IDEAS" : "SIMPLE ENGLISH"}</span>{concepts ? <FormattedExplanation text={result.simpleEnglish} /> : <p>{result.simpleEnglish}</p>}</div>
      <p className="ai-help-status">{result.provider || "AI"} · {savedOffline ? "saved on this device for offline reading" : "AI explanation"}. AI can make mistakes.</p>
    </div>}
    {notice && <p className="ai-help-status" role="status">{notice}</p>}
  </div>;
}

export function ContextualMeaning({ context, word }: { context?: ReadingContext; word: string }) {
  const [paragraph, setParagraph] = useState(false);
  return <section className="context-section" aria-label="Meaning in This Sentence">
    <h3>Meaning in This Sentence</h3>
    {!context ? <p className="ai-help-status">Tap a word in the book to include its sentence. Typed dictionary lookups have no sentence context.</p> : <>
      <blockquote className="context-quote">{paragraph ? context.paragraph : context.sentence}</blockquote>
      {context.partial && <p className="ai-help-status">This may be an incomplete sentence at a page or paragraph boundary. Select more lines if needed.</p>}
      <ExplanationPanel key={`${paragraph ? "paragraph" : "sentence"}:${paragraph ? context.paragraph : context.sentence}`} text={paragraph ? context.paragraph : context.sentence} type={paragraph ? "paragraph" : "sentence"} word={paragraph ? "" : word} />
      <button className="text-button context-toggle" aria-pressed={paragraph} onClick={() => setParagraph(value => !value)}>{paragraph ? "Back to sentence" : "Explain Paragraph"}</button>
    </>}
  </section>;
}
