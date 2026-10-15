"use client";
import { useState } from "react";
import { Dialog } from "./Dialog";
import { useApp } from "./AppProvider";
import { put, storageError } from "@/lib/storage";
import type { Meaning, Vocabulary } from "@/lib/types";

export function WordEditor({ meaning, existing, onClose, onSaved }: { meaning: Meaning; existing?: Vocabulary; onClose: () => void; onSaved: (value: Vocabulary) => void }) {
  const { refreshVocabulary, toast } = useApp();
  const [definition, setDefinition] = useState(meaning.definition), [romanUrdu, setRomanUrdu] = useState(meaning.romanUrdu), [note, setNote] = useState(existing?.note ?? ""), [saving, setSaving] = useState(false);
  const save = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault(); if (!definition.trim() && !romanUrdu.trim()) return;
    setSaving(true);
    try {
      const value: Vocabulary = { word: meaning.word, definition: definition.trim(), romanUrdu: romanUrdu.trim(), source: "custom", note: note.trim(), savedAt: existing?.savedAt ?? new Date().toISOString(), ...(meaning.attribution ? { attribution: meaning.attribution } : {}) };
      await put("custom", value.word, { word: value.word, definition: value.definition, romanUrdu: value.romanUrdu, source: "custom", ...(value.attribution ? { attribution: value.attribution } : {}) });
      await put("vocabulary", value.word, value); await refreshVocabulary(); onSaved(value); toast("Your meaning is saved for the next time you meet this word.");
    } catch (error) { toast(storageError(error)); } finally { setSaving(false); }
  };
  return <Dialog title={`Make “${meaning.word}” your own`} onClose={onClose} dismissible={!saving}><p className="muted small">Add an English definition, Roman Urdu meaning, or both. Your custom meaning will appear whenever you tap this word.</p><form onSubmit={save}>
    <label className="field-label" htmlFor="english-definition">English definition</label><textarea id="english-definition" value={definition} maxLength={12000} rows={4} onChange={e => setDefinition(e.target.value)} placeholder="What does this word mean?" />
    <label className="field-label" htmlFor="roman-urdu">Roman Urdu meaning <span>optional</span></label><textarea id="roman-urdu" value={romanUrdu} maxLength={2000} rows={2} onChange={e => setRomanUrdu(e.target.value)} placeholder="Misal: udaasi ya gham ki kaifiyat" />
    <label className="field-label" htmlFor="personal-note">Personal note <span>optional</span></label><textarea id="personal-note" value={note} maxLength={3000} rows={2} onChange={e => setNote(e.target.value)} placeholder="A sentence, a memory, a little reminder…" />
    <div className="dialog-actions"><button type="button" className="button secondary" disabled={saving} onClick={onClose}>Cancel</button><button type="submit" className="button primary" disabled={saving || (!definition.trim() && !romanUrdu.trim())}>{saving ? "Saving…" : "Save meaning & word"}</button></div>
  </form></Dialog>;
}
