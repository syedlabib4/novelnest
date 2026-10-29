const stop = new Set("the and this that with from what who why how does about please explain book page give tell would could should their there have has into are was for you your".split(" "));
export function searchTerms(text, limit = 2048) {
  return [...new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(word => word.length <= 60 && !stop.has(word)))].slice(0, limit);
}
export async function retrievePages(db, book, maxPage, question, currentPage) {
  const collection = db.collection("book_pages");
  // Old shelves remain readable. The first query upgrades their index once;
  // all later questions use bounded indexed queries.
  if (book.searchIndexVersion !== 1) {
    const pages = await collection.find({ bookId: book.bookId, number: { $lte: maxPage } }).sort({ number: 1 }).toArray();
    if (collection.bulkWrite && book.bookId) {
      await collection.bulkWrite(pages.map(page => ({ updateOne: { filter: { bookId: book.bookId, number: page.number }, update: { $set: { terms: searchTerms(page.paragraphs.join(" ")) } } } })));
      // A spoiler-limited migration must not declare later pages indexed.
      if (maxPage === book.pageCount) await db.collection("book_slots").updateOne({ bookId: book.bookId, status: "ready" }, { $set: { searchIndexVersion: 1 } });
    }
    return { pages, partial: false };
  }
  const broad = /\b(summary|summari[sz]e|overview|main characters|main themes|whole book|entire book|story so far|how.*end)\b/i.test(question);
  const terms = searchTerms(question, 24), numbers = new Set([1, maxPage, currentPage]);
  for (const match of question.matchAll(/\bpage\s+(\d+)\b/gi)) numbers.add(Number(match[1]));
  if (broad) for (let i = 0; i < 64; i++) numbers.add(1 + Math.floor((maxPage - 1) * i / 63));
  else { numbers.add(currentPage - 1); numbers.add(currentPage + 1); }
  const base = { bookId: book.bookId, number: { $lte: maxPage } };
  const [near, matches, readablePages] = await Promise.all([
    collection.find({ ...base, number: { $in: [...numbers].filter(n => n >= 1 && n <= maxPage) } }).sort({ number: 1 }).toArray(),
    terms.length ? collection.find({ ...base, terms: { $in: terms } }).sort({ number: 1 }).limit(broad ? 48 : 32).toArray() : [],
    collection.countDocuments({ ...base, characters: { $gt: 0 } }),
  ]);
  const pages = [...new Map([...near, ...matches].map(page => [page.number, page])).values()].sort((a, b) => a.number - b.number);
  return { pages, readablePages, partial: pages.length < maxPage };
}
