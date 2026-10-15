"use client";
import Link from "./Link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, BookOpen, BookOpenText, HelpCircle, Leaf, LibraryBig, NotebookPen, Settings2, ShieldCheck, WifiOff } from "lucide-react";
import { useApp } from "./AppProvider";

export function Brand() { return <Link href="/" className="brand" aria-label="NovelNest home"><span className="brand-icon"><BookOpenText size={24} strokeWidth={1.6} /></span><span>NovelNest<span className="brand-dot">.</span></span><small className="brand-credit">-by labib-</small></Link>; }
export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { vocabularyCount, dictionary, shellReady, online, showSettings, showInfo, canInstall, install } = useApp();
  const ready = dictionary.state === "ready" && shellReady;
  return <div className="app-shell">
    <aside className="sidebar"><Brand /><div className="sidebar-label">YOUR READING SPACE</div>
      <nav aria-label="Main navigation"><Link href="/" className={`nav-item ${path === "/" ? "active" : ""}`}><LibraryBig size={19} />My library<span className="nav-active-dot" /></Link><Link href="/vocabulary/" className={`nav-item ${path.startsWith("/vocabulary") ? "active" : ""}`}><NotebookPen size={19} />Vocabulary{vocabularyCount > 0 && <span className="count-badge">{vocabularyCount}</span>}</Link></nav>
      <div className="sidebar-bottom"><div className="quiet-note"><Leaf size={24} strokeWidth={1.3} /><p>A little less scrolling.<br />A little more story.</p><span>MAKE TIME FOR A CHAPTER</span></div>
        {canInstall && <button className="nav-item" onClick={() => void install()}><ArrowUpRight size={18} />Install the app</button>}
        <button className="nav-item" onClick={showInfo}><HelpCircle size={18} />How it works</button><button className="nav-item" onClick={showSettings}><Settings2 size={18} />Settings</button>
        <div className="sidebar-private"><ShieldCheck size={14} />Private. Just like your bookshelf.</div>
      </div>
    </aside>
    <div className="main-column"><header className="topbar"><div className="mobile-brand"><Brand /></div><span className="topbar-message"><BookOpen size={15} />Read more. Learn every word.</span><button className={`connection-pill ${!online ? "is-offline" : ""}`} onClick={showSettings}>{!online ? <WifiOff size={14} /> : <span className={`status-dot ${ready ? "ready" : ""}`} />}{!online ? ready ? "Reading offline" : "You’re offline" : ready ? "Ready for offline" : "Preparing offline"}</button></header><main className="main-content">{children}</main><footer className="site-footer"><span>Made for the love of a good book.</span><span><ShieldCheck size={13} />Your stories stay with you.</span></footer></div>
    <nav className="mobile-nav" aria-label="Mobile navigation"><Link href="/" className={path === "/" ? "active" : ""}><LibraryBig size={20} />Library</Link><Link href="/vocabulary/" className={path.startsWith("/vocabulary") ? "active" : ""}><NotebookPen size={20} />Vocabulary</Link><button onClick={showSettings}><Settings2 size={20} />Settings</button></nav>
  </div>;
}
