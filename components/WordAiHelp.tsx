"use client";
import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Sparkles } from "lucide-react";
import { useApp } from "./AppProvider";
import { get, put } from "@/lib/storage";
import { lookupGemini } from "@/lib/online-dictionary";
import { normalizeWord } from "@/lib/words";
import type { Meaning } from "@/lib/types";

export function WordAiHelp({ word }: { word: string }) {
  const { online, preferences } = useApp();
  const [cached, setCached] = useState<Meaning | null>(null), [visible, setVisible] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  const resultArea = useRef<HTMLDivElement>(null);
  const key = "ai-help:" + normalizeWord(word);
  useEffect(() => {
    let active = true;
    void get<Meaning>("state", key).then(value => { if (active && value && ["Gemini AI", "Groq AI", "OpenRouter AI", "Mistral AI", "Cloudflare AI"].includes(value.source) && value.word === normalizeWord(word)) setCached(value); }).catch(() => {});
    return () => { active = false; controller.current?.abort(); };
  }, [key, word]);
  useEffect(() => { const area = resultArea.current, scroll = area?.closest<HTMLElement>(".word-popup-body"); if (visible && area && scroll) scroll.scrollTop += area.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 12; }, [visible]);
  const available = online && preferences.onlineLookup && preferences.aiLookup;
  const ask = async () => {
    if (busy) return; setError("");
    if (cached) { setVisible(true); return; } if (!available) return;
    const request = new AbortController(); controller.current = request; setBusy(true);
    try {
      const result = await lookupGemini(word, request.signal, "simple");
      if (request.signal.aborted) return;
      if (!result) throw new Error("The AI assistant could not provide a reliable explanation. Please try again later.");
      setCached(result); setVisible(true);
      try { await put("state", key, result); } catch { if (!request.signal.aborted) setError("Result found, but it could not be saved for offline use."); }
    } catch (e) { if (!request.signal.aborted) setError(e instanceof Error ? e.message : "The AI assistant is unavailable. Please try later."); }
    finally { if (!request.signal.aborted) setBusy(false); }
  };
  return <div className="word-ai-help"><div className="word-ai-buttons" role="group" aria-label="Word actions"><button className="ai-help-button" disabled={busy || (!cached && !available)} onClick={() => void ask()}>{busy ? <LoaderCircle className="spin" size={14} /> : <Sparkles size={14} />}Ask AI</button></div>
    {busy && <p className="ai-help-status" role="status">Asking for a simpler explanation…</p>}
    {!cached && !available && <p className="ai-help-status">{!online ? "Go online to ask AI." : "Enable online lookup and AI assistance in Settings to use this button."}</p>}
    {visible && cached && <><div ref={resultArea} className="ai-help-result meaning-card"><span className="definition-label">SIMPLE ENGLISH · {cached.source.replace(" AI", "").toUpperCase()}</span><p>{cached.definition}</p></div><p className="ai-help-status">AI explanation · saved for offline. Check it against your story.</p></>}
    {error && <p className="online-lookup-error" role="status">{error}</p>}
  </div>;
}
