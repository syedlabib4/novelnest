import type { Meaning } from "./types";
import { normalizeWord } from "./words";

export class OnlineDictionaryError extends Error {}
const validLink = (value: unknown): value is string => typeof value === "string" && /^https:\/\//i.test(value) && value.length < 1500;

export async function lookupOnline(value: string, signal: AbortSignal): Promise<Meaning | null> {
  const word = normalizeWord(value);
  if (!/^[a-z][a-z' -]{0,79}$/.test(word)) return null;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.throwIfAborted(); signal.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, { signal: controller.signal, credentials: "omit", referrerPolicy: "no-referrer", headers: { Accept: "application/json" } });
    if (response.status === 404) return null;
    if (response.status === 429) throw new OnlineDictionaryError("The online dictionary is busy. Please try again in a little while.");
    if (!response.ok) throw new OnlineDictionaryError("The online dictionary is unavailable right now. Please try again later.");
    const length = Number(response.headers.get("content-length") || 0);
    if (length > 1_000_000) throw new OnlineDictionaryError("The online dictionary returned an unexpectedly large entry.");
    const raw = await response.text();
    if (raw.length > 1_000_000) throw new OnlineDictionaryError("The online dictionary returned an unexpectedly large entry.");
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) throw new OnlineDictionaryError("The online dictionary returned an unreadable response.");
    const definitions = new Set<string>(), attribution = new Map<string, string>();
    for (const entry of data.slice(0, 8)) {
      if (!entry || typeof entry !== "object") continue;
      // Never attach a response for a different word to the requested word.
      if (typeof entry.word !== "string" || normalizeWord(entry.word) !== word) continue;
      if (entry.license && validLink(entry.license.url)) attribution.set(entry.license.url, typeof entry.license.name === "string" ? entry.license.name.slice(0, 100) : "Entry license");
      if (Array.isArray(entry.sourceUrls)) for (const url of entry.sourceUrls.slice(0, 3)) if (validLink(url)) attribution.set(url, "Definition source");
      if (!Array.isArray(entry.meanings)) continue;
      for (const meaning of entry.meanings.slice(0, 12)) {
        if (!meaning || !Array.isArray(meaning.definitions)) continue;
        const pos = typeof meaning.partOfSpeech === "string" ? meaning.partOfSpeech.slice(0, 30) : "";
        for (const item of meaning.definitions.slice(0, 8)) {
          if (typeof item?.definition !== "string" || !item.definition.trim()) continue;
          definitions.add(`${pos ? `(${pos}) ` : ""}${item.definition.trim().slice(0, 2000)}`);
          if (definitions.size >= 30) break;
        }
        if (definitions.size >= 30) break;
      }
      if (definitions.size >= 30) break;
    }
    if (!definitions.size) return null;
    return { word, definition: [...definitions].map((text, i) => definitions.size > 1 ? `${i + 1}. ${text}` : text).join("\n\n"), romanUrdu: "", source: "Free Dictionary API", attribution: [...attribution].map(([url, name]) => ({ name, url })) };
  } catch (error) {
    if (signal.aborted) throw signal.reason ?? new DOMException("Cancelled", "AbortError");
    if (error instanceof OnlineDictionaryError) throw error;
    throw new OnlineDictionaryError(controller.signal.aborted ? "The online dictionary took too long. Please try again." : "Couldn’t reach the online dictionary. Check your connection and try again.");
  } finally { clearTimeout(timeout); signal.removeEventListener("abort", cancel); }
}

export async function lookupGemini(value: string, signal: AbortSignal, purpose: "dictionary" | "simple" = "dictionary"): Promise<Meaning | null> {
  const word = normalizeWord(value);
  const response = await fetch("/api/meaning", { method: "POST", signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]), credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ word, ...(purpose === "simple" ? { purpose } : {}) }) });
  if (!response.headers.get("content-type")?.includes("application/json")) throw new OnlineDictionaryError("The AI assistant is unavailable here. Your offline dictionary still works.");
  const result = await response.json();
  if (!response.ok) throw new OnlineDictionaryError(typeof result.error === "string" ? result.error : "The AI assistant couldn’t look up this word. Please try again later.");
  if (result.found === false) return null;
  if (result.word !== word || typeof result.definition !== "string" || !result.definition.trim() || typeof result.romanUrdu !== "string") throw new OnlineDictionaryError("The AI assistant returned an incomplete explanation. You can add your own meaning.");
  return { word, definition: result.definition.slice(0, 2000), romanUrdu: result.romanUrdu.slice(0, 1000), source: result.source === "Cloudflare AI" ? "Cloudflare AI" : result.source === "Mistral AI" ? "Mistral AI" : result.source === "OpenRouter AI" ? "OpenRouter AI" : result.source === "Groq AI" ? "Groq AI" : "Gemini AI" };
}
