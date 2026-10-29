"use client";
import { Dialog } from "./Dialog";
import { ExplanationPanel } from "./ContextualMeaning";
import type { PassageSelection } from "@/lib/reader-selection";

export function PassageExplanation({ selection, onClose }: { selection: PassageSelection; onClose: () => void }) {
  const { text, mode } = selection, concepts = mode !== "sentence";
  return <Dialog title={concepts ? mode === "paragraphs" ? "Paragraph summaries" : "Paragraph summary" : "Explain this sentence"} wide={concepts} onClose={onClose}>
    <div className="passage-explanation">
    <p className="passage-explanation-intro">{concepts ? "The main ideas, how they connect, and difficult wording explained in plain English." : "Understand this sentence in simple English."}</p>
    {concepts ? <details className="passage-source"><summary>View selected text · {text.trim().split(/\s+/).length} words</summary><blockquote className="context-quote">{text}</blockquote></details> : <blockquote className="context-quote">{text}</blockquote>}
    <ExplanationPanel text={text} type={mode === "paragraph" ? "paragraph" : "selection"} concepts={concepts} autoExplain />
    </div>
  </Dialog>;
}
