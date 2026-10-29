"use client";
import Link from "./Link";
import { Settings } from "lucide-react";
import { useApp } from "./AppProvider";

export function Brand() { return <Link href="/" className="brand" aria-label="NovelNest home"><span className="brand-icon"><img src="/icon.svg?v=3" width={30} height={30} alt="" /></span><span>NovelNest<span className="brand-dot">.</span></span></Link>; }
export function Shell({ children }: { children: React.ReactNode }) {
  const { showSettings } = useApp();
  return <div className="app-shell library-shell"><div className="main-column">
    <header className="topbar library-header"><Brand /><div className="library-header-actions"><button className="icon-button library-settings" aria-label="Settings" title="Settings" onClick={showSettings}><Settings size={21} /></button></div></header>
    <main className="main-content">{children}</main>
  </div></div>;
}
