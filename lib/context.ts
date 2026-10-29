export type ExplanationType = "sentence" | "paragraph" | "selection";
export interface ReadingContext { sentence: string; paragraph: string; partial: boolean; atPageStart?: boolean; atPageEnd?: boolean }
export interface ContextExplanation { simpleEnglish: string; romanUrdu: string; wordMeaning: string; provider?: "Gemini" | "Groq" | "OpenRouter" | "Mistral" | "Cloudflare" }
export const CONTEXT_LIMIT = 4000;
export const cleanExcerpt = (text: string) => text.replace(/\u00ad/g, "").replace(/\s+/g, " ").trim();
export const cleanPassage = (text: string) => text.replace(/\r\n?/g, "\n").split(/\n\s*\n/).map(cleanExcerpt).filter(Boolean).join("\n\n");

// Preserve character positions while preventing common titles/initials from
// becoming false sentence boundaries. Intl handles quotes and punctuation.
export function contextAt(text: string, offset: number): ReadingContext | undefined {
  if (!text.trim() || offset < 0 || offset >= text.length) return;
  const boundary = text.lastIndexOf("\n\n", offset);
  const end = text.indexOf("\n\n", offset);
  const paragraphStart = boundary < 0 ? 0 : boundary + 2;
  const paragraph = text.slice(paragraphStart, end < 0 ? text.length : end);
  const local = offset - paragraphStart;
  const masked = paragraph.replace(/\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc)\.|\b(?:[A-Z]\.)+(?=\s*[A-Z])/g, match => match.replace(/\./g, "x"));
  const segments = Array.from(new Intl.Segmenter("en", { granularity: "sentence" }).segment(masked));
  const segment = segments.find(part => local >= part.index && local < part.index + part.segment.length);
  if (!segment) return;
  const sentence = cleanExcerpt(paragraph.slice(segment.index, segment.index + segment.segment.length));
  if (!sentence) return;
  return { sentence, paragraph: cleanExcerpt(paragraph), partial: !endsSentence(sentence) || (paragraphStart === 0 && segment.index === 0 && /^[a-z]/.test(sentence)), atPageStart: paragraphStart === 0 && segment.index === 0, atPageEnd: end < 0 && segment.index + segment.segment.length >= paragraph.length };
}

export const endsSentence = (text: string) => /[.!?][\s"'”’)]*$/.test(text.trim());

export function extendPageContext(context: ReadingContext, word: string, previous = "", next = ""): ReadingContext {
  const prefix = context.atPageStart && previous && !endsSentence(previous) ? cleanExcerpt(previous).slice(-CONTEXT_LIMIT) + " " : "";
  const suffix = context.atPageEnd && !endsSentence(context.sentence) && next ? " " + cleanExcerpt(next).slice(0, CONTEXT_LIMIT) : "";
  if (!prefix && !suffix) return context;
  const offset = prefix.length + context.paragraph.indexOf(context.sentence) + Math.max(0, context.sentence.indexOf(word));
  return contextAt(prefix + context.paragraph + suffix, offset) ?? context;
}

interface PdfTextRun { str: string; transform: number[]; width: number; height: number; hasEOL: boolean }
export function pdfContextText(items: PdfTextRun[]) {
  let text = "", previous: PdfTextRun | undefined;
  const offsets: number[] = [];
  for (const item of items) {
    if (previous && item.str) {
      const line = Math.abs(item.transform[5] - previous.transform[5]) > Math.max(item.height, previous.height, 1) * .45;
      const paragraph = line && Math.abs(item.transform[5] - previous.transform[5]) > Math.max(item.height, previous.height, 1) * 1.75;
      const gap = item.transform[4] - previous.transform[4] - previous.width;
      if (paragraph) text += "\n\n";
      else if ((line || previous.hasEOL || gap > 1) && !/\s$/.test(text) && !/^[\s,.;:!?)]/.test(item.str)) text += " ";
    }
    offsets.push(text.length); text += item.str;
    if (item.str) previous = item;
  }
  return { text, offsets };
}

export async function contextCacheKey(text: string, type: ExplanationType, word = "") {
  // Include the selected word: two words in the same sentence need different senses.
  const input = JSON.stringify([type === "sentence" ? "v1" : "v2-concepts", type === "sentence" ? cleanExcerpt(text) : cleanPassage(text), "en+ur-Latn", type, cleanExcerpt(word).toLowerCase()]);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return `context:${Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("")}`;
}

export function isContextExplanation(value: unknown): value is ContextExplanation {
  const result = value as ContextExplanation | undefined;
  return !!result && typeof result.simpleEnglish === "string" && !!result.simpleEnglish.trim() && result.simpleEnglish.length <= 2400 && typeof result.romanUrdu === "string" && !!result.romanUrdu.trim() && result.romanUrdu.length <= 2400 && typeof result.wordMeaning === "string" && result.wordMeaning.length <= 1000;
}
