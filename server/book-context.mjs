export function buildBookContext(pages, question, limit = 1_500_000) {
  const readable = pages.filter(page => page.paragraphs.join(" ").trim());
  if (!readable.length) return { text: "", coverage: "none", readablePages: 0 };
  const format = page => `[PDF page ${page.number}]\n${page.paragraphs.join("\n\n")}\n`;
  const full = readable.map(format).join("\n");
  if (full.length <= limit) return { text: full, coverage: "whole book", readablePages: readable.length };
  // Large books use distributed passages plus lexical retrieval, not a
  // misleading first-N-pages truncation. The UI and model disclose this mode.
  const words = [...new Set(question.toLowerCase().match(/[\p{L}]{3,}/gu) ?? [])].filter(word => !["the", "and", "this", "that", "book", "what", "with", "about", "give", "please", "summary", "characters"].includes(word)).slice(0, 64);
  const scored = readable.map(page => {
    const text = page.paragraphs.join(" ").toLowerCase();
    return { page, score: words.reduce((score, word) => score + Math.min(20, text.split(word).length - 1), 0) };
  }).sort((a, b) => b.score - a.score);
  const selected = new Map(); let used = 0;
  const add = (page, budget) => {
    if (selected.has(page.number)) return;
    const snippet = format(page).slice(0, Math.max(0, Math.min(budget, limit - used - 1)));
    if (snippet) { selected.set(page.number, snippet); used += snippet.length + 1; }
  };
  // Reserve room for the ending and relevant pages before distributed excerpts.
  add(readable.at(-1), Math.floor(limit * .08)); add(readable[0], Math.floor(limit * .08));
  for (const { page, score } of scored) if (score && used < limit * .6) add(page, Math.min(Math.floor(limit * .12), Math.floor(limit * .6) - used));
  const step = Math.max(1, Math.floor(readable.length / 80)), sampleBudget = Math.max(100, Math.floor((limit - used) / Math.ceil(readable.length / step)));
  for (let i = 0; i < readable.length; i += step) add(readable[i], sampleBudget);
  return { text: [...selected].sort((a, b) => a[0] - b[0]).map(([, text]) => text).join("\n"), coverage: "selected passages", readablePages: readable.length };
}
