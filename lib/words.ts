export function normalizeWord(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'").replace(/[‐‑–]/g, "-").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}
export function wordAt(text: string, offset: number): { word: string; start: number; end: number } | null {
  const pattern = /[\p{L}\p{M}]+(?:['’‘\-‐‑][\p{L}\p{M}]+)*/gu;
  for (const match of text.matchAll(pattern)) {
    const start = match.index!, end = start + match[0].length;
    if (offset >= start && offset <= end) return { word: match[0], start, end };
  }
  return null;
}
export function candidates(word: string): string[] {
  const key = normalizeWord(word), result = [key];
  if (key.endsWith("'s")) result.push(key.slice(0, -2));
  if (key.endsWith("ies")) result.push(key.slice(0, -3) + "y");
  if (key.endsWith("es")) result.push(key.slice(0, -2));
  if (key.endsWith("s")) result.push(key.slice(0, -1));
  for (const suffix of ["ing", "ed"]) if (key.endsWith(suffix)) {
    const stem = key.slice(0, -suffix.length);
    result.push(stem, stem + "e");
    if (/(.)\1$/.test(stem)) result.push(stem.slice(0, -1));
  }
  return [...new Set(result)];
}
