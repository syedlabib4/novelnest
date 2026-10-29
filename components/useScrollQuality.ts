"use client";
import { useEffect, useState } from "react";
import { recordMetric } from "@/lib/performance";
export function useScrollQuality() {
  const [fast, setFast] = useState(false);
  useEffect(() => {
    let previous = performance.now(), position = window.scrollY, started = 0, frame = 0, lastFrame = 0, stalls = 0, maximum = 0;
    let idle: ReturnType<typeof setTimeout>;
    const sample = (time: number) => { if (lastFrame) { const gap = time - lastFrame; maximum = Math.max(maximum, gap); if (gap > 50) stalls++; } lastFrame = time; frame = requestAnimationFrame(sample); };
    const stop = () => { clearTimeout(idle); cancelAnimationFrame(frame); frame = 0; setFast(false); if (started) recordMetric("scroll", performance.now() - started, { stalls, maxFrameMs: maximum }); started = 0; lastFrame = 0; stalls = 0; maximum = 0; };
    const moved = () => {
      if (document.hidden) return;
      const now = performance.now(), distance = Math.abs(window.scrollY - position), elapsed = now - previous;
      if (elapsed < 150 && distance > 40 && distance / Math.max(1, elapsed) > 1) setFast(true);
      previous = now; position = window.scrollY;
      if (!started) { started = now; frame = requestAnimationFrame(sample); }
      clearTimeout(idle); idle = setTimeout(stop, 180);
    };
    window.addEventListener("scroll", moved, { passive: true });
    const hidden = () => { if (document.hidden) stop(); };
    document.addEventListener("visibilitychange", hidden);
    return () => { window.removeEventListener("scroll", moved); document.removeEventListener("visibilitychange", hidden); stop(); };
  }, []);
  return fast;
}
