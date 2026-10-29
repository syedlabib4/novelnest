"use client";
import { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";
import { get, put } from "@/lib/storage";
import type { BookSummary, Novel } from "@/lib/types";

const previews = new Map<string, Promise<string | null>>();
function preview(id: string) {
  if (!previews.has(id)) previews.set(id, (async () => {
    const cached = await get<string>("state", `book-cover:${id}`);
    if (cached) return cached;
    const book = await get<Novel>("books", id);
    if (!book?.pdf) return null;
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const task = pdfjs.getDocument({ data: new Uint8Array(await book.pdf.arrayBuffer()), cMapUrl: "/cmaps/", cMapPacked: true, standardFontDataUrl: "/standard_fonts/", wasmUrl: "/wasm/" });
    const pdf = await task.promise;
    try {
      const page = await pdf.getPage(1), base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(240 / base.width, 320 / base.height) });
      const canvas = document.createElement("canvas"); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const url = canvas.toDataURL("image/png");
      await put("state", `book-cover:${id}`, url).catch(() => {});
      return url;
    } finally { await task.destroy(); }
  })().catch(() => null));
  return previews.get(id)!;
}

export function BookCover({ book }: { book: BookSummary }) {
  const [url, setUrl] = useState<string | null>(null);
  const coverTitle = book.title.length > 26 ? book.title.split(/\s+/).slice(0, 2).join(" ") : book.title;
  useEffect(() => { let active = true; void preview(book.id).then(value => { if (active) setUrl(value); }); return () => { active = false; }; }, [book.id]);
  return <div className="home-book-cover" aria-hidden="true">{url ? <img src={url} alt="" /> : <><BookOpen size={22} strokeWidth={1.3} /><span>{coverTitle}</span><small>PDF EDITION</small></>}</div>;
}
