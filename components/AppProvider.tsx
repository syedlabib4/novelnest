"use client";
import { useRouter, usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Check, CheckCheck, Download, FileText, Heart, Leaf, LoaderCircle, Monitor, Moon, ShieldCheck, Sun, Trash2, WifiOff, X } from "lucide-react";
import { Dialog } from "./Dialog";
import { activateBook, allBooks, clearData, deleteBook, get, getNovel, markCloudBook, put, saveNovel, savePosition, storageError } from "@/lib/storage";
import { ensureDictionary, clearDictionaryMemory, dictionaryInstalled } from "@/lib/dictionary";
import { defaultPreferences, type BookSummary, type DictionaryStatus, type Novel, type Preferences } from "@/lib/types";
import { CloudRequestError, cloudBooks, cancelBookUpload, drainBookJobs, prepareBookChat } from "@/lib/cloud-books";
import { enqueueUpload, deletedBooks, jobs } from "@/lib/book-work";
import { startBookOpen } from "@/lib/performance";
import { ensureBookIndexed } from "@/lib/book-indexing";
import { syncReadingProgress } from "@/lib/cloud-progress";

type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
type AppContext = {
  novel: Novel | null; setNovel: React.Dispatch<React.SetStateAction<Novel | null>>;
  books: BookSummary[]; openBook: (id: string) => Promise<void>; removeBook: (id: string) => Promise<void>;
  loaded: boolean; preferences: Preferences; setPreferences: (value: Preferences) => void;
  dictionary: DictionaryStatus; retryDictionary: () => void; shellReady: boolean; online: boolean;
  choosePdf: () => void; acceptFile: (file: File) => void; openSample: () => void;
  showSettings: () => void; showInfo: () => void; toast: (message: string) => void;
  canInstall: boolean; install: () => Promise<void>;
  cloudError: string; cloudLoading: boolean; retryCloud: () => void; syncLocalBooks: () => Promise<void>; syncingLocal: boolean;
  workPending: number;
};
const Context = createContext<AppContext | null>(null);
export function useApp() { const value = useContext(Context); if (!value) throw new Error("App provider is missing."); return value; }

