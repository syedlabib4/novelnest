"use client";
import { useEffect, useState, type CSSProperties } from "react";
import type { Preferences } from "@/lib/types";

export function ReadingAtmosphere({ mode, theme }: { mode: Preferences["readingAmbience"]; theme: Preferences["theme"] }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (mode === "off") return;
    const update = () => setPaused(document.hidden);
    update(); document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, [mode]);
  if (mode === "off") return null;
  const style = mode !== "theme" ? mode : theme === "pink" ? "petals" : (theme === "dark" || theme === "black") ? "stars" : "leaves";
  return <div className={`reader-atmosphere ${style}`} aria-hidden="true" data-paused={paused}>
    {Array.from({ length: 18 }, (_, index) => <i key={index} style={{ "--particle-x": `${index % 2 ? 94 + index % 5 : 1 + index % 6}%`, "--particle-y": `${index * 37 % 100}%`, "--particle-delay": `${-index * 2.7}s`, "--particle-duration": `${style === "rain" ? 3 + index % 3 : 18 + index % 8}s`, "--particle-drift": `${(index % 3 - 1) * 22}px` } as CSSProperties} />)}
  </div>;
}
