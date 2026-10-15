import { get, put, remove, getCustom } from "./storage";
import { candidates, normalizeWord } from "./words";
import type { DictionaryStatus, Meaning } from "./types";

type Manifest = { version: string; count: number; files: { letter: string; file: string; sha256: string }[] };
let installing: Promise<void> | null = null;
const memory = new Map<string, Record<string, string>>();
// Small, original additions make common function words easier to read and provide
// a few Roman Urdu examples. The full English dictionary is a separate asset.
const additions: Record<string, [string, string]> = {
  melancholy: ["A feeling of deep sadness or quiet sorrow.", "Udaasi ya gham ki kaifiyat."],
  delight: ["A strong feeling of pleasure or happiness.", "Bohat khushi ya musarrat."],
  curious: ["Eager to know, learn, or understand something.", "Jaanne ya seekhne ka shauq rakhne wala."],
  peculiar: ["Unusual, distinctive, or different from what is expected.", "Anokha ya ghair mamooli."],
  affection: ["A warm feeling of fondness and care for someone.", "Muhabbat aur apnayat ka ehsaas."],
  prejudice: ["An opinion formed beforehand without sufficient knowledge or fair consideration.", "Pehle se banayi hui na-insafi par mabni raaye."],
  pride: ["A feeling of satisfaction in an achievement; also an excessive sense of one's own importance.", "Fakhr; kabhi apne aap par ghuroor."],
  universally: ["By everyone or in all cases.", "Har jagah ya sab logon ki taraf se."],
  acknowledged: ["Recognized or accepted as true.", "Tasleem kiya gaya."],
  fortune: ["Chance or luck; also a large amount of money or wealth.", "Qismat; ya bohat saari daulat."],
  truth: ["Something that is true or agrees with the facts.", "Sach ya haqeeqat."],
  the: ["Used before a noun to refer to a particular person or thing.", "Kisi khaas shakhs ya cheez ke liye istemaal hota hai."],
  a: ["Used before a singular noun when it is not a particular one.", "Ek."],
  is: ["The present form of ‘be’, used with a singular subject.", "Hai."],
  and: ["Used to connect words, ideas, or items.", "Aur."],
  of: ["Expresses belonging, a connection, or part of something.", "Ka, ki, ya ke."],
  in: ["Inside a place, time, or situation.", "Mein ya andar."],
  you: ["The person or people being spoken to.", "Tum ya aap."],
  was: ["The past form of ‘be’, used with I, he, she, or it.", "Tha ya thi."],
  it: ["Refers to a thing, situation, or animal already mentioned.", "Yeh ya woh."],
};
export async function ensureDictionary(update: (s: DictionaryStatus) => void, manual = false): Promise<void> {
  if (manual) await remove("state", "dictionary-auto-disabled");
  else if (await get<boolean>("state", "dictionary-auto-disabled")) {
    update({ state: "error", progress: 0, count: 0, error: "Dictionary removed. Download it again when you’re ready." }); return;
  }
  const saved = await get<{ count: number }>("state", "dictionary-ready");
  if (saved) { update({ state: "ready", progress: 100, count: saved.count }); return; }
  if (installing) { await installing; const ready = await get<{ count: number }>("state", "dictionary-ready"); if (ready) update({ state: "ready", progress: 100, count: ready.count }); return; }
  installing = (async () => {
    update({ state: "loading", progress: 0, count: 0 });
    try {
      const response = await fetch("/dictionary/manifest.json", { cache: "no-store" });
      if (!response.ok) throw new Error("Dictionary download is unavailable. Connect to the internet and try again.");
      const manifest: Manifest = await response.json();
      let done = 0;
      for (const shard of manifest.files) {
        // A completed shard can be reused after an interrupted first download.
        const installed = await get<string>("state", `shard-${shard.letter}`);
        if (installed !== shard.sha256) {
          const result = await fetch(`/dictionary/${shard.file}`, { cache: "no-store" });
          if (!result.ok) throw new Error("The dictionary download stopped. Connect and retry to finish it.");
          const raw = await result.arrayBuffer();
          const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", raw))).map(n => n.toString(16).padStart(2, "0")).join("");
          if (hash !== shard.sha256) throw new Error("A dictionary file was incomplete. Please retry the download.");
          await put("dictionary", shard.letter, JSON.parse(new TextDecoder().decode(raw)));
          await put("state", `shard-${shard.letter}`, shard.sha256);
        }
        update({ state: "loading", progress: Math.round(++done / manifest.files.length * 100), count: manifest.count });
      }
      await put("state", "dictionary-ready", { count: manifest.count, version: manifest.version });
      update({ state: "ready", progress: 100, count: manifest.count });
    } catch (error) {
      update({ state: "error", progress: 0, count: 0, error: error instanceof Error ? error.message : "Couldn’t save the dictionary. Check your device storage and try again." });
    }
  })();
  try { await installing; } finally { installing = null; }
}
export async function lookup(value: string): Promise<Meaning> {
  const word = normalizeWord(value);
  const custom = await getCustom(word);
  if (custom) return { ...custom, word };
  for (const key of candidates(word)) {
    if (additions[key]) return { word, definition: additions[key][0], romanUrdu: additions[key][1], source: "NovelNest", ...(word !== key ? { matchedWord: key } : {}) };
    const letter = key[0];
    if (!memory.has(letter)) {
      const shard = await get<Record<string, string>>("dictionary", letter);
      if (shard) { if (memory.size >= 3) memory.delete(memory.keys().next().value!); memory.set(letter, shard); }
    }
    const definition = memory.get(letter)?.[key];
    if (definition) return { word, definition, romanUrdu: "", source: "Webster’s dictionary", ...(key !== word ? { matchedWord: key } : {}) };
  }
  return { word, definition: "", romanUrdu: "", source: "unavailable" };
}
export function clearDictionaryMemory() { memory.clear(); }
