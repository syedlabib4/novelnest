"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowUp, BookOpen, LoaderCircle, MessageCircle, Square, Trash2, X } from "lucide-react";
import { useApp } from "./AppProvider";
import { get, getPage, put } from "@/lib/storage";
import { prepareBookChat, syncRecognizedPage } from "@/lib/cloud-books";
import type { Novel } from "@/lib/types";
const ChatAnswer = dynamic(() => import("./ChatAnswer").then(module => module.ChatAnswer), { loading: () => <p className="small muted">Formatting answer…</p> });

interface Message { role: "user" | "assistant"; content: string }
export function BookChat({ novel, onPage }: { novel: Novel; onPage: (number: number) => void }) {
  const { preferences, online, toast, setNovel } = useApp();
  const [open, setOpen] = useState(false), [messages, setMessages] = useState<Message[]>([]), [input, setInput] = useState("");
  const [busy, setBusy] = useState(false), [status, setStatus] = useState(""), [error, setError] = useState(""), [coverage, setCoverage] = useState("");
  const [spoilerSafe, setSpoilerSafe] = useState(false), [ready, setReady] = useState(false);
  const [prepared, setPrepared] = useState(Boolean(novel.cloud));
  const [streamingAnswer, setStreamingAnswer] = useState("");
  const request = useRef<AbortController | null>(null), scroll = useRef<HTMLDivElement>(null), inputRef = useRef<HTMLTextAreaElement>(null), panel = useRef<HTMLElement>(null), toggle = useRef<HTMLButtonElement>(null);
  const cacheKey = `book-chat:${novel.id}`;
  useEffect(() => {
    let live = true;
    void get<Message[]>("state", cacheKey).then(saved => { if (live && Array.isArray(saved)) setMessages(saved.filter(message => ["user", "assistant"].includes(message.role) && typeof message.content === "string").slice(-40)); }).catch(() => {}).finally(() => { if (live) setReady(true); });
    return () => { live = false; request.current?.abort(); };
  }, [cacheKey]);
  useEffect(() => { if (open) { inputRef.current?.focus(); void import("./ChatAnswer"); } }, [open]);
  useEffect(() => {
    const container = scroll.current; if (!container || !open) return;
    const last = container.querySelector<HTMLElement>(".book-chat-message:last-of-type");
    if (!busy && messages.at(-1)?.role === "assistant" && last) {
      container.scrollTop += last.getBoundingClientRect().top - container.getBoundingClientRect().top - 20;
    } else container.scrollTop = container.scrollHeight;
  }, [messages, busy, open]);
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); toggle.current?.focus(); } };
    const element = panel.current; element?.addEventListener("keydown", key);
    return () => element?.removeEventListener("keydown", key);
  }, [open]);
  const save = (next: Message[]) => { setMessages(next); void put("state", cacheKey, next.slice(-40)).catch(() => toast("The chat could not be saved on this device.")); };
  const ask = async (question = input) => {
    const text = question.trim(); if (!text || busy || !ready || !online || !preferences.onlineLookup || !preferences.aiLookup) return;
    const controller = new AbortController(); request.current = controller;
    setBusy(true); setError(""); setInput(""); setStreamingAnswer(""); setStatus("Reading your book…");
    const next: Message[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    try {
      if (!prepared) { await prepareBookChat(novel, controller.signal, setStatus); setPrepared(true); setNovel(previous => previous?.id === novel.id ? { ...previous, cloud: true } : previous); }
      const currentPage = await getPage(novel.id, novel.currentPage);
      if (currentPage?.ocr) await syncRecognizedPage(novel.id, currentPage);
      setStatus("Thinking about your question…");
      const response = await fetch("/api/chat", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" }, body: JSON.stringify({ bookId: novel.id, currentPage: novel.currentPage, messages: next.slice(-8).map(message => ({ ...message, content: message.content.slice(0, 4000) })), ...(spoilerSafe ? { throughPage: novel.currentPage } : {}) }), signal: controller.signal });
      let data;
      let revealed = "";
      const reveal = async (text: string) => {
        for (const word of text.match(/\S+\s*|\s+/g) || []) {
          controller.signal.throwIfAborted();
          revealed += word; setStreamingAnswer(revealed); setStatus("Writing your answer…");
          await new Promise(resolve => setTimeout(resolve, 18));
        }
      };
      if (response.headers.get("content-type")?.includes("application/x-ndjson") && response.body) {
        const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = "", partial = "";
        try {
          while (true) {
            const chunk = await reader.read(); buffer += decoder.decode(chunk.value, { stream: !chunk.done });
            if (buffer.length > 100000) throw new Error("The reply was interrupted. Please retry.");
            let end;
            while ((end = buffer.indexOf("\n")) >= 0) {
              const line = buffer.slice(0, end); buffer = buffer.slice(end + 1); if (!line.trim()) continue;
              const event = JSON.parse(line);
              if (event.type === "error") throw new Error(event.error || "The reply was interrupted. Please retry.");
              if (event.type === "delta" && typeof event.text === "string") { partial += event.text; if (partial.length > 20000) throw new Error("The reply was too long. Try a more focused question."); await reveal(event.text); }
              if (event.type === "done") data = event;
            }
            if (chunk.done) break;
          }
        } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
        if (!data) throw new Error("The reply was interrupted. Please retry.");
      } else data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.answer !== "string") throw new Error(data?.error || "The book companion could not answer. Please retry.");
      if (!revealed) await reveal(data.answer);
      if (controller.signal.aborted) return;
      save([...next, { role: "assistant", content: data.answer }]);
      setCoverage(`${["Groq", "OpenRouter", "Mistral", "Cloudflare"].includes(data.provider) ? data.provider + " · " : ""}${data.coverage === "selected passages" ? "Selected passages" : "Book text"} · ${data.readablePages}/${data.totalPages} pages with readable text`);
    } catch (e) {
      if (!controller.signal.aborted) { setError(e instanceof Error ? e.message : "Chat is unavailable right now."); setMessages(messages); setInput(text); }
    } finally { if (request.current === controller) { setBusy(false); setStatus(""); setStreamingAnswer(""); } }
  };
  const available = online && preferences.onlineLookup && preferences.aiLookup;
  return <>
    <button ref={toggle} className="book-chat-toggle" aria-label={open ? "Close book chat" : "Open book chat"} aria-expanded={open} aria-controls="book-chat-panel" onClick={() => setOpen(value => !value)}>Ask</button>
    {open && <aside ref={panel} id="book-chat-panel" className="book-chat-panel" aria-label="Book companion" data-reader-chat>
      <div className="book-chat-heading"><h2>Book chat</h2><button className="icon-button" aria-label="Close book chat panel" onClick={() => { setOpen(false); toggle.current?.focus(); }}><X size={21} /></button></div>
      <div className="book-chat-book"><BookOpen size={17} /><span>{novel.title}</span></div>
      <label className="book-chat-spoilers"><input type="checkbox" checked={spoilerSafe} onChange={e => setSpoilerSafe(e.target.checked)} />Avoid spoilers after page {novel.currentPage}</label>
      <div ref={scroll} className="book-chat-messages" role="log" aria-label="Book conversation" aria-live="polite" aria-relevant="additions text">
        {!messages.length && <div className="book-chat-welcome"><MessageCircle size={30} strokeWidth={1.3} /><h3>What’s on your mind?</h3><p>Explore the story, meet the characters, or make sense of a difficult idea.</p><div className="book-chat-suggestions">{["Give me a summary of this book.", "Who are the main characters or key people?", "What are the main themes and ideas?"].map(question => <button key={question} disabled={!available || busy || !ready} onClick={() => void ask(question)}>{question}</button>)}</div></div>}
        {messages.map((message, index) => <article className={`book-chat-message ${message.role}`} key={index}><span className="chat-speaker">{message.role === "user" ? "YOU" : "BOOK COMPANION"}</span>{message.role === "assistant" ? <><ChatAnswer text={message.content} pageCount={novel.pageCount} onPage={onPage} />{index === messages.length - 1 && <button className="text-button" disabled={!available || busy} onClick={() => void ask("Please explain your last answer in more detail, with a clear example where the book supports it.")}>More detail</button>}</> : <div>{message.content}</div>}</article>)}
        {busy && streamingAnswer && <article className="book-chat-message assistant"><span className="chat-speaker">BOOK COMPANION</span><ChatAnswer text={streamingAnswer} pageCount={novel.pageCount} onPage={onPage} /></article>}
        {busy && <p className="book-chat-thinking" role="status"><LoaderCircle className="spin" size={16} />{status}</p>}
      </div>
      {error && <p className="book-chat-error" role="alert">{error}</p>}
      <div className="book-chat-bottom">
        {!available && <p className="small muted">{!online ? "You’re offline. Saved chat is still here; connect to ask a new question." : "Enable online lookup and AI assistance in Reading settings to chat."}</p>}
        <form className="book-chat-form" onSubmit={event => { event.preventDefault(); void ask(); }}><textarea ref={inputRef} aria-label="Ask about this book" placeholder="Ask anything about this book…" value={input} maxLength={2000} rows={2} disabled={busy || !ready} onChange={e => setInput(e.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void ask(); } }} />{busy ? <button type="button" aria-label="Stop book answer" onClick={() => { request.current?.abort(); setBusy(false); setStatus(""); setMessages(messages.slice(0, -1)); }}><Square size={16} /></button> : <button type="submit" aria-label="Send book question" disabled={!available || !input.trim() || !ready}><ArrowUp size={19} /></button>}</form>
        <div className="book-chat-footnote"><span>{coverage || "Uses this book’s text · AI can make mistakes"}</span><button aria-label="Clear book conversation" disabled={busy || !messages.length} title="Clear conversation" onClick={() => { save([]); setError(""); setCoverage(""); }}><Trash2 size={14} /></button></div>
      </div>
    </aside>}
  </>;
}
