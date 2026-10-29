export type Theme = "sepia" | "pink" | "dark" | "black";
export interface Preferences { theme: Theme; pdfPageColor: "original" | "ivory" | "grey"; fontSize: number; lineHeight: number; font: "serif" | "sans"; onlineLookup: boolean; aiLookup: boolean; pdfZoom: number; readingAmbience: "theme" | "rain" | "stars" | "off"; pageTransitions: boolean }
export const defaultPreferences: Preferences = { theme: "sepia", pdfPageColor: "original", fontSize: 20, lineHeight: 1.9, font: "serif", onlineLookup: true, aiLookup: true, pdfZoom: 1, readingAmbience: "off", pageTransitions: true };
export interface Novel {
  offlineReady?: boolean;
  cacheState?: "downloading" | "paused";
  searchRevision?: number;
  textIndexed?: boolean;
  remotePdf?: boolean;
  cloud?: boolean;
  pendingCloudUpload?: boolean;
  progressUpdatedAt?: number;
  id: string; title: string; filename: string; size: number;
  pageCount: number; currentPage: number; scroll: number; addedAt: string;
  pdf: Blob; outline: { title: string; page: number }[];
}
export interface OcrPage { width: number; height: number; words: { text: string; x: number; y: number; width: number; height: number }[] }
export interface ReadingPage { number: number; paragraphs: string[]; ocr?: OcrPage }
export type BookSummary = Omit<Novel, "pdf">;
export interface TextPoint { paragraph: number; offset: number }
export type HighlightColor = "yellow" | "pink" | "green";
interface SavedPassage { id: string; bookId: string; page: number; quote: string; createdAt: string }
export interface Bookmark extends SavedPassage { kind: "bookmark"; scroll: number }
export interface PassageHighlight extends SavedPassage { kind: "highlight"; start: TextPoint; end: TextPoint; color: HighlightColor }
export type Annotation = Bookmark | PassageHighlight;
export interface Meaning { word: string; definition: string; romanUrdu: string; source: "custom" | "WordNet" | "Webster’s dictionary" | "Free Dictionary API" | "Gemini AI" | "Groq AI" | "OpenRouter AI" | "Mistral AI" | "Cloudflare AI" | "NovelNest" | "unavailable"; matchedWord?: string; attribution?: { name: string; url: string }[] }
export interface Vocabulary extends Meaning { note: string; savedAt: string }
export interface DictionaryStatus { state: "loading" | "ready" | "error"; progress: number; count: number; error?: string }
