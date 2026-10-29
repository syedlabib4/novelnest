"use client";
import { useEffect } from "react";
import { updateState } from "@/lib/storage";
import { READING_TIME_KEY, recordReadingTime, type ReadingTime } from "@/lib/reading-time";
import { syncReadingProgress } from "@/lib/cloud-progress";

export function useReadingClock(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const owner = crypto.randomUUID();
    let running = false, wall = Date.now(), monotonic = performance.now();
    let lastCloudSync = 0;
    const flush = (next: boolean) => {
      const end = Date.now(), tick = performance.now(), start = wall;
      const elapsed = running ? Math.max(0, tick - monotonic) : 0;
      wall = end; monotonic = tick; running = next;
      void updateState<ReadingTime>(READING_TIME_KEY, previous => recordReadingTime(previous, owner, start, end, elapsed, next))
        .then(() => { if (!document.hidden && (!next || end - lastCloudSync >= 4000)) { lastCloudSync = end; void syncReadingProgress().catch(() => {}); } })
        .catch(() => { /* Storage failure must never interrupt reading. */ });
    };
    const sync = () => flush(document.visibilityState === "visible" && document.hasFocus());
    const pause = () => flush(false);
    sync();
    const timer = window.setInterval(sync, 5000);
    window.addEventListener("focus", sync); window.addEventListener("blur", pause);
    window.addEventListener("pagehide", pause); document.addEventListener("visibilitychange", sync);
    return () => {
      clearInterval(timer); window.removeEventListener("focus", sync); window.removeEventListener("blur", pause);
      window.removeEventListener("pagehide", pause); document.removeEventListener("visibilitychange", sync); pause();
    };
  }, [enabled]);
}
