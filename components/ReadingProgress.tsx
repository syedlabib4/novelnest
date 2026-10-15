"use client";
import { useEffect, useState } from "react";
import { Clock3 } from "lucide-react";
import { get } from "@/lib/storage";
import { formatReadingTime, readingTotals, READING_TIME_KEY, type ReadingTime } from "@/lib/reading-time";

export function ReadingProgress() {
  const [totals, setTotals] = useState<ReturnType<typeof readingTotals> | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      void get<ReadingTime>("state", READING_TIME_KEY).then(value => {
        if (active) { setTotals(readingTotals(value?.days ?? {})); setUnavailable(false); }
      }).catch(() => { if (active) setUnavailable(true); });
    };
    refresh(); const timer = window.setInterval(refresh, 5000);
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    return () => { active = false; clearInterval(timer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  return <section className="reading-time-card card" aria-labelledby="reading-time-title">
    <div className="reading-time-heading"><span className="feature-icon"><Clock3 size={21} strokeWidth={1.5} /></span><div><h2 id="reading-time-title">Your Reading Progress</h2><p>Time with your stories, saved on this device.</p></div></div>
    <dl className="reading-time-stats">{([["Today", "today"], ["This Week", "week"], ["This Month", "month"]] as const).map(([label, key]) => <div key={key}><dt>{label}</dt><dd>{totals ? formatReadingTime(totals[key]) : "—"}</dd></div>)}</dl>
    <p className="reading-time-note">{unavailable ? "Reading time couldn’t be loaded. Check your browser’s storage settings." : "Counts while the reader is open and active. Pauses when you switch away."}</p>
  </section>;
}