export function AppProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [novel, setNovel] = useState<Novel | null>(null), [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!loaded || pathname.startsWith("/reader")) return;
    void allBooks().then(local => setBooks(previous => [...local, ...previous.filter(book => !local.some(item => item.id === book.id))]));
    void getNovel().then(book => setNovel(book ?? null));
  }, [pathname, loaded]);
  useEffect(() => {
    if (!loaded || !novel || novel.textIndexed !== false || novel.remotePdf) return;
    const timer = setTimeout(() => { void ensureBookIndexed(novel).catch(() => {}); }, 400);
    return () => clearTimeout(timer);
  }, [loaded, novel?.id]);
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
  const [cloudError, setCloudError] = useState(""), [cloudLoading, setCloudLoading] = useState(true), [syncingLocal, setSyncingLocal] = useState(false);
  const [workPending, setWorkPending] = useState(0);
  const refreshing = useRef<Promise<void> | null>(null);
  const lastQueueAttempt = useRef(0);
  const refreshCloud = useCallback(() => {
    if (refreshing.current) return refreshing.current;
    setCloudLoading(true);
    refreshing.current = (async () => {
      try {
        const remote = await cloudBooks();
        if (!remote) throw new Error("Cloud books aren’t configured on this link. Open novelnest-coral.vercel.app to access your shared library.");
        const local = await allBooks().catch(() => []);
        for (const summary of local.filter(book => book.pendingCloudUpload || !book.cloud)) if (remote.some(book => book.id === summary.id)) await markCloudBook(summary.id);
        for (const item of remote) if (local.some(book => book.id === item.id) && item.progressUpdatedAt) await savePosition(item.id, item.currentPage, item.scroll, item.progressUpdatedAt, true);
        const updated = await allBooks().catch(() => []), localIds = new Set(updated.map(book => book.id)), deleted = await deletedBooks();
        setBooks([...updated.map(book => ({ ...book, cloud: remote.some(item => item.id === book.id) })), ...remote.filter(book => !deleted[book.id] && !localIds.has(book.id))]);
        if (!window.location.pathname.startsWith("/reader")) setNovel(await getNovel().catch(() => undefined) ?? null);
        setCloudError("");
      } catch (error) { if (error instanceof CloudRequestError && error.status === 409 && error.message.startsWith("Not enough cloud storage.")) setUploadError(error.message); setCloudError(error instanceof Error ? error.message : "Couldn’t load cloud books. Check your connection and retry."); }
      finally { setCloudLoading(false); refreshing.current = null; }
    })();
    return refreshing.current;
  }, []);
  useEffect(() => {
    if (!loaded) return;
    const error = (value: unknown) => { setCloudError(storageError(value)); if (value instanceof CloudRequestError && value.message.startsWith("Not enough cloud storage.")) setUploadError(value.message); };
    const run = () => { void drainBookJobs(error); };
    run(); const timer = setInterval(run, 10000);
    window.addEventListener("online", run); document.addEventListener("visibilitychange", run);
    const updated = () => { void jobs().then(value => setWorkPending(Object.keys(value).length)); void Promise.all([allBooks(), deletedBooks()]).then(([local, deleted]) => setBooks(previous => [...local, ...previous.filter(book => !deleted[book.id] && !local.some(item => item.id === book.id))])); };
    updated();
    window.addEventListener("novelnest-library-updated", updated);
    return () => { clearInterval(timer); window.removeEventListener("online", run); document.removeEventListener("visibilitychange", run); window.removeEventListener("novelnest-library-updated", updated); };
  }, [loaded]);
  const syncLocalBooks = async () => {
    if (syncingLocal) return;
    setSyncingLocal(true);
    try {
      for (const summary of books.filter(book => !book.cloud)) {
        const book = await get<Novel>("books", summary.id);
        if (book) await prepareBookChat({ ...book, cloud: false }, new AbortController().signal, value => setMessage(value));
      }
      await refreshCloud(); await syncReadingProgress(); setMessage("Books synced. Open the same production link on your other device.");
    } catch (error) { setCloudError(storageError(error)); }
    finally { setSyncingLocal(false); }
  };
  useEffect(() => {
    if (!loaded) return;
    const refresh = (event?: Event) => { if (event?.type === "online") lastQueueAttempt.current = 0; if (!document.hidden) void refreshCloud(); };
    const synced = () => { if (!window.location.pathname.startsWith("/reader")) void Promise.all([allBooks(), deletedBooks()]).then(([local, deleted]) => setBooks(previous => [...local, ...previous.filter(book => !deleted[book.id] && !local.some(item => item.id === book.id))])); };
    refresh(); window.addEventListener("online", refresh); window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    const retryTimer = window.setInterval(refresh, 30000);
    window.addEventListener("novelnest-progress-synced", synced);
    return () => { clearInterval(retryTimer); window.removeEventListener("online", refresh); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); window.removeEventListener("novelnest-progress-synced", synced); };
  }, [loaded, refreshCloud]);
  useEffect(() => {
    if (!loaded) return;
    const sync = () => { if (!document.hidden) void syncReadingProgress().catch(() => {}); };
    const poll = () => { if (!document.hidden) void syncReadingProgress(false).catch(() => {}); };
    sync(); const timer = window.setInterval(poll, 10000);
    window.addEventListener("online", sync); window.addEventListener("focus", sync); document.addEventListener("visibilitychange", sync);
    return () => { clearInterval(timer); window.removeEventListener("online", sync); window.removeEventListener("focus", sync); document.removeEventListener("visibilitychange", sync); };
  }, [loaded]);
  const toast = useCallback((value: string) => setMessage(value), []);
  useEffect(() => { if (!message) return; const timer = setTimeout(() => setMessage(""), 5500); return () => clearTimeout(timer); }, [message]);
  const retryDictionary = useCallback(() => { void ensureDictionary(setDictionary, true).catch(e => setDictionary({ state: "error", progress: 0, count: 0, error: storageError(e) })); }, []);
  useEffect(() => {
    let active = true;
    Promise.all([getNovel(), allBooks()]).then(([book, shelf]) => { if (active) { setNovel(book ?? null); setBooks(previous => [...shelf, ...previous.filter(item => !shelf.some(local => local.id === item.id))]);  } }).catch(e => toast(storageError(e))).finally(() => { if (active) setLoaded(true); });
    try {
      const value = JSON.parse(localStorage.getItem("novelnest-preferences") || "null");
      if (value) setPreferencesState({ pdfPageColor: ["original", "ivory", "grey"].includes(value.pdfPageColor) ? value.pdfPageColor : defaultPreferences.pdfPageColor, theme: ["sepia", "pink", "dark", "black"].includes(value.theme) ? value.theme : defaultPreferences.theme, fontSize: Math.max(16, Math.min(30, Number(value.fontSize) || 20)), lineHeight: Math.max(1.5, Math.min(2.3, Number(value.lineHeight) || 1.9)), font: value.font === "sans" ? "sans" : "serif", onlineLookup: true, aiLookup: true, pdfZoom: Math.max(.75, Math.min(3, Number(value.pdfZoom) || 1)), readingAmbience: "off", pageTransitions: true });
    } catch { /* Defaults remain usable if preferences were corrupted. */ }
    let dictionaryTimer: ReturnType<typeof setTimeout>, idle: number | undefined;
    const startDictionary = () => { if (active) void ensureDictionary(setDictionary).catch(e => setDictionary({ state: "error", progress: 0, count: 0, error: storageError(e) })); };
    const scheduleDictionary = () => { clearTimeout(dictionaryTimer); dictionaryTimer = setTimeout(() => { if (document.hidden) { scheduleDictionary(); return; } if ("requestIdleCallback" in window) idle = window.requestIdleCallback(startDictionary, { timeout: 2000 }); else startDictionary(); }, 2000); };
    const needed = () => { clearTimeout(dictionaryTimer); if (idle !== undefined) window.cancelIdleCallback?.(idle); startDictionary(); };
    void dictionaryInstalled().then(ready => { if (active) { if (ready) startDictionary(); else scheduleDictionary(); } });
    window.addEventListener("novelnest-dictionary-needed", needed);
    setOnline(navigator.onLine);
    const onOnline = () => { setOnline(true); scheduleDictionary(); }, onOffline = () => setOnline(false);
    const onInstall = (e: Event) => { e.preventDefault(); setInstallEvent(e as InstallEvent); };
    const installed = () => setInstallEvent(null);
    window.addEventListener("online", onOnline); window.addEventListener("offline", onOffline);
    window.addEventListener("beforeinstallprompt", onInstall); window.addEventListener("appinstalled", installed);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).then(() => { if (active) setShellReady(true); }).catch(() => { if (active) toast("Offline app setup didn’t finish. Keep this tab online and reload to retry."); });
    }
    return () => { active = false; clearTimeout(dictionaryTimer); if (idle !== undefined) window.cancelIdleCallback?.(idle); window.removeEventListener("novelnest-dictionary-needed", needed); window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); window.removeEventListener("beforeinstallprompt", onInstall); window.removeEventListener("appinstalled", installed); };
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
    const openedAt = performance.now();
    setUploadError(null);
    setUpload({ filename: file.name, size: file.size, progress: 0, label: "Getting things ready…", saving: false });
    try {
      const { parsePdf } = await import("@/lib/pdf");
      const result = await parsePdf(file, controller.signal, (progress, label) => setUpload(previous => previous && { ...previous, progress, label }), true);
      controller.signal.throwIfAborted();
      result.novel.cloud = false;
      result.novel.pendingCloudUpload = true;
      controller.signal.throwIfAborted();
      setUpload(previous => previous && { ...previous, progress: 99, saving: true, label: "Saving your offline copy…" });
      await saveNovel(result.novel, result.pages);
      await enqueueUpload(result.novel.id); startBookOpen(result.novel.id, openedAt);
      const { pdf: savedPdf, ...summary } = result.novel;
      setBooks(previous => [summary, ...previous.filter(book => book.id !== summary.id)]);
      setNovel(result.novel);
      void navigator.storage?.persist?.().catch(() => false);
      setUpload(null); router.push("/reader/"); lastQueueAttempt.current = 0; busy.current = false;
      setTimeout(() => { void drainBookJobs(error => { setCloudError(storageError(error)); if (error instanceof CloudRequestError && error.message.startsWith("Not enough cloud storage.")) setUploadError(error.message); }); }, 400);
    } catch (error) {
      setUpload(null);
      if (!controller.signal.aborted) setUploadError(storageError(error));
    } finally { busy.current = false; abortController.current = null; }
  };
  const acceptFile = (file: File) => { if (!busy.current) void processFile(file); };
  const openBook = async (id: string) => {
    startBookOpen(id);
    try {
      const local = await allBooks();
      void syncReadingProgress().catch(() => {});
      if (!local.some(book => book.id === id)) {
        const summary = books.find(book => book.id === id);
        if (!summary) throw new Error("This book is no longer on your shelf.");
        await saveNovel({ ...summary, cloud: true, remotePdf: true, pdf: new Blob([], { type: "application/pdf" }) }, []);
      }
      const book = await activateBook(id); setNovel(book); router.push("/reader/");
    }
    catch (error) { toast(storageError(error)); }
  };
  const removeBook = async (id: string) => {
    await cancelBookUpload(id);
    await deleteBook(id);
    setNovel(await getNovel() ?? null); setBooks(previous => previous.filter(book => book.id !== id));
    void drainBookJobs().then(() => drainBookJobs()).then(() => refreshCloud());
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
      setConfirmClear(false); setPanel(null); router.push("/");
    } catch (error) { toast(storageError(error)); } finally { setClearing(false); }
  };
  const readerSettings = typeof window !== "undefined" && window.location.pathname.startsWith("/reader");
  return <Context.Provider value={{ novel, setNovel, books, openBook, removeBook, loaded, preferences, setPreferences, dictionary, retryDictionary, shellReady, online, choosePdf: () => fileInput.current?.click(), acceptFile, openSample, showSettings: () => { setConfirmClear(false); setPanel("settings"); }, showInfo: () => setPanel("info"), toast, canInstall: !!installEvent, install, cloudError, cloudLoading, retryCloud: () => { lastQueueAttempt.current = 0; void refreshCloud(); void drainBookJobs(error => setCloudError(storageError(error)), true); void syncReadingProgress().catch(() => {}); }, syncLocalBooks, syncingLocal, workPending }}>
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
    {uploadError && <Dialog title={uploadError.startsWith("Not enough cloud storage.") ? "Free up library space" : "We couldn’t open that novel"} onClose={() => setUploadError(null)}><p role="alert">{uploadError}</p><div className="dialog-actions">{uploadError.startsWith("Not enough cloud storage.") && <button className="button primary" onClick={() => router.push("/")}>Go to library</button>}<button className="button primary" onClick={() => { setUploadError(null); fileInput.current?.click(); }}>Choose another PDF</button></div></Dialog>}
    {panel === "info" && <Dialog title="Your own little reading corner" onClose={() => setPanel(null)}>
      <p>Upload a PDF, settle into the reader, and tap a word in its text layer for its meaning. Ask the book companion for summaries, character details and help understanding the book.</p>
      <div className="info-row"><ShieldCheck /><div><strong>Your book stays with you</strong><p>Your cloud shelf holds up to 100 MB of PDFs, with a 50 MB limit per book. Delete books to free up space when needed. Reading history stays in this browser; downloaded books also stay available offline. For a missing meaning, choose Search online to send only that word to the free dictionary and, as a last resort, Gemini. The result appears in the same popup and is saved for offline use. Contextual explanation buttons send only the displayed sentence, paragraph, or selected lines to Gemini when you ask; Book chat can send the selected book’s readable text to Gemini when you ask a question. If Gemini is unavailable, Groq, OpenRouter free models, or enabled Mistral/Cloudflare receive selected book passages or the requested word/excerpt as backups.</p></div></div>
      <div className="info-row"><WifiOff /><div><strong>Away from the internet? Keep reading.</strong><p>Wait for the app and dictionary to finish downloading before going offline. The first visit needs a connection.</p></div></div>
      <p className="small muted">Original PDF pages are displayed, including covers and scans. On image-only pages, choose Recognize text on this page for optional English OCR on your device. The first OCR use downloads recognition files. Reading text and saved highlights remain available below the page. Clearing browser data may remove your novel and words, so keep your original PDF files as a backup.</p>
      <div className="license-note">English entries: WordNet 3.1 (<a href="/dictionary/WORDNET-LICENSE.txt" target="_blank" rel="noreferrer">license</a>) with supplemental Webster’s JSON from <a href="https://github.com/adambom/dictionary" target="_blank" rel="noreferrer">adambom/dictionary</a> (<a href="/dictionary/LICENSE.md" target="_blank" rel="noreferrer">MIT license</a>). Online definitions: <a href="https://dictionaryapi.dev" target="_blank" rel="noreferrer">Free Dictionary API</a>, with entry-specific source/license links. AI explanations come from Gemini, Groq, OpenRouter free models or enabled Mistral/Cloudflare and can be inaccurate. Dictionaries have omissions and sometimes dated language. </div>
    </Dialog>}
    {panel === "settings" && <Dialog title={confirmClear ? "Clear this reading corner?" : "Make yourself comfortable"} onClose={() => { if (!clearing) setPanel(null); }} dismissible={!clearing}>
      {confirmClear ? <><p>This removes all novels, reading progress, bookmarks, highlights, downloaded dictionary, custom meanings, saved chats, and preferences from this browser. Your cloud books stay on the cloud shelf; remove them there individually to delete them.</p><p className="muted small">Local reading history cannot be restored after clearing. This cannot be undone.</p><div className="dialog-actions"><button className="button secondary" disabled={clearing} onClick={() => setConfirmClear(false)}>Keep my data</button><button className="button danger" disabled={clearing || dictionary.state === "loading"} onClick={() => void clear()}>{clearing ? "Clearing…" : "Clear all data"}</button></div></> : <>
        <p className="muted">A few small things to make reading feel like you.</p>
        {!readerSettings && <><label className="field-label">Reading theme</label><div className="theme-options">{([{ key: "sepia", label: "Warm paper", icon: Leaf }, { key: "pink", label: "Baby pink", icon: Heart }, { key: "dark", label: "Nightfall", icon: Moon }, { key: "black", label: "Jet black", icon: Moon }] as const).map(({ key, label, icon: Icon }) => <button className={`theme-option ${key} ${preferences.theme === key ? "selected" : ""}`} key={key} aria-pressed={preferences.theme === key} onClick={() => setPreferences({ ...preferences, theme: key })}><Icon size={19} />{label}{preferences.theme === key && <Check size={14} />}</button>)}</div></>}
        <><span className="field-label">PDF page colour</span><div className="theme-options pdf-color-options" role="group" aria-label="PDF page colour">{([{ key: "original", label: "Original white", icon: Sun, style: "original" }, { key: "ivory", label: "Warm ivory", icon: Leaf, style: "sepia" }, { key: "grey", label: "Dark", icon: Moon, style: "black" }] as const).map(({ key, label, icon: Icon, style }) => <button key={key} className={`theme-option ${style} ${preferences.pdfPageColor === key ? "selected" : ""}`} aria-pressed={preferences.pdfPageColor === key} onClick={() => setPreferences({ ...preferences, pdfPageColor: key })}><Icon size={22} />{label}{preferences.pdfPageColor === key && <Check size={14} />}</button>)}</div></>
        <p className="small muted">Softens the PDF itself, independently of the app theme. Colours in pictures also change; choose Original white to keep them as printed.</p>
        {novel && typeof window !== "undefined" && window.location.pathname.startsWith("/reader") && <form className="settings-word-lookup" onSubmit={event => { event.preventDefault(); const word = lookupWord.trim(); if (!word) return; setPanel(null); setLookupWord(""); requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("novelnest-lookup", { detail: word }))); }}><label className="field-label" htmlFor="settings-word">Look up a word</label><div className="jump-row"><input id="settings-word" aria-label="Look up a word" placeholder="An English word…" maxLength={80} value={lookupWord} onChange={event => setLookupWord(event.target.value)} /><button className="button primary" aria-label="Find meaning" disabled={!lookupWord.trim()}>Find meaning</button></div></form>}
        <button className="text-button danger-text" disabled={dictionary.state === "loading"} onClick={() => setConfirmClear(true)}><Trash2 size={16} />Clear all local data</button>
        {dictionary.state === "loading" && <p className="small muted">Data can be cleared once the dictionary download finishes.</p>}
      </>}
    </Dialog>}
  </Context.Provider>;
}
