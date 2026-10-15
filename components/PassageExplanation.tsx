"use client";
import { Dialog } from "./Dialog";
import { ExplanationPanel } from "./ContextualMeaning";

export function PassageExplanation({ text, onClose }: { text: string; onClose: () => void }) {
  return <Dialog title="Explain this sentence" onClose={onClose}>
    <p className="passage-explanation-intro">A little clarity, in English and Roman Urdu.</p>
    <blockquote className="context-quote">{text}</blockquote>
    <ExplanationPanel text={text} type="selection" autoExplain />
  </Dialog>;
}
