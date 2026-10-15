"use client";
import { useEffect, useRef, useState } from "react";
import { Languages, LoaderCircle, Sparkles } from "lucide-react";
import { useApp } from "./AppProvider";
import { get, put } from "@/lib/storage";
import { lookupGemini } from "@/lib/online-dictionary";
import { normalizeWord } from "@/lib/words";
import type { Meaning } from "@/lib/types";

export function WordAiHelp({ word, saveButton }: { word: string; saveButton: React.ReactNode }) {
  const { online, preferences } = useApp();
  const [cached, setCached] = useState<Meaning | null>(null);
  const [explain, setExplain] = useState(false), [translate, setTranslate] = useState(false);
  const [busy, setBusy] = useState<"explain" | "translate" | null>(null), [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  const resultArea = useRef<HTMLDivElement>(null);
  const key = `ai-help:${normalizeWord(word)}`;
  useEffect(() => {
    let active = true;
    void get<Meaning>("state", key).then(value => { if (active && value?.source === "Gemini AI" && value.word === normalizeWord(word)) setCached(value); }).catch(() => {});
    return () => { active = false; controller.current?.abort(); };
  }, [key, word]);
  useEffect(() => { const area = resultArea.current, scroll = area?.closest<HTMLElement>(".word-popup-body"); if ((explain || translate) && area && scroll) scroll.scrollTop += area.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 12; }, [explain, translate]);
  const available = online && preferences.onlineLookup && preferences.aiLookup;
  const ask = async (action: "explain" | "translate") => {
    if (busy) return;
    setError("");
    if (cached) { if (action === "explain") setExplain(true); else setTranslate(true); return; }
    if (!available) return;
    const request = new AbortController(); controller.current = request; setBusy(action);
    try {
      const result = await lookupGemini(word, request.signal, "simple");
      if (request.signal.aborted) return;
      if (!result || !result.romanUrdu.trim()) throw new Error("Gemini couldn’t provide a reliable explanation and translation. Try again later.");
      setCached(result);
      if (action === "explain") setExplain(true); else setTranslate(true);
      try { await put("state", key, result); } catch { if (!request.signal.aborted) setError("Result found, but it couldn’t be saved for offline use."); }
    } catch (e) { if (!request.signal.aborted) setError(e instanceof Error ? e.message : "Gemini is unavailable. Please try later."); }
    finally { if (!request.signal.aborted) setBusy(null); }
  };
  return <div className="word-ai-help">
    <div className="word-ai-buttons" role="group" aria-label="Word actions"><button className="ai-help-button" disabled={!!busy || (!cached && !available)} onClick={() => void ask("explain")}>{busy === "explain" ? <LoaderCircle className="spin" size={14} /> : <Sparkles size={14} />}Ask from Gemini</button><button className="ai-help-button" disabled={!!busy || (!cached && !available)} onClick={() => void ask("translate")}>{busy === "translate" ? <LoaderCircle className="spin" size={14} /> : <Languages size={14} />}Explain in Roman Urdu</button>{saveButton}</div>
    {busy && <p className="ai-help-status" role="status">{busy === "explain" ? "Asking for a simpler explanation…" : "Translating into Roman Urdu…"}</p>}
    {!cached && !available && <p className="ai-help-status">{!online ? "Go online to ask Gemini or translate this word." : "Enable online lookup and Gemini in Settings to use these buttons."}</p>}
    <div ref={resultArea}>{explain && cached && <div className="ai-help-result meaning-card"><span className="definition-label">SIMPLE ENGLISH · GEMINI</span><p>{cached.definition}</p></div>}
    {translate && cached && <div className="ai-help-result meaning-card"><span className="definition-label">ROMAN URDU · GEMINI</span><p>{cached.romanUrdu}</p></div>}
    {(explain || translate) && cached && <p className="ai-help-status">AI explanation · saved for offline. Check it against your story.</p>}</div>
    {error && <p className="online-lookup-error" role="status">{error}</p>}
  </div>;
}
