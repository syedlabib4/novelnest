import test from "node:test";
import assert from "node:assert/strict";
import { buildSearchIndex, querySearchIndex } from "../lib/local-search-core.mjs";
test("persistent search index preserves substring, phrase, case and short-query matches", () => {
  const pages = [{ number: 1, paragraphs: ["A bright morning.", "Mira grows green beans."] }, { number: 2, paragraphs: ["The government guards a garden."] }, { number: 3, paragraphs: ["MIRA grows green beans again."] }];
  const index = structuredClone(buildSearchIndex(pages, 123));
  for (const query of ["Mira", "grows green", "govern", "a", "xy", "GREEN BEANS", "a bright"]) {
    const expected = pages.filter(page => page.paragraphs.join(" ").toLowerCase().includes(query.toLowerCase())).map(page => page.number);
    assert.deepEqual(querySearchIndex(index, query).map(hit => hit.page), expected);
  }
  assert.equal(index.revision, 123); assert.equal(index.complete, true);
});
