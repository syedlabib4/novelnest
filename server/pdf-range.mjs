const PART_BYTES = 1024 * 1024;
export async function pdfResponse(request, db, book) {
  const range = request.headers.get("range");
  let start = 0, end = book.size - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${book.size}` } });
    if (match[1]) { start = Number(match[1]); end = match[2] ? Math.min(end, Number(match[2])) : end; }
    else start = Math.max(0, book.size - Number(match[2]));
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= book.size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${book.size}` } });
  }
  const headers = { "Content-Type": "application/pdf", "Accept-Ranges": "bytes", "Content-Length": String(end - start + 1), "Cache-Control": "private, no-store", "Content-Encoding": "identity", ...(range ? { "Content-Range": `bytes ${start}-${end}/${book.size}` } : {}) };
  if (request.method === "HEAD") return new Response(null, { headers });
  let offset = start;
  const body = new ReadableStream({ async pull(controller) {
    try {
      request.signal.throwIfAborted();
      const number = Math.floor(offset / PART_BYTES), part = await db.collection("book_parts").findOne({ bookId: book.bookId, number });
      if (!part) throw new Error("PDF part missing");
      const bytes = new Uint8Array(part.data.buffer), from = offset % PART_BYTES, length = Math.min(bytes.length - from, end - offset + 1);
      if (length <= 0) throw new Error("PDF part incomplete");
      controller.enqueue(bytes.slice(from, from + length)); offset += length;
      if (offset > end) controller.close();
    } catch { controller.error(new Error("PDF download interrupted")); }
  } });
  return new Response(body, { status: range ? 206 : 200, headers });
}
