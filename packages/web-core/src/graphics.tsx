import type { ReactNode } from 'react';

/** Soft illustrations for empty screens. Colours come from the app's own theme variables. */
export type IllustrationName = 'requests' | 'notices' | 'jobs';

const BODY = { fill: 'var(--brand-tint)', stroke: 'var(--brand)', strokeWidth: 2.5 } as const;
const ACCENT = { fill: '#e3a21a' } as const;

export function Illustration({ name }: { name: IllustrationName }) {
  let art: ReactNode;
  if (name === 'requests') {
    art = (
      <>
        <rect x="34" y="22" width="52" height="68" rx="9" {...BODY} />
        <rect x="46" y="14" width="28" height="14" rx="5" fill="var(--brand)" />
        <path d="M46 52h28M46 64h20" stroke="var(--brand)" strokeWidth="3" strokeLinecap="round" />
        <circle className="illus-pop" cx="82" cy="82" r="14" {...ACCENT} />
        <path
          className="illus-draw"
          d="M75.5 82l5 5 8-9.5"
          fill="none"
          stroke="#fff"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    );
  } else if (name === 'notices') {
    art = (
      <>
        <path
          d="M30 60c0-17 12-30 30-30s30 13 30 30v14l8 10H22l8-10z"
          {...BODY}
          strokeLinejoin="round"
        />
        <circle cx="60" cy="94" r="8" fill="var(--brand)" />
        <circle className="illus-ring" cx="88" cy="32" r="8" {...ACCENT} />
        <path
          className="illus-wave"
          d="M99 20q8 12 0 24"
          fill="none"
          stroke="#e3a21a"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </>
    );
  } else {
    art = (
      <>
        <rect x="26" y="52" width="68" height="44" rx="10" {...BODY} />
        <path
          d="M46 52v-8a6 6 0 0 1 6-6h16a6 6 0 0 1 6 6v8"
          fill="none"
          stroke="var(--brand)"
          strokeWidth="3"
        />
        <rect x="26" y="68" width="68" height="6" fill="var(--brand)" opacity="0.25" />
        <rect x="54" y="64" width="12" height="14" rx="3" {...ACCENT} />
        <g className="illus-wrench">
          <path
            d="M84 22a10 10 0 0 0-12 13L52 55l7 7 20-20a10 10 0 0 0 13-12l-7 7-6-2-2-6z"
            fill="var(--brand)"
          />
        </g>
      </>
    );
  }
  return (
    <svg
      className="illus"
      viewBox="0 0 120 110"
      width="120"
      height="110"
      aria-hidden="true"
      focusable="false"
    >
      <ellipse
        className="illus-shadow"
        cx="60"
        cy="104"
        rx="30"
        ry="4"
        fill="#0f172a"
        opacity="0.08"
      />
      <g className="illus-float">{art}</g>
    </svg>
  );
}

const CONFETTI = [
  { x: -46, y: -38, c: '#e3a21a' },
  { x: 42, y: -44, c: '#0f766e' },
  { x: -56, y: 6, c: '#0f766e' },
  { x: 54, y: 10, c: '#e3a21a' },
  { x: -30, y: 46, c: '#5eead4' },
  { x: 34, y: 48, c: '#e3a21a' },
];

/** The circle and tick that draw themselves, with a little burst. Shown when something was sent. */
export function SuccessMark() {
  return (
    <div className="success-mark" aria-hidden="true">
      {CONFETTI.map((d, i) => (
        <span
          key={i}
          className="success-dot"
          style={{ '--dx': `${d.x}px`, '--dy': `${d.y}px`, background: d.c } as React.CSSProperties}
        />
      ))}
      <svg viewBox="0 0 80 80" width="80" height="80" focusable="false">
        <circle
          className="success-ring"
          cx="40"
          cy="40"
          r="34"
          fill="var(--brand-tint)"
          stroke="var(--brand)"
          strokeWidth="4"
        />
        <path
          className="success-tick"
          d="M25 41l11 11 20-23"
          fill="none"
          stroke="var(--brand-dark)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
