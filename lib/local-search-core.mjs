export function buildSearchIndex(pages, revision = 0) {
  const grams = Object.create(null), normalized = []; let entries = 0, complete = true;
  for (const page of pages) {
    const text = page.paragraphs.join(" ").replace(/\s+/g, " "), lower = text.toLowerCase();
    normalized.push({ number: page.number, text, lower });
    if (!complete) continue;
    const seen = new Set();
    for (let i = 0; i <= lower.length - 3; i++) seen.add(lower.slice(i, i + 3));
    for (const gram of seen) { (grams[gram] ??= []).push(normalized.length - 1); entries++; }
    if (entries > 2000000) { complete = false; for (const key of Object.keys(grams)) delete grams[key]; }
  }
  return { version: 1, revision, pages: normalized, grams, complete };
}
export function querySearchIndex(index, query) {
  const term = query.trim().replace(/\s+/g, " ").toLowerCase();
  if (!term) return [];
  let candidates;
  if (term.length >= 3 && index.complete) {
    for (let i = 0; i <= term.length - 3; i++) {
      const list = index.grams[term.slice(i, i + 3)] ?? [];
      if (!candidates || list.length < candidates.length) candidates = list;
    }
  } else candidates = index.pages.map((_, number) => number);
  const matches = [];
  for (const number of candidates ?? []) {
    const page = index.pages[number], at = page.lower.indexOf(term);
    if (at >= 0) matches.push({ page: page.number, before: (at > 65 ? "…" : "") + page.text.slice(Math.max(0, at - 65), at), match: page.text.slice(at, at + term.length), after: page.text.slice(at + term.length, at + term.length + 110) + (at + term.length + 110 < page.text.length ? "…" : "") });
  }
  return matches.sort((a, b) => a.page - b.page);
}
