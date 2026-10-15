export type Theme = "light" | "sepia" | "dark";
export interface Preferences { theme: Theme; fontSize: number; lineHeight: number; font: "serif" | "sans" }
export const defaultPreferences: Preferences = { theme: "light", fontSize: 20, lineHeight: 1.9, font: "serif" };
export interface Novel {
  id: string; title: string; filename: string; size: number;
  pageCount: number; currentPage: number; scroll: number; addedAt: string;
  pdf: Blob; outline: { title: string; page: number }[];
}
export interface ReadingPage { number: number; paragraphs: string[] }
export interface Meaning { word: string; definition: string; romanUrdu: string; source: "custom" | "Webster’s dictionary" | "NovelNest" | "unavailable"; matchedWord?: string }
export interface Vocabulary extends Meaning { note: string; savedAt: string }
export interface DictionaryStatus { state: "loading" | "ready" | "error"; progress: number; count: number; error?: string }
