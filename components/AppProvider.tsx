"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Check, CheckCheck, Download, FileText, Heart, Leaf, LoaderCircle, Monitor, Moon, ShieldCheck, Trash2, WifiOff, X } from "lucide-react";
import { Dialog } from "./Dialog";
import { activateBook, allBooks, allVocabulary, clearData, deleteBook, getNovel, put, saveNovel, storageError } from "@/lib/storage";
import { ensureDictionary, clearDictionaryMemory } from "@/lib/dictionary";
import { defaultPreferences, type BookSummary, type DictionaryStatus, type Novel, type Preferences } from "@/lib/types";

type InstallEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
type AppContext = {
  novel: Novel | null; setNovel: React.Dispatch<React.SetStateAction<Novel | null>>;
  books: BookSummary[]; openBook: (id: string) => Promise<void>; removeBook: (id: string) => Promise<void>;
  loaded: boolean; preferences: Preferences; setPreferences: (value: Preferences) => void;
  dictionary: DictionaryStatus; retryDictionary: () => void; shellReady: boolean; online: boolean;
  vocabularyCount: number; refreshVocabulary: () => Promise<void>;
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
  const [vocabularyCount, setVocabularyCount] = useState(0);
  const [panel, setPanel] = useState<"settings" | "info" | null>(null), [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [message, setMessage] = useState("");
  const [upload, setUpload] = useState<{ filename: string; size: number; progress: number; label: string; saving: boolean } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const fileInput = useRef<HTMLInputElement>(null), abortController = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const toast = useCallback((value: string) => setMessage(value), []);
  useEffect(() => { if (!message) return; const timer = setTimeout(() => setMessage(""), 5500); return () => clearTimeout(timer); }, [message]);
  const refreshVocabulary = useCallback(async () => { setVocabularyCount((await allVocabulary()).length); }, []);
  const retryDictionary = useCallback(() => { void ensureDictionary(setDictionary, true).catch(e => setDictionary({ state: "error", progress: 0, count: 0, error: storageError(e) })); }, []);
  useEffect(() => {
    let active = true;
    Promise.all([getNovel(), allBooks()]).then(([book, shelf]) => { if (active) { setNovel(book ?? null); setBooks(shelf); } }).catch(e => toast(storageError(e))).finally(() => { if (active) setLoaded(true); });
    void refreshVocabulary().catch(e => toast(storageError(e)));
    try {
      const value = JSON.parse(localStorage.getItem("novelnest-preferences") || "null");
      if (value) setPreferencesState({ theme: ["sepia", "pink", "dark"].includes(value.theme) ? value.theme : defaultPreferences.theme, fontSize: Math.max(16, Math.min(30, Number(value.fontSize) || 20)), lineHeight: Math.max(1.5, Math.min(2.3, Number(value.lineHeight) || 1.9)), font: value.font === "sans" ? "sans" : "serif", onlineLookup: value.onlineLookup !== false, aiLookup: value.aiLookup !== false, pdfZoom: Math.max(.75, Math.min(3, Number(value.pdfZoom) || 1)), readingAmbience: ["theme", "rain", "stars", "off"].includes(value.readingAmbience) ? value.readingAmbience : defaultPreferences.readingAmbience, pageTransitions: value.pageTransitions !== false });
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
    return () => { active = false; window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); window.removeEventListener("beforeinstallprompt", onInstall); window.removeEventListener("appinstalled", installed); };
  }, [refreshVocabulary, retryDictionary, toast]);
  useEffect(() => { document.documentElement.dataset.theme = preferences.theme; }, [preferences.theme]);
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
      setUpload(previous => previous && { ...previous, progress: 97, saving: true, label: "Saving securely on your device…" });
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
    try { const book = await activateBook(id); setNovel(book); window.location.assign("/reader/"); }
    catch (error) { toast(storageError(error)); }
  };
  const removeBook = async (id: string) => {
    await deleteBook(id);
    const [book, shelf] = await Promise.all([getNovel(), allBooks()]);
    setNovel(book ?? null); setBooks(shelf);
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
      setNovel(null); setBooks([]); setVocabularyCount(0); setPreferencesState(defaultPreferences);
      setDictionary({ state: "error", progress: 0, count: 0, error: "Dictionary removed. Download it again when you’re ready." });
      setConfirmClear(false); setPanel(null); window.location.assign("/");
    } catch (error) { toast(storageError(error)); } finally { setClearing(false); }
  };
  return <Context.Provider value={{ novel, setNovel, books, openBook, removeBook, loaded, preferences, setPreferences, dictionary, retryDictionary, shellReady, online, vocabularyCount, refreshVocabulary, choosePdf: () => fileInput.current?.click(), acceptFile, openSample, showSettings: () => { setConfirmClear(false); setPanel("settings"); }, showInfo: () => setPanel("info"), toast, canInstall: !!installEvent, install }}>
    {children}
    <input ref={fileInput} className="sr-only" type="file" accept="application/pdf,.pdf" aria-label="Choose a novel PDF" onChange={e => { const file = e.target.files?.[0]; if (file) acceptFile(file); e.target.value = ""; }} />
    {message && <div className="toast" role="status"><CheckCheck size={18} /><span>{message}</span><button aria-label="Dismiss notification" onClick={() => setMessage("")}><X size={16} /></button></div>}
    {upload && <Dialog title="Making room for a good story" onClose={() => abortController.current?.abort()} dismissible={false}>
      <div className="file-preview"><FileText size={28} /><div><strong>{upload.filename}</strong><span>{(upload.size / 1024 / 1024).toFixed(2)} MB · PDF document</span></div></div>
      <div className="processing-label" role="status"><LoaderCircle className="spin" size={16} />{upload.label}<span>{upload.progress}%</span></div>
      <div className="progress-track"><div style={{ width: `${upload.progress}%` }} /></div>
      <p className="small muted">Your PDF stays on this device. A long novel may take a moment.</p>
      <button className="button secondary full" disabled={upload.saving} onClick={() => abortController.current?.abort()}>{upload.saving ? "Finishing…" : "Cancel"}</button>
    </Dialog>}
    {uploadError && <Dialog title="We couldn’t open that novel" onClose={() => setUploadError(null)}><p role="alert">{uploadError}</p><div className="dialog-actions"><button className="button primary" onClick={() => { setUploadError(null); fileInput.current?.click(); }}>Choose another PDF</button></div></Dialog>}
    {panel === "info" && <Dialog title="Your own little reading corner" onClose={() => setPanel(null)}>
      <p>Upload a PDF, settle into the reader, and tap a word in its text layer for its meaning. Save the words you love in your vocabulary notebook.</p>
      <div className="info-row"><ShieldCheck /><div><strong>Your book stays with you</strong><p>PDFs, reading history, and vocabulary stay in this browser. For a missing meaning, choose Search online to send only that word to the free dictionary and, as a last resort, Gemini. The result appears in the same popup and is saved for offline use. Contextual explanation buttons send only the displayed sentence, paragraph, or selected lines to Gemini when you ask; the entire PDF is never sent.</p></div></div>
      <div className="info-row"><WifiOff /><div><strong>Away from the internet? Keep reading.</strong><p>Wait for the app and dictionary to finish downloading before going offline. The first visit needs a connection.</p></div></div>
      <p className="small muted">Original PDF pages are displayed, including covers and scans. On image-only pages, choose Recognize text on this page for optional English OCR on your device. The first OCR use downloads recognition files. Reading text and saved highlights remain available below the page. Clearing browser data may remove your novel and words, so export your notebook regularly.</p>
      <div className="license-note">English entries: WordNet 3.1 (<a href="/dictionary/WORDNET-LICENSE.txt" target="_blank" rel="noreferrer">license</a>) with supplemental Webster’s JSON from <a href="https://github.com/adambom/dictionary" target="_blank" rel="noreferrer">adambom/dictionary</a> (<a href="/dictionary/LICENSE.md" target="_blank" rel="noreferrer">MIT license</a>). Online definitions: <a href="https://dictionaryapi.dev" target="_blank" rel="noreferrer">Free Dictionary API</a>, with entry-specific source/license links. AI explanations come from Gemini and can be inaccurate. Dictionaries have omissions and sometimes dated language. Roman Urdu is available in a small set of original examples, your own meanings, and Gemini’s final fallback.</div>
    </Dialog>}
    {panel === "settings" && <Dialog title={confirmClear ? "Clear this reading corner?" : "Make yourself comfortable"} onClose={() => { if (!clearing) setPanel(null); }} dismissible={!clearing}>
      {confirmClear ? <><p>This removes all novels, reading progress, bookmarks, highlights, downloaded dictionary, custom meanings, vocabulary, and preferences from this browser.</p><p className="muted small">Export your vocabulary from the notebook first. This cannot be undone.</p><div className="dialog-actions"><button className="button secondary" disabled={clearing} onClick={() => setConfirmClear(false)}>Keep my data</button><button className="button danger" disabled={clearing || dictionary.state === "loading"} onClick={() => void clear()}>{clearing ? "Clearing…" : "Clear all data"}</button></div></> : <>
        <p className="muted">A few small things to make reading feel like you.</p>
        <label className="field-label">Reading theme</label><div className="theme-options">{([{ key: "sepia", label: "Warm paper", icon: Leaf }, { key: "pink", label: "Baby pink", icon: Heart }, { key: "dark", label: "Nightfall", icon: Moon }] as const).map(({ key, label, icon: Icon }) => <button className={`theme-option ${key} ${preferences.theme === key ? "selected" : ""}`} key={key} aria-pressed={preferences.theme === key} onClick={() => setPreferences({ ...preferences, theme: key })}><Icon size={19} />{label}{preferences.theme === key && <Check size={14} />}</button>)}</div>
        <label className="field-label" htmlFor="reading-ambience">Reading atmosphere</label><select id="reading-ambience" value={preferences.readingAmbience} onChange={e => setPreferences({ ...preferences, readingAmbience: e.target.value as Preferences["readingAmbience"] })}><option value="theme">Match theme · leaves, petals, or stars</option><option value="rain">Soft rain</option><option value="stars">Starry sky</option><option value="off">Still · no background animation</option></select>
        <label className="online-setting"><input type="checkbox" checked={preferences.pageTransitions} onChange={e => setPreferences({ ...preferences, pageTransitions: e.target.checked })} /><span><strong>Smooth page transitions</strong><small>Gentle fades as pages and themes change. Animations work offline and respect your device’s reduced-motion setting.</small></span></label>
        <label className="field-label" htmlFor="font-size">Text size <span>{preferences.fontSize}px</span></label><input id="font-size" type="range" min="16" max="30" step="1" value={preferences.fontSize} onChange={e => setPreferences({ ...preferences, fontSize: +e.target.value })} />
        <label className="field-label" htmlFor="line-height">Line spacing <span>{preferences.lineHeight.toFixed(1)}</span></label><input id="line-height" type="range" min="1.5" max="2.3" step="0.1" value={preferences.lineHeight} onChange={e => setPreferences({ ...preferences, lineHeight: +e.target.value })} />
        <label className="field-label" htmlFor="font-family">Typeface</label><select id="font-family" value={preferences.font} onChange={e => setPreferences({ ...preferences, font: e.target.value as Preferences["font"] })}><option value="serif">Bookish serif</option><option value="sans">Simple sans serif</option></select>
        <label className="online-setting"><input type="checkbox" checked={preferences.onlineLookup} onChange={e => setPreferences({ ...preferences, onlineLookup: e.target.checked })} /><span><strong>Online dictionary fallback</strong><small>Allow the Search online button for missing words. Only that word is sent, and results stay in the same popup and are saved offline.</small></span></label>
        <label className="online-setting"><input type="checkbox" checked={preferences.aiLookup} disabled={!preferences.onlineLookup} onChange={e => setPreferences({ ...preferences, aiLookup: e.target.checked })} /><span><strong>Gemini as a final fallback</strong><small>Allow word help and contextual explanations. Only the word or short excerpt you explicitly ask to explain is sent to Gemini. AI can make mistakes; usage limits apply.</small></span></label>
        <div className="settings-download"><Download size={20} /><div><strong>{dictionary.state === "ready" ? `${dictionary.count.toLocaleString()} offline dictionary entries` : dictionary.state === "loading" ? `Downloading dictionary · ${dictionary.progress}%` : "Dictionary needs attention"}</strong><span>{dictionary.state === "error" ? dictionary.error : shellReady ? "App saved for offline reading" : "App offline setup pending"}</span></div>{dictionary.state === "error" && <button className="text-button" onClick={retryDictionary}>Retry</button>}</div>
        {installEvent && <button className="button secondary full" onClick={() => void install()}><Monitor size={17} />Install NovelNest</button>}
        <p className="small muted">On Android, open the browser menu → Add to home screen. On iPhone or iPad, use Safari → Share → Add to Home Screen. Installation requires HTTPS. Browser storage can be removed by the device; export your saved words to keep a backup.</p>
        <button className="text-button danger-text" disabled={dictionary.state === "loading"} onClick={() => setConfirmClear(true)}><Trash2 size={16} />Clear all local data</button>
        {dictionary.state === "loading" && <p className="small muted">Data can be cleared once the dictionary download finishes.</p>}
      </>}
    </Dialog>}
  </Context.Provider>;
}
