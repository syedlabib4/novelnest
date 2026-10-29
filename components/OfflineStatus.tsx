"use client";
import type { BookSummary } from "@/lib/types";
import { useApp } from "./AppProvider";
export function OfflineStatus({ book }: { book: BookSummary }) {
  const { online } = useApp();
  const ready = book.offlineReady === true || ("pdf" in book && Boolean((book.pdf as Blob)?.size) && !book.remotePdf);
  return <span className="book-offline-status small muted" title={ready ? "This PDF can be read without a connection." : "Keep the app open to finish its offline download."}>{ready ? "Offline ready" : book.remotePdf ? (!online || book.cacheState === "paused" ? "Download paused" : "Downloading") : "Online only"}{ready && book.pendingCloudUpload ? " · Sync pending" : ""}</span>;
}
