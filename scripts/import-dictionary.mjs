import { mkdir, writeFile, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

// The source JSON is MIT licensed by Adam Bommarito. Preserve the exact license.
// Only this development-time command contacts GitHub; the installed reader never does.
const source = "https://raw.githubusercontent.com/adambom/dictionary/master/dictionary.json";
const licenseUrl = "https://raw.githubusercontent.com/adambom/dictionary/master/LICENSE.md";
await mkdir("public/dictionary", { recursive: true });
const local = process.argv[2];
const response = local ? null : await fetch(source);
if (response && !response.ok) throw new Error(`Dictionary download failed: ${response.status}`);
const raw = local ? await readFile(path.resolve(local), "utf8") : await response.text();
const data = JSON.parse(raw);
const shards = {};
let count = 0;
for (const [word, definition] of Object.entries(data)) {
  const key = word.toLowerCase().trim();
  if (!/^[a-z]/.test(key) || typeof definition !== "string" || !definition.trim()) continue;
  (shards[key[0]] ??= {})[key] = definition.trim(); count++;
}
const files = [];
for (const letter of Object.keys(shards).sort()) {
  const contents = JSON.stringify(shards[letter]);
  await writeFile(`public/dictionary/${letter}.json`, contents);
  files.push({ letter, file: `${letter}.json`, count: Object.keys(shards[letter]).length, bytes: Buffer.byteLength(contents), sha256: createHash("sha256").update(contents).digest("hex") });
}
const licenseResponse = await fetch(licenseUrl);
if (!licenseResponse.ok) throw new Error("Could not obtain dictionary license; do not distribute without it.");
await writeFile("public/dictionary/LICENSE.md", await licenseResponse.text());
await writeFile("public/dictionary/manifest.json", JSON.stringify({ version: `webster-${createHash("sha256").update(raw).digest("hex").slice(0, 12)}`, count, source, license: "MIT (JSON dataset); original Webster text via Project Gutenberg", files }, null, 2));
console.log(`Prepared ${count.toLocaleString()} dictionary entries in ${files.length} local shards.`);
