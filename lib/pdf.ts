import type { Novel, ReadingPage } from "./types";

export const MAX_PDF_BYTES = 50 * 1024 * 1024;
export const MAX_PDF_PAGES = 10_000;
export async function parsePdf(file: File, signal: AbortSignal, onProgress: (n: number, label: string) => void, previewOnly = false): Promise<{ novel: Novel; pages: ReadingPage[] }> {
  if (file.size > MAX_PDF_BYTES) throw new Error("This PDF is too large. Please choose a file smaller than 50 MB.");
  if (!/\.pdf$/i.test(file.name)) throw new Error("Please choose a PDF file.");
  onProgress(2, "Opening your PDF…");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder().decode(bytes.slice(0, 1024)).includes("%PDF-")) throw new Error("This file doesn’t appear to be a valid PDF.");
  signal.throwIfAborted();
  const pdfjs = await import("pdfjs-dist");
  signal.throwIfAborted();
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data: bytes, cMapUrl: "/cmaps/", cMapPacked: true, standardFontDataUrl: "/standard_fonts/", wasmUrl: "/wasm/" });
  const abort = () => { void task.destroy(); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    const doc = await task.promise;
    if (doc.numPages > MAX_PDF_PAGES) throw new Error("This PDF has more than 10,000 pages. Please choose a shorter edition or split this document into parts.");
    const pages: ReadingPage[] = [];
    let characters = 0;
    for (let number = 1; number <= (previewOnly ? 1 : doc.numPages); number++) {
      signal.throwIfAborted();
      const page = await doc.getPage(number);
      const content = await page.getTextContent();
      const paragraphs: string[] = [];
      let paragraph = "", line = "", lastY: number | undefined, lastX = 0, lastHeight = 12;
      const flushLine = () => {
        const text = line.trim();
        if (text) paragraph += (paragraph ? " " : "") + text;
        line = "";
      };
      const flushParagraph = () => { flushLine(); if (paragraph.trim()) paragraphs.push(paragraph.trim()); paragraph = ""; };
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const x = item.transform[4], y = item.transform[5];
        const height = Math.abs(item.height) || lastHeight;
        if (lastY !== undefined && Math.abs(y - lastY) > height * 0.45) {
          flushLine();
          if (Math.abs(y - lastY) > Math.max(lastHeight, height) * 1.75 || (x > lastX + 16 && paragraph.length > 80)) flushParagraph();
        }
        line += (line && !/\s$/.test(line) && !/^\s|^[,.;:!?)]/.test(item.str) ? " " : "") + item.str;
        lastY = y; lastX = x; lastHeight = height;
        if (item.hasEOL) flushLine();
      }
      flushParagraph();
      characters += paragraphs.join(" ").length;
      if (characters > 8_000_000) throw new Error("This PDF contains too much text for this reader. Please split it into smaller files.");
      pages.push({ number, paragraphs }); page.cleanup();
      onProgress(5 + Math.round(number / doc.numPages * 90), `Preparing page ${number} of ${doc.numPages}`);
      if (number % 5 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    // Image-only documents remain valid PDFs. Rendering and optional per-page
    // OCR are separate from text extraction; an empty cover is not a scan verdict.
    const metadata = await doc.getMetadata().catch(() => null);
    const info = metadata?.info as { Title?: string } | undefined;
    const outline: Novel["outline"] = [];
    const pdfOutline = previewOnly ? null : await doc.getOutline().catch(() => null);
    const walk = async (items: NonNullable<typeof pdfOutline>) => {
      for (const item of items) {
        try {
          const dest = typeof item.dest === "string" ? await doc.getDestination(item.dest) : item.dest;
          if (dest?.[0] !== undefined) {
            const page = typeof dest[0] === "number" ? dest[0] + 1 : await doc.getPageIndex(dest[0]) + 1;
            if (page >= 1 && page <= doc.numPages) outline.push({ title: item.title, page });
          }
          if (item.items?.length && outline.length < 250) await walk(item.items);
        } catch { /* A malformed outline should not prevent reading. */ }
        if (outline.length >= 250) break;
      }
    };
    if (pdfOutline) await walk(pdfOutline);
    signal.throwIfAborted();
    return { novel: { textIndexed: !previewOnly, id: crypto.randomUUID(), title: info?.Title?.trim() || file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " "), filename: file.name, size: file.size, pageCount: doc.numPages, currentPage: 1, scroll: 0, addedAt: new Date().toISOString(), pdf: file, outline }, pages };
  } catch (error) {
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    if (error instanceof Error && error.name === "PasswordException") throw new Error("This PDF is password protected. Please save an unlocked copy and try again.");
    if (error instanceof Error && ["InvalidPDFException", "UnknownErrorException"].includes(error.name)) throw new Error("We couldn’t read this PDF. It may be damaged or unsupported. Please try another copy.");
    throw error;
  } finally { signal.removeEventListener("abort", abort); await task.destroy(); }
}
