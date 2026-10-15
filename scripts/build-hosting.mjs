import { cp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { resolve, sep } from "node:path";

// Vercel serves out/ and builds api/meaning.ts and api/context.ts itself. Sites needs the separate
// Worker artifact; its metadata is intentionally excluded from Vercel uploads.
if (process.env.VERCEL === "1") {
  console.log("Vercel build: static reader and native word/context API functions.");
  process.exit(0);
}

const hosting = JSON.parse(await readFile(".openai/hosting.json", "utf8"));
if (hosting.static) throw new Error("Remove static from the hosting manifest when building the secret-backed Worker.");
await mkdir("dist/server", { recursive: true }); await mkdir("dist/.openai", { recursive: true });
const assetRoot = resolve("dist/client");
if (!assetRoot.startsWith(resolve("dist") + sep)) throw new Error("Invalid build output path.");
await rm(assetRoot, { recursive: true, force: true });
await cp("out", "dist/client", { recursive: true });
await cp("hosting-worker/index.js", "dist/server/index.js");
await writeFile("dist/.openai/hosting.json", JSON.stringify(hosting, null, 2));
await writeFile("dist/server/wrangler.json", JSON.stringify({ name: "novelnest", main: "index.js", compatibility_date: "2026-10-15", assets: { directory: "../client", binding: "ASSETS", run_worker_first: ["/api/*", "/sw.js"] } }, null, 2));
const source = await readFile("dist/server/index.js", "utf8");
const worker = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
if (typeof worker.default?.fetch !== "function") throw new Error("Invalid Worker export.");
console.log("Sites Worker and Next.js static assets packaged; secret values are runtime-only.");
