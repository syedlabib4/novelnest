import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

// Extract only these known regular files from the official archive. Never write
// archive paths to disk or execute anything from the downloaded dataset.
const wanted = new Set(["noun", "verb", "adj", "adv"].flatMap(pos => [`data.${pos}`, `index.${pos}`, `${pos}.exc`]));
const source = "https://wordnetcode.princeton.edu/wn3.1.dict.tar.gz";
await mkdir(".dictionary-source/wordnet", { recursive: true });
const response = process.argv[2] ? null : await fetch(source);
if (response && !response.ok) throw new Error(`WordNet download failed: ${response.status}`);
const compressed = process.argv[2] ? await readFile(process.argv[2]) : Buffer.from(await response.arrayBuffer());
const bytes = gunzipSync(compressed);
const found = new Set();
for (let at = 0; at + 512 <= bytes.length;) {
  const header = bytes.subarray(at, at + 512);
  const name = header.subarray(0, 100).toString("utf8").replace(/\0.*$/s, "");
  if (!name) break;
  const size = parseInt(header.subarray(124, 136).toString("ascii").replace(/\0.*$/s, "").trim(), 8);
  if (!Number.isSafeInteger(size) || size < 0 || at + 512 + size > bytes.length) throw new Error("Invalid WordNet archive.");
  const basename = name.split("/").at(-1);
  if (wanted.has(basename) && [0, 48].includes(header[156])) {
    await writeFile(`.dictionary-source/wordnet/${basename}`, bytes.subarray(at + 512, at + 512 + size)); found.add(basename);
  }
  at += 512 + Math.ceil(size / 512) * 512;
}
for (const name of wanted) if (!found.has(name)) throw new Error(`Missing WordNet file: ${name}`);
// The official database-only archive embeds its full license in each data file.
const noun = await readFile(".dictionary-source/wordnet/data.noun", "utf8");
const license = noun.split(/\r?\n/).filter(line => /^\s+\d+ /.test(line)).map(line => line.replace(/^\s+\d+ /, "")).join("\n") + "\n";
if (!license.includes("WordNet 3.1 Copyright 2011") || !license.includes("Permission to use, copy, modify and distribute")) throw new Error("WordNet license header is missing.");
await writeFile(".dictionary-source/wordnet/LICENSE", license);
await writeFile(".dictionary-source/wordnet/provenance.json", JSON.stringify({ source, sha256: createHash("sha256").update(compressed).digest("hex") }, null, 2));
console.log(`Downloaded WordNet 3.1: ${found.size} data/license files.`);
