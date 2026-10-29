import { buildSearchIndex, querySearchIndex } from "./local-search-core.mjs";
let index: ReturnType<typeof buildSearchIndex>;
self.onmessage = event => {
  try {
    if (event.data.kind === "init") { index = event.data.index ?? buildSearchIndex(event.data.pages, event.data.revision); self.postMessage({ kind: "ready", index: event.data.index ? undefined : index }); }
    else self.postMessage({ id: event.data.id, results: querySearchIndex(index, event.data.query) });
  } catch { self.postMessage({ id: event.data.id, error: true }); }
};
