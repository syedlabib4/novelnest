"use client";
import { useEffect, useState } from "react";
import { Clock3 } from "lucide-react";
import { get } from "@/lib/storage";
import { formatReadingTime, readingTotals, READING_TIME_KEY, type ReadingTime } from "@/lib/reading-time";
import { CLOUD_TIME_KEY, combinedReadingDays, syncReadingProgress, type CloudTime } from "@/lib/cloud-progress";

export function ReadingProgress() {
  const [totals, setTotals] = useState<ReturnType<typeof readingTotals> | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [syncError, setSyncError] = useState("");
  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      void Promise.all([get<ReadingTime>("state", READING_TIME_KEY), get<CloudTime>("state", CLOUD_TIME_KEY)]).then(([value, cloud]) => {
        if (active) { setTotals(readingTotals(combinedReadingDays(value?.days ?? {}, cloud))); setUnavailable(false); }
      }).catch(() => { if (active) setUnavailable(true); });
    };
    const sync = () => { void syncReadingProgress().then(() => { if (active) { setSyncError(""); refresh(); } }).catch(error => { if (active) setSyncError(error.message); }); };
    refresh(); sync(); const timer = window.setInterval(refresh, 5000), cloudTimer = window.setInterval(sync, 5000);
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", sync); window.addEventListener("novelnest-progress-synced", refresh);
    return () => { active = false; clearInterval(timer); clearInterval(cloudTimer); window.removeEventListener("online", sync); window.removeEventListener("novelnest-progress-synced", refresh); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  return <section className="reading-time-card card" aria-labelledby="reading-time-title">
    <div className="reading-time-heading"><span className="feature-icon"><Clock3 size={21} strokeWidth={1.5} /></span><div><h2 id="reading-time-title">Your Reading Progress</h2><p>One shared reading history across your devices · Pakistan time.</p></div></div>
    <dl className="reading-time-stats">{([["Today", "today"], ["This Week", "week"], ["This Month", "month"]] as const).map(([label, key]) => <div key={key}><dt>{label}</dt><dd>{totals ? formatReadingTime(totals[key]) : "—"}</dd></div>)}</dl>
    <p className="reading-time-note">{unavailable ? "Reading time couldn’t be loaded. Check your browser’s storage settings." : "Counts while the reader is open and active. Pauses when you switch away."}</p>
    {syncError && <p className="small" role="status">{syncError} <button className="text-button" onClick={() => { void syncReadingProgress().then(() => setSyncError("")).catch(error => setSyncError(error.message)); }}>Retry progress sync</button></p>}
  </section>;
}
