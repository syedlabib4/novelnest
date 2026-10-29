import { get, put, remove, getCustom } from "./storage";
import { candidates, normalizeWord } from "./words";
import type { DictionaryStatus, Meaning } from "./types";
import bundledManifest from "@/public/dictionary/manifest.json";

type Manifest = { version: string; count: number; files: { letter: string; file: string; sha256: string }[] };
let installing: Promise<void> | null = null;
type Entry = string | { definition: string; source: "WordNet" };
const memory = new Map<string, Record<string, Entry>>();
const shardLoads = new Map<string, Promise<void>>();
async function installShard(shard: Manifest["files"][number]) {
  if (shardLoads.has(shard.letter)) return shardLoads.get(shard.letter);
  const task = (async () => {
    if (await get<string>("state", `shard-${shard.letter}`) === shard.sha256 && await get("dictionary", shard.letter)) return;
    const response = await fetch(`/dictionary/${shard.file}`, { cache: "no-store" });
    if (!response.ok) throw new Error("The dictionary download stopped. Connect and retry to finish it.");
    const raw = await response.arrayBuffer();
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", raw))).map(n => n.toString(16).padStart(2, "0")).join("");
    if (hash !== shard.sha256) throw new Error("A dictionary file was incomplete. Please retry the download.");
    await put("dictionary", shard.letter, JSON.parse(new TextDecoder().decode(raw))); await put("state", `shard-${shard.letter}`, shard.sha256);
    memory.delete(shard.letter); if (shard.letter === "_forms") irregularForms = undefined;
  })().finally(() => shardLoads.delete(shard.letter));
  shardLoads.set(shard.letter, task); return task;
}
export async function dictionaryInstalled() { return (await get<{ version: string }>("state", "dictionary-ready"))?.version === bundledManifest.version; }
let irregularForms: Record<string, string[]> | undefined;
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
  const saved = await get<{ count: number; version: string }>("state", "dictionary-ready");
  if (saved?.version === bundledManifest.version && !manual) { update({ state: "ready", progress: 100, count: saved.count }); return; }
  if (installing) { await installing; const ready = await get<{ count: number }>("state", "dictionary-ready"); if (ready) update({ state: "ready", progress: 100, count: ready.count }); return; }
  installing = (async () => {
    update({ state: "loading", progress: 0, count: 0 });
    try {
      // Metadata ships with the current app so upgrades do not require clearing
      // personal data, and an old service worker cannot mix manifest versions.
      const manifest: Manifest = bundledManifest;
      let done = 0;
      for (const shard of manifest.files) {
        // A completed shard can be reused after an interrupted first download.
        await installShard(shard);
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
  if (!word) return { word, definition: "", romanUrdu: "", source: "unavailable" };
  const custom = await getCustom(word);
  if (custom) return { ...custom, word };
  if (navigator.onLine && !await get<boolean>("state", "dictionary-auto-disabled")) {
    await Promise.all(bundledManifest.files.filter(shard => shard.letter === word[0] || shard.letter === "_forms").map(async shard => { if (await get<string>("state", `shard-${shard.letter}`) !== shard.sha256) await installShard(shard); })).catch(() => {});
  }
  const forms = irregularForms ?? await get<Record<string, string[]>>("dictionary", "_forms");
  if (forms) irregularForms = forms;
  const unpossessed = word.endsWith("'s") ? word.slice(0, -2) : word;
  let supplemental: Meaning | undefined;
  for (const key of candidates(word, forms && Object.hasOwn(forms, unpossessed) ? forms[unpossessed] : [])) {
    if (Object.hasOwn(additions, key)) return { word, definition: additions[key][0], romanUrdu: additions[key][1], source: "NovelNest", ...(word !== key ? { matchedWord: key } : {}) };
    const letter = key[0];
    if (!memory.has(letter)) {
      const shard = await get<Record<string, Entry>>("dictionary", letter);
      if (shard) { if (memory.size >= 3) memory.delete(memory.keys().next().value!); memory.set(letter, shard); }
    }
    const shard = memory.get(letter);
    const entry = shard && Object.hasOwn(shard, key) ? shard[key] : undefined;
    if (entry) {
      const meaning: Meaning = { word, definition: typeof entry === "string" ? entry : entry.definition, romanUrdu: "", source: typeof entry === "string" ? "Webster’s dictionary" : entry.source, ...(key !== word ? { matchedWord: key } : {}) };
      if (typeof entry !== "string") return meaning;
      supplemental ??= meaning;
    }
  }
  if (supplemental) return supplemental;
  const cached = await get<Meaning>("state", `online-meaning:${word}`);
  return cached ?? { word, definition: "", romanUrdu: "", source: "unavailable" };
}
export function clearDictionaryMemory() { memory.clear(); irregularForms = undefined; }
