import { mkdir, writeFile, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

const websterSource = "https://raw.githubusercontent.com/adambom/dictionary/master/dictionary.json";
const licenseUrl = "https://raw.githubusercontent.com/adambom/dictionary/master/LICENSE.md";
const wordnetDir = ".dictionary-source/wordnet";
const primaryLicense = await readFile(`${wordnetDir}/LICENSE`, "utf8").catch(() => { throw new Error("Run npm run dictionary:download-wordnet first."); });
const wordnetProvenance = JSON.parse(await readFile(`${wordnetDir}/provenance.json`, "utf8"));
await mkdir("public/dictionary", { recursive: true });
const local = process.argv[2];
const response = local ? null : await fetch(websterSource);
if (response && !response.ok) throw new Error(`Dictionary download failed: ${response.status}`);
const raw = local ? await readFile(path.resolve(local), "utf8") : await response.text();
const supplemental = JSON.parse(raw);
const dictionary = Object.create(null), forms = Object.create(null);
for (const [word, definition] of Object.entries(supplemental)) {
  const key = word.toLowerCase().trim();
  if (/^[a-z]/.test(key) && typeof definition === "string" && definition.trim()) dictionary[key] = definition.trim();
}
const wordnetEntries = new Map();
const labels = { noun: "noun", verb: "verb", adj: "adjective", adv: "adverb" };
const normalize = word => word.toLowerCase().replaceAll("_", " ").replace(/[’‘]/g, "'");
for (const pos of ["noun", "verb", "adj", "adv"]) {
  const definitions = new Map();
  for (const line of (await readFile(`${wordnetDir}/data.${pos}`, "utf8")).split(/\r?\n/)) {
    if (!/^\d{8} /.test(line)) continue;
    const split = line.indexOf("|");
    if (split < 0 || !line.slice(split + 1).trim()) throw new Error(`Invalid WordNet definition in ${pos}.`);
    definitions.set(line.slice(0, 8), line.slice(split + 1).trim());
  }
  // Index order preserves the source's frequency ranking of word senses.
  for (const line of (await readFile(`${wordnetDir}/index.${pos}`, "utf8")).split(/\r?\n/)) {
    if (!line || /^\s/.test(line)) continue;
    const fields = line.trim().split(/\s+/), word = normalize(fields[0]);
    if (!/^[a-z]/.test(word)) continue;
    const offsets = fields.slice(6 + Number(fields[3]));
    if (offsets.length !== Number(fields[2])) throw new Error(`Invalid WordNet sense index for ${word}.`);
    const senses = wordnetEntries.get(word) ?? [];
    for (const offset of offsets) {
      const definition = definitions.get(offset);
      if (!definition) throw new Error(`Missing synset ${offset} for ${word}.`);
      const text = `(${labels[pos]}) ${definition}`;
      if (!senses.includes(text)) senses.push(text);
    }
    wordnetEntries.set(word, senses);
  }
  for (const line of (await readFile(`${wordnetDir}/${pos}.exc`, "utf8")).split(/\r?\n/)) {
    const [inflected, ...bases] = line.trim().split(/\s+/).map(normalize);
    if (!inflected || !bases.length) continue;
    forms[inflected] = [...new Set([...(forms[inflected] ?? []), ...bases])];
  }
}
for (const [word, senses] of wordnetEntries) dictionary[word] = { definition: senses.map((sense, i) => senses.length > 1 ? `${i + 1}. ${sense}` : sense).join("\n\n"), source: "WordNet" };
for (const [word, bases] of Object.entries(forms)) {
  forms[word] = bases.filter(base => Object.hasOwn(dictionary, base));
  if (!forms[word].length) delete forms[word];
}
const shards = Object.create(null);
for (const word of Object.keys(dictionary).sort()) (shards[word[0]] ??= Object.create(null))[word] = dictionary[word];
const files = [], version = createHash("sha256");
for (const [letter, values] of [...Object.entries(shards), ["_forms", forms]]) {
  const contents = JSON.stringify(values), file = letter === "_forms" ? "inflections.json" : `${letter}.json`;
  await writeFile(`public/dictionary/${file}`, contents);
  version.update(contents);
  files.push({ letter, file, count: Object.keys(values).length, bytes: Buffer.byteLength(contents), sha256: createHash("sha256").update(contents).digest("hex") });
}
const licenseResponse = await fetch(licenseUrl);
if (!licenseResponse.ok) throw new Error("Could not obtain supplemental dictionary license.");
await writeFile("public/dictionary/LICENSE.md", await licenseResponse.text());
await writeFile("public/dictionary/WORDNET-LICENSE.txt", primaryLicense);
const manifest = { schema: 2, version: `wordnet-webster-${version.digest("hex").slice(0, 12)}`, count: Object.keys(dictionary).length, wordnetCount: wordnetEntries.size, inflections: Object.keys(forms).length, sources: { wordnet: wordnetProvenance, webster: { source: websterSource, sha256: createHash("sha256").update(raw).digest("hex") } }, licenses: ["WORDNET-LICENSE.txt", "LICENSE.md"], files };
await writeFile("public/dictionary/manifest.json", JSON.stringify(manifest, null, 2));
console.log(`Prepared ${manifest.count.toLocaleString()} entries (${manifest.wordnetCount.toLocaleString()} from WordNet) and ${manifest.inflections.toLocaleString()} irregular forms.`);
