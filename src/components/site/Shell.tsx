"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { Display, Mark } from "../landing/Display";
import { useSession } from "./useSession";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/app", label: "Check a send" },
  { href: "/lab", label: "Memory Lab" },
  { href: "/docs", label: "Docs" },
];

export function GlyphFilter() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
      <filter id="glyph-soft" x="-5%" y="-5%" width="110%" height="110%">
        <feGaussianBlur stdDeviation="1.6" />
        <feComponentTransfer>
          <feFuncA type="linear" slope="14" intercept="-6.5" />
        </feComponentTransfer>
      </filter>
    </svg>
  );
}

/** Nav, grid lines and footer for every inner page, plus the shared scroll and reveal motion. */
export default function Shell({ children, headerTools }: { children: ReactNode; headerTools?: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const path = usePathname();
  const session = useSession();

  useEffect(() => {
    let stop: (() => void) | undefined;
    let dead = false;
    import("../landing/motion").then(({ initPage }) => {
      if (!dead && root.current) stop = initPage(root.current);
    });
    return () => {
      dead = true;
      stop?.();
    };
  }, []);

  return (
    <div className="page inner" ref={root}>
      <GlyphFilter />
      <div className="vlines" aria-hidden><i /><i /><i /><i /><i /></div>
      <header>
        <nav className="nav" aria-label="Main">
          <Link className="logo" href="/" aria-label="Said-No, home">
            <Mark />
            <span className="logo-t"><span>Said-</span><Display text="NO" reveal={false} /></span>
          </Link>
          <div className="links">
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} className={path === l.href ? "on" : undefined} aria-current={path === l.href ? "page" : undefined}>{l.label}</Link>
            ))}
          </div>
          <label className="network-picker">
            <span>Arc network</span>
            <select
              aria-label="Arc network"
              value={session.network}
              disabled={session.busy}
              onChange={(event) => {
                const next = event.target.value;
                if (next === "testnet" || next === "mainnet") void session.switchNetwork(next);
              }}
            >
              <option value="testnet">Testnet</option>
              <option value="mainnet">Mainnet · real USDC</option>
            </select>
          </label>
          <Link className="cta" href="/app">Try it</Link>
        </nav>
        <div className="nav-line" /><div className="nav-corner l" /><div className="nav-corner r" />
        {headerTools}
      </header>
      <main>{children}</main>
      <footer className="site-foot">
        <div className="copy"><span>© 2026</span><span>SAID-NO. BUILT ON ARC. MEMORY POWERED BY MORSE AND WALRUS.</span></div>
      </footer>
    </div>
  );
}
