'use client';

import { useEffect, useState, type ReactNode } from 'react';

const SEEN = 'amigo_splash_at';
/** Reopening within this time skips the opening, so a quick app switch is not slowed down. */
const QUIET_MS = 30 * 60 * 1000;

/**
 * A short branded opening, shown when the app is opened after a break of half an hour or more (not on every screen change).
 * Android already shows its own splash from the manifest; this one carries on from it.
 * The fade-out is pure CSS, so it also ends if scripts are slow. Reduced motion gets a quick fade.
 */
export function SplashScreen({
  name,
  tagline,
  mark,
  tone = 'brand',
}: {
  name: string;
  tagline: string;
  mark: ReactNode;
  tone?: 'brand' | 'dark';
}) {
  const [show, setShow] = useState(true);
  useEffect(() => {
    try {
      const last = Number(localStorage.getItem(SEEN));
      const now = Date.now();
      localStorage.setItem(SEEN, String(now));
      if (last && now - last < QUIET_MS) {
        setShow(false);
        return;
      }
    } catch {
      // Storage blocked: just show it.
    }
    const t = setTimeout(() => setShow(false), 2000);
    return () => clearTimeout(t);
  }, []);
  if (!show) return null;
  return (
    <div className={`splash splash-${tone}`} aria-hidden="true">
      <div className="splash-mark">{mark}</div>
      <div className="splash-name">{name}</div>
      <div className="splash-tagline">{tagline}</div>
    </div>
  );
}

/** The Amigo house, drawn line by line. */
export function HouseMark() {
  return (
    <svg viewBox="0 0 120 120" width="112" height="112" focusable="false">
      <path
        className="splash-draw"
        d="M60 22 L98 56 Q101 59 101 63 V92 Q101 98 95 98 H25 Q19 98 19 92 V63 Q19 59 22 56 Z"
        fill="none"
        stroke="#fff"
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <rect className="splash-door" x="49" y="70" width="22" height="28" rx="5" fill="#fff" />
      <circle className="splash-spark" cx="60" cy="50" r="8" fill="#e3a21a" />
    </svg>
  );
}
