import { get, patchBook } from "./storage";
import type { Novel } from "./types";
const pending = new Map<string, Promise<void>>();
export async function ensureBookIndexed(novel: Novel, signal?: AbortSignal, status?: (label: string) => void) {
  if (novel.remotePdf) { status?.("Preparing book text for search…"); await (await import("./cloud-books")).cacheRemoteBook(novel.id); return; }
  if (novel.textIndexed !== false) return;
  if (!pending.has(novel.id)) pending.set(novel.id, (async () => {
    const latest = await get<Novel>("books", novel.id);
    if (!latest || latest.textIndexed !== false) return;
    const { parsePdf } = await import("./pdf");
    const result = await parsePdf(new File([latest.pdf], latest.filename, { type: "application/pdf" }), new AbortController().signal, () => {});
    await patchBook(novel.id, { textIndexed: true, outline: result.novel.outline }, result.pages);
    window.dispatchEvent(new CustomEvent("novelnest-indexed", { detail: novel.id }));
  })().finally(() => pending.delete(novel.id)));
  status?.("Preparing book text for search and chat…");
  await pending.get(novel.id); signal?.throwIfAborted();
}
