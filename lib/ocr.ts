import type { OcrPage } from "./types";

export async function recognizePage(canvas: HTMLCanvasElement, signal: AbortSignal, onProgress: (progress: number) => void): Promise<{ text: string; ocr: OcrPage }> {
  const { createWorker } = await import("tesseract.js");
  signal.throwIfAborted();
  const worker = await createWorker("eng", 1, { workerPath: "/ocr/worker.min.js", corePath: "/ocr/core", langPath: "/ocr", workerBlobURL: false, logger: message => { if (!signal.aborted) onProgress(Math.round(message.progress * 100)); } });
  let abort: () => void = () => {};
  try {
    signal.throwIfAborted();
    const cancelled = new Promise<never>((_, reject) => { abort = () => reject(new DOMException("Cancelled", "AbortError")); signal.addEventListener("abort", abort, { once: true }); });
    const { data } = await Promise.race([worker.recognize(canvas, {}, { blocks: true }), cancelled]);
    signal.throwIfAborted();
    const words = (data.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words))).filter(word => word.text.trim() && word.confidence >= 20).map(word => ({ text: word.text, x: word.bbox.x0, y: word.bbox.y0, width: word.bbox.x1 - word.bbox.x0, height: word.bbox.y1 - word.bbox.y0 }));
    return { text: data.text.trim(), ocr: { width: canvas.width, height: canvas.height, words } };
  } finally { signal.removeEventListener("abort", abort); await worker.terminate(); }
}
