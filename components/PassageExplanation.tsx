"use client";
import { Dialog } from "./Dialog";
import { ExplanationPanel } from "./ContextualMeaning";

export function PassageExplanation({ text, onClose }: { text: string; onClose: () => void }) {
  return <Dialog title="Your selected lines" onClose={onClose}>
    <blockquote className="context-quote">{text}</blockquote>
    <ExplanationPanel text={text} type="selection" />
  </Dialog>;
}
