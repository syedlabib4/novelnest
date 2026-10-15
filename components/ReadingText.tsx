import type { HighlightColor, PassageHighlight, TextPoint } from "@/lib/types";

export interface HighlightDraft { start: TextPoint; end: TextPoint; color: HighlightColor }
export function ReadingText({ paragraphs, highlights, draft }: { paragraphs: string[]; highlights: PassageHighlight[]; draft: HighlightDraft | null }) {
  return paragraphs.map((text, paragraph) => {
    const ranges = [...highlights, ...(draft ? [{ ...draft, id: "draft" }] : [])]
      .filter(mark => mark.start.paragraph <= paragraph && mark.end.paragraph >= paragraph)
      .map(mark => ({ ...mark, from: mark.start.paragraph === paragraph ? mark.start.offset : 0, to: mark.end.paragraph === paragraph ? mark.end.offset : text.length }));
    const cuts = [...new Set([0, text.length, ...ranges.flatMap(mark => [mark.from, mark.to])])].filter(offset => offset >= 0 && offset <= text.length).sort((a, b) => a - b);
    const children = cuts.slice(0, -1).map((from, index) => {
      const to = cuts[index + 1], active = ranges.filter(mark => mark.from <= from && mark.to >= to), top = active.at(-1);
      return top ? <mark key={from} className={`passage-mark ${top.color} ${top.id === "draft" ? "draft" : ""}`} data-highlight-ids={active.map(mark => mark.id).join(" ")}>{text.slice(from, to)}</mark> : text.slice(from, to);
    });
    return /^(chapter|part|book)\s+([ivxlcdm]+|\d+)\b/i.test(text) && text.length < 100
      ? <h2 key={paragraph} data-paragraph={paragraph}>{children}</h2>
      : <p key={paragraph} data-paragraph={paragraph}>{children}</p>;
  });
}
