export function normalizeWord(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\u00ad/g, "").replace(/[’‘]/g, "'").replace(/[‐‑–]/g, "-").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}
export function wordAt(text: string, offset: number): { word: string; start: number; end: number } | null {
  const pattern = /[\p{L}\p{M}]+(?:['’‘\-‐‑][\p{L}\p{M}]+)*/gu;
  for (const match of text.matchAll(pattern)) {
    const start = match.index!, end = start + match[0].length;
    if (offset >= start && offset <= end) return { word: match[0], start, end };
  }
  return null;
}
export function candidates(word: string, exceptions: readonly string[] = []): string[] {
  const normalized = normalizeWord(word);
  const key = normalized.endsWith("'s") ? normalized.slice(0, -2) : normalized;
  const result = [normalized, key, ...exceptions];
  if (key.endsWith("ies")) result.push(key.slice(0, -3) + "y");
  if (key.endsWith("ied")) result.push(key.slice(0, -3) + "y");
  if (key.endsWith("s")) result.push(key.slice(0, -1));
  if (key.endsWith("es")) result.push(key.slice(0, -2));
  for (const suffix of ["ing", "ed"]) if (key.endsWith(suffix)) {
    const stem = key.slice(0, -suffix.length);
    if (suffix === "ed" && !/(.)\1$/.test(stem)) result.push(stem + "e", stem);
    else result.push(stem, stem + "e");
    if (/(.)\1$/.test(stem)) result.push(stem.slice(0, -1));
  }
  for (const suffix of ["er", "est"]) if (key.endsWith(suffix)) {
    const stem = key.slice(0, -suffix.length);
    result.push(stem, stem + "e");
    if (stem.endsWith("i")) result.push(stem.slice(0, -1) + "y");
    if (/(.)\1$/.test(stem)) result.push(stem.slice(0, -1));
  }
  if (key.includes("-")) result.push(key.replaceAll("-", " "), key.replaceAll("-", ""));
  return [...new Set(result)].filter(value => value.length > 1 || value === normalized);
}
