"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Check, CheckCheck, Download, FileText, Heart, Leaf, LoaderCircle, Monitor, Moon, ShieldCheck, Trash2, WifiOff, X } from "lucide-react";
import { Dialog } from "./Dialog";
import { activateBook, allBooks, clearData, deleteBook, getNovel, put, saveNovel, storageError } from "@/lib/storage";
import { ensureDictionary, clearDictionaryMemory } from "@/lib/dictionary";
import { defaultPreferences, type BookSummary, type DictionaryStatus, type Novel, type Preferences } from "@/lib/types";
import { cloudBooks, deleteCloudBook, downloadCloudBook, uploadCloudBook } from "@/lib/cloud-books";

type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
type AppContext = {
  novel: Novel | null; setNovel: React.Dispatch<React.SetStateAction<Novel | null>>;
  books: BookSummary[]; openBook: (id: string) => Promise<void>; removeBook: (id: string) => Promise<void>;
  loaded: boolean; preferences: Preferences; setPreferences: (value: Preferences) => void;
  dictionary: DictionaryStatus; retryDictionary: () => void; shellReady: boolean; online: boolean;
  choosePdf: () => void; acceptFile: (file: File) => void; openSample: () => void;
  showSettings: () => void; showInfo: () => void; toast: (message: string) => void;
  canInstall: boolean; install: () => Promise<void>;
};
const Context = createContext<AppContext | null>(null);
export function useApp() { const value = useContext(Context); if (!value) throw new Error("App provider is missing."); return value; }

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [novel, setNovel] = useState<Novel | null>(null), [loaded, setLoaded] = useState(false);
  const [books, setBooks] = useState<BookSummary[]>([]);
  const [preferences, setPreferencesState] = useState<Preferences>(defaultPreferences);
  const [dictionary, setDictionary] = useState<DictionaryStatus>({ state: "loading", progress: 0, count: 0 });
  const [shellReady, setShellReady] = useState(false), [online, setOnline] = useState(true);
  const [panel, setPanel] = useState<"settings" | "info" | null>(null), [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [message, setMessage] = useState("");
  const [lookupWord, setLookupWord] = useState("");
  const [upload, setUpload] = useState<{ filename: string; size: number; progress: number; label: string; saving: boolean } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const fileInput = useRef<HTMLInputElement>(null), abortController = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const toast = useCallback((value: string) => setMessage(value), []);
  useEffect(() => { if (!message) return; const timer = setTimeout(() => setMessage(""), 5500); return () => clearTimeout(timer); }, [message]);
  const retryDictionary = useCallback(() => { void ensureDictionary(setDictionary, true).catch(e => setDictionary({ state: "error", progress: 0, count: 0, error: storageError(e) })); }, []);
  useEffect(() => {
    let active = true;
    Promise.all([getNovel(), allBooks()]).then(([book, shelf]) => { if (active) { setNovel(book ?? null); setBooks(previous => [...shelf, ...previous.filter(item => !shelf.some(local => local.id === item.id))]); } }).catch(e => toast(storageError(e))).finally(() => { if (active) setLoaded(true); });
    const cloudController = new AbortController();
    void cloudBooks(cloudController.signal).then(async remote => {
      if (!remote) return;
      const local = await allBooks(), localIds = new Set(local.map(book => book.id));
      if (active) setBooks([...local.map(book => remote.some(item => item.id === book.id) ? { ...book, cloud: true } : book), ...remote.filter(book => !localIds.has(book.id))]);
    }).catch(() => { /* Offline books remain available when the cloud cannot be reached. */ });
    try {
      const value = JSON.parse(localStorage.getItem("novelnest-preferences") || "null");
      if (value) setPreferencesState({ pdfPageColor: ["original", "ivory", "grey"].includes(value.pdfPageColor) ? value.pdfPageColor : defaultPreferences.pdfPageColor, theme: ["sepia", "pink", "dark", "black"].includes(value.theme) ? value.theme : defaultPreferences.theme, fontSize: Math.max(16, Math.min(30, Number(value.fontSize) || 20)), lineHeight: Math.max(1.5, Math.min(2.3, Number(value.lineHeight) || 1.9)), font: value.font === "sans" ? "sans" : "serif", onlineLookup: value.onlineLookup !== false, aiLookup: value.aiLookup !== false, pdfZoom: Math.max(.75, Math.min(3, Number(value.pdfZoom) || 1)), readingAmbience: ["theme", "rain", "stars", "off"].includes(value.readingAmbience) ? value.readingAmbience : defaultPreferences.readingAmbience, pageTransitions: value.pageTransitions !== false });
    } catch { /* Defaults remain usable if preferences were corrupted. */ }
    void ensureDictionary(setDictionary).catch(e => setDictionary({ state: "error", progress: 0, count: 0, error: storageError(e) }));
    setOnline(navigator.onLine);
    const onOnline = () => { setOnline(true); void ensureDictionary(setDictionary).catch(e => setDictionary({ state: "error", progress: 0, count: 0, error: storageError(e) })); }, onOffline = () => setOnline(false);
    const onInstall = (e: Event) => { e.preventDefault(); setInstallEvent(e as InstallEvent); };
    const installed = () => setInstallEvent(null);
    window.addEventListener("online", onOnline); window.addEventListener("offline", onOffline);
    window.addEventListener("beforeinstallprompt", onInstall); window.addEventListener("appinstalled", installed);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).then(() => { if (active) setShellReady(true); }).catch(() => { if (active) toast("Offline app setup didn’t finish. Keep this tab online and reload to retry."); });
    }
    return () => { active = false; cloudController.abort(); window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); window.removeEventListener("beforeinstallprompt", onInstall); window.removeEventListener("appinstalled", installed); };
  }, [retryDictionary, toast]);
  useEffect(() => { document.documentElement.dataset.theme = preferences.theme; }, [preferences.theme]);
  useEffect(() => { document.documentElement.dataset.offlineReady = String(shellReady && dictionary.state === "ready"); }, [shellReady, dictionary.state]);
  const setPreferences = (value: Preferences) => {
    setPreferencesState(value);
    try { localStorage.setItem("novelnest-preferences", JSON.stringify(value)); } catch { toast("Your settings changed, but couldn’t be saved on this device."); }
  };
  const processFile = async (file: File) => {
    if (busy.current) return;
    busy.current = true;
    const controller = new AbortController(); abortController.current = controller;
    setUploadError(null);
    setUpload({ filename: file.name, size: file.size, progress: 0, label: "Getting things ready…", saving: false });
    try {
      const { parsePdf } = await import("@/lib/pdf");
      const result = await parsePdf(file, controller.signal, (progress, label) => setUpload(previous => previous && { ...previous, progress, label }));
      controller.signal.throwIfAborted();
      setUpload(previous => previous && { ...previous, progress: 95, saving: false, label: "Saving your book to the cloud shelf…" });
      const cloud = await uploadCloudBook(result.novel, result.pages, controller.signal, (progress, label) => setUpload(previous => previous && { ...previous, progress, label }));
      result.novel.cloud = cloud;
      controller.signal.throwIfAborted();
      setUpload(previous => previous && { ...previous, progress: 99, saving: true, label: "Saving your offline copy…" });
      await saveNovel(result.novel, result.pages);
      setNovel(result.novel);
      void navigator.storage?.persist?.().catch(() => false);
      setUpload(null); window.location.assign("/reader/");
    } catch (error) {
      setUpload(null);
      if (!controller.signal.aborted) setUploadError(storageError(error));
    } finally { busy.current = false; abortController.current = null; }
  };
  const acceptFile = (file: File) => { if (!busy.current) void processFile(file); };
  const openBook = async (id: string) => {
    try {
      const local = await allBooks();
      if (!local.some(book => book.id === id)) {
        const summary = books.find(book => book.id === id);
        if (!summary) throw new Error("This book is no longer on your shelf.");
        toast("Downloading your book for offline reading…");
        const downloaded = await downloadCloudBook(summary); await saveNovel(downloaded.novel, downloaded.pages);
      }
      const book = await activateBook(id); setNovel(book); window.location.assign("/reader/");
    }
    catch (error) { toast(storageError(error)); }
  };
  const removeBook = async (id: string) => {
    if (books.find(book => book.id === id)?.cloud) await deleteCloudBook(id);
    await deleteBook(id);
    const [book, shelf, remote] = await Promise.all([getNovel(), allBooks(), cloudBooks().catch(() => null)]);
    const localIds = new Set(shelf.map(item => item.id));
    setNovel(book ?? null); setBooks([...shelf, ...(remote || []).filter(item => !localIds.has(item.id))]);
  };
  const openSample = async () => {
    try {
      const response = await fetch("/sample.pdf"); if (!response.ok) throw new Error("The sample couldn’t be opened. Try uploading your own PDF.");
      acceptFile(new File([await response.blob()], "Pride and Prejudice.pdf", { type: "application/pdf" }));
    } catch (error) { toast(storageError(error)); }
  };
  const install = async () => {
    if (!installEvent) return;
    try { await installEvent.prompt(); await installEvent.userChoice; } catch { toast("Use your browser menu to install NovelNest."); }
    setInstallEvent(null);
  };
  const clear = async () => {
    setClearing(true);
    try {
      await clearData(); await put("state", "dictionary-auto-disabled", true); clearDictionaryMemory(); localStorage.removeItem("novelnest-preferences");
      setNovel(null); setBooks([]); setPreferencesState(defaultPreferences);
      setDictionary({ state: "error", progress: 0, count: 0, error: "Dictionary removed. Download it again when you’re ready." });
      setConfirmClear(false); setPanel(null); window.location.assign("/");
    } catch (error) { toast(storageError(error)); } finally { setClearing(false); }
  };
  return <Context.Provider value={{ novel, setNovel, books, openBook, removeBook, loaded, preferences, setPreferences, dictionary, retryDictionary, shellReady, online, choosePdf: () => fileInput.current?.click(), acceptFile, openSample, showSettings: () => { setConfirmClear(false); setPanel("settings"); }, showInfo: () => setPanel("info"), toast, canInstall: !!installEvent, install }}>
    {children}
    <input ref={fileInput} className="sr-only" type="file" accept="application/pdf,.pdf" aria-label="Choose a novel PDF" onChange={e => { const file = e.target.files?.[0]; if (file) acceptFile(file); e.target.value = ""; }} />
    {message && <div className="toast" role="status"><CheckCheck size={18} /><span>{message}</span><button aria-label="Dismiss notification" onClick={() => setMessage("")}><X size={16} /></button></div>}
    {upload && <Dialog title="Making room for a good story" onClose={() => abortController.current?.abort()} dismissible={false}>
      <div className="file-preview"><FileText size={28} /><div><strong>{upload.filename}</strong><span>{(upload.size / 1024 / 1024).toFixed(2)} MB · PDF document</span></div></div>
      <div className="processing-label" role="status"><LoaderCircle className="spin" size={16} />{upload.label}<span>{upload.progress}%</span></div>
      <div className="progress-track"><div style={{ width: `${upload.progress}%` }} /></div>
      <p className="small muted">Your PDF is saved to your private cloud shelf and cached on this device. A long novel may take a moment.</p>
      <button className="button secondary full" disabled={upload.saving} onClick={() => abortController.current?.abort()}>{upload.saving ? "Finishing…" : "Cancel"}</button>
    </Dialog>}
    {uploadError && <Dialog title="We couldn’t open that novel" onClose={() => setUploadError(null)}><p role="alert">{uploadError}</p><div className="dialog-actions"><button className="button primary" onClick={() => { setUploadError(null); fileInput.current?.click(); }}>Choose another PDF</button></div></Dialog>}
    {panel === "info" && <Dialog title="Your own little reading corner" onClose={() => setPanel(null)}>
      <p>Upload a PDF, settle into the reader, and tap a word in its text layer for its meaning. Ask the book companion for summaries, character details and help understanding the book.</p>
      <div className="info-row"><ShieldCheck /><div><strong>Your book stays with you</strong><p>Your cloud shelf holds up to two PDF books. Reading history stays in this browser; downloaded books also stay available offline. For a missing meaning, choose Search online to send only that word to the free dictionary and, as a last resort, Gemini. The result appears in the same popup and is saved for offline use. Contextual explanation buttons send only the displayed sentence, paragraph, or selected lines to Gemini when you ask; Book chat can send the selected book’s readable text to Gemini when you ask a question. If Gemini is unavailable, Groq, OpenRouter free models, or enabled Mistral/Cloudflare receive selected book passages or the requested word/excerpt as backups.</p></div></div>
      <div className="info-row"><WifiOff /><div><strong>Away from the internet? Keep reading.</strong><p>Wait for the app and dictionary to finish downloading before going offline. The first visit needs a connection.</p></div></div>
      <p className="small muted">Original PDF pages are displayed, including covers and scans. On image-only pages, choose Recognize text on this page for optional English OCR on your device. The first OCR use downloads recognition files. Reading text and saved highlights remain available below the page. Clearing browser data may remove your novel and words, so keep your original PDF files as a backup.</p>
      <div className="license-note">English entries: WordNet 3.1 (<a href="/dictionary/WORDNET-LICENSE.txt" target="_blank" rel="noreferrer">license</a>) with supplemental Webster’s JSON from <a href="https://github.com/adambom/dictionary" target="_blank" rel="noreferrer">adambom/dictionary</a> (<a href="/dictionary/LICENSE.md" target="_blank" rel="noreferrer">MIT license</a>). Online definitions: <a href="https://dictionaryapi.dev" target="_blank" rel="noreferrer">Free Dictionary API</a>, with entry-specific source/license links. AI explanations come from Gemini, Groq, OpenRouter free models or enabled Mistral/Cloudflare and can be inaccurate. Dictionaries have omissions and sometimes dated language. </div>
    </Dialog>}
    {panel === "settings" && <Dialog title={confirmClear ? "Clear this reading corner?" : "Make yourself comfortable"} onClose={() => { if (!clearing) setPanel(null); }} dismissible={!clearing}>
      {confirmClear ? <><p>This removes all novels, reading progress, bookmarks, highlights, downloaded dictionary, custom meanings, saved chats, and preferences from this browser. Your cloud books stay on the cloud shelf; remove them there individually to delete them.</p><p className="muted small">Local reading history cannot be restored after clearing. This cannot be undone.</p><div className="dialog-actions"><button className="button secondary" disabled={clearing} onClick={() => setConfirmClear(false)}>Keep my data</button><button className="button danger" disabled={clearing || dictionary.state === "loading"} onClick={() => void clear()}>{clearing ? "Clearing…" : "Clear all data"}</button></div></> : <>
        <p className="muted">A few small things to make reading feel like you.</p>
        <label className="field-label">Reading theme</label><div className="theme-options">{([{ key: "sepia", label: "Warm paper", icon: Leaf }, { key: "pink", label: "Baby pink", icon: Heart }, { key: "dark", label: "Nightfall", icon: Moon }, { key: "black", label: "Jet black", icon: Moon }] as const).map(({ key, label, icon: Icon }) => <button className={`theme-option ${key} ${preferences.theme === key ? "selected" : ""}`} key={key} aria-pressed={preferences.theme === key} onClick={() => setPreferences({ ...preferences, theme: key })}><Icon size={19} />{label}{preferences.theme === key && <Check size={14} />}</button>)}</div>
        <label className="field-label" htmlFor="pdf-page-color">PDF page colour</label><select id="pdf-page-color" value={preferences.pdfPageColor} onChange={e => setPreferences({ ...preferences, pdfPageColor: e.target.value as Preferences["pdfPageColor"] })}><option value="original">Original white</option><option value="ivory">Warm ivory</option><option value="grey">Dark grey</option></select>
        <p className="small muted">Softens the PDF itself, independently of the app theme. Colours in pictures also change; choose Original white to keep them as printed.</p>
        <label className="field-label" htmlFor="reading-ambience">Reading atmosphere</label><select id="reading-ambience" value={preferences.readingAmbience} onChange={e => setPreferences({ ...preferences, readingAmbience: e.target.value as Preferences["readingAmbience"] })}><option value="theme">Match theme · leaves, petals, or stars</option><option value="rain">Soft rain</option><option value="stars">Starry sky</option><option value="off">Still · no background animation</option></select>
        <label className="online-setting"><input type="checkbox" checked={preferences.pageTransitions} onChange={e => setPreferences({ ...preferences, pageTransitions: e.target.checked })} /><span><strong>Smooth page transitions</strong><small>Gentle fades as pages and themes change. Animations work offline and respect your device’s reduced-motion setting.</small></span></label>
        {novel && typeof window !== "undefined" && window.location.pathname.startsWith("/reader") && <form className="settings-word-lookup" onSubmit={event => { event.preventDefault(); const word = lookupWord.trim(); if (!word) return; setPanel(null); setLookupWord(""); requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("novelnest-lookup", { detail: word }))); }}><label className="field-label" htmlFor="settings-word">Look up a word</label><div className="jump-row"><input id="settings-word" aria-label="Look up a word" placeholder="An English word…" maxLength={80} value={lookupWord} onChange={event => setLookupWord(event.target.value)} /><button className="button primary" aria-label="Find meaning" disabled={!lookupWord.trim()}>Find meaning</button></div></form>}
        <label className="online-setting"><input type="checkbox" checked={preferences.onlineLookup} onChange={e => setPreferences({ ...preferences, onlineLookup: e.target.checked })} /><span><strong>Online dictionary fallback</strong><small>Allow the Search online button for missing words. Only that word is sent, and results stay in the same popup and are saved offline.</small></span></label>
        <label className="online-setting"><input type="checkbox" checked={preferences.aiLookup} disabled={!preferences.onlineLookup} onChange={e => setPreferences({ ...preferences, aiLookup: e.target.checked })} /><span><strong>AI assistance</strong><small>Allow word help and contextual explanations. Gemini answers first, with backup AI services when needed. Only the word or short excerpt you explicitly ask to explain is sent. AI can make mistakes; usage limits apply.</small></span></label>
        <div className="settings-download"><Download size={20} /><div><strong>{dictionary.state === "ready" ? `${dictionary.count.toLocaleString()} offline dictionary entries` : dictionary.state === "loading" ? `Downloading dictionary · ${dictionary.progress}%` : "Dictionary needs attention"}</strong><span>{dictionary.state === "error" ? dictionary.error : shellReady ? "App saved for offline reading" : "App offline setup pending"}</span></div>{dictionary.state === "error" && <button className="text-button" onClick={retryDictionary}>Retry</button>}</div>
        <p className="small muted">On Android, open the browser menu → Add to home screen. On iPhone or iPad, use Safari → Share → Add to Home Screen. Installation requires HTTPS. Browser storage can be removed by the device; keep your original PDF files as a backup.</p>
        <button className="text-button danger-text" disabled={dictionary.state === "loading"} onClick={() => setConfirmClear(true)}><Trash2 size={16} />Clear all local data</button>
        {dictionary.state === "loading" && <p className="small muted">Data can be cleared once the dictionary download finishes.</p>}
      </>}
    </Dialog>}
  </Context.Provider>;
}
