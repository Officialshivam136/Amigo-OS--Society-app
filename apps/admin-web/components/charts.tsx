'use client';

import { useEffect, useId, useRef, useState } from 'react';

/** Two series, colour-checked for colour-blind readers (validated as a pair on white). */
export const SERIES = { raised: '#d97706', resolved: '#0d9488' } as const;

export interface TrendPoint {
  start: string;
  end: string;
  raised: number;
  resolved: number;
}

const fmtDay = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const fmtMonth = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

export function slotLabel(p: { start: string; end: string }, bucket: string) {
  if (bucket === 'month') return fmtMonth(p.start);
  if (p.start === p.end) return fmtDay(p.start);
  return `${fmtDay(p.start)} to ${fmtDay(p.end)}`;
}

/** A round axis top so gridlines land on whole numbers. */
function niceMax(n: number) {
  if (n <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(n));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= n) return m * pow;
  return 10 * pow;
}

/** Bar with a 4px rounded top, square on the baseline. */
function colPath(x: number, y: number, w: number, h: number) {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Raised vs resolved per day, week or month, as paired columns on one axis.
 * Hovering (or focusing) a slot shows its exact numbers.
 */
export function TrendChart({
  points,
  bucket,
  labels = { raised: 'Raised', resolved: 'Resolved' },
}: {
  points: TrendPoint[];
  bucket: string;
  labels?: { raised: string; resolved: string };
}) {
  const [hover, setHover] = useState<number | null>(null);
  const titleId = useId();
  const W = 720;
  const H = 220;
  const pad = { l: 34, r: 8, t: 12, b: 28 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const max = niceMax(Math.max(1, ...points.map((p) => Math.max(p.raised, p.resolved))));
  const slot = plotW / Math.max(1, points.length);
  const col = Math.min(24, Math.max(2, (slot - 6) / 2));
  const y = (v: number) => pad.t + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  // Show at most ~8 axis labels so they never collide.
  const every = Math.ceil(points.length / 8);
  const hp = hover === null ? null : points[hover];
  // On a narrow screen the plot scrolls sideways: start at the newest days, where people look first.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [points]);

  return (
    <figure className="chart">
      <div className="chart-legend" aria-hidden="true">
        <span>
          <i style={{ background: SERIES.raised }} /> {labels.raised}
        </span>
        <span>
          <i style={{ background: SERIES.resolved }} /> {labels.resolved}
        </span>
      </div>
      <div className="chart-scroll" ref={scroller}>
        <div className="chart-plot">
          {/* The axis numbers stay put while the plot scrolls sideways on a phone. */}
          <div
            className="chart-yaxis"
            style={{ width: `${(pad.l / W) * 100}%` }}
            aria-hidden="true"
          >
            <svg viewBox={`0 0 ${pad.l} ${H}`}>
              {ticks.map((t) => (
                <text key={t} x={pad.l - 6} y={y(t) + 4} className="chart-tick" textAnchor="end">
                  {Number.isInteger(t) ? t : t.toFixed(1)}
                </text>
              ))}
            </svg>
          </div>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-labelledby={titleId}
            onMouseLeave={() => setHover(null)}
          >
            <title id={titleId}>
              {`${labels.raised} and ${labels.resolved.toLowerCase()} over time. The table below has the same numbers.`}
            </title>
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={pad.l}
                  x2={W - pad.r}
                  y1={y(t)}
                  y2={y(t)}
                  className={t === 0 ? 'chart-base' : 'chart-grid'}
                />
              </g>
            ))}
            {points.map((p, i) => {
              const cx = pad.l + slot * i + slot / 2;
              return (
                <g key={p.start}>
                  {hover === i && (
                    <rect
                      x={pad.l + slot * i}
                      y={pad.t}
                      width={slot}
                      height={plotH}
                      className="chart-hover"
                    />
                  )}
                  <path
                    d={colPath(cx - col - 1, y(p.raised), col, y(0) - y(p.raised))}
                    fill={SERIES.raised}
                  />
                  <path
                    d={colPath(cx + 1, y(p.resolved), col, y(0) - y(p.resolved))}
                    fill={SERIES.resolved}
                  />
                  {i % every === 0 && (
                    <text x={cx} y={H - 8} className="chart-tick" textAnchor="middle">
                      {bucket === 'month' ? fmtMonth(p.start) : fmtDay(p.start)}
                    </text>
                  )}
                  {/* Hit target: the whole slot, taller than the marks. */}
                  <rect
                    x={pad.l + slot * i}
                    y={pad.t}
                    width={slot}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHover(i)}
                  />
                </g>
              );
            })}
          </svg>
          {hp && (
            <div
              className="chart-tip"
              style={{
                left: `${((pad.l + slot * hover! + slot / 2) / W) * 100}%`,
              }}
            >
              <strong>{slotLabel(hp, bucket)}</strong>
              <span>
                <i style={{ background: SERIES.raised }} /> {labels.raised} <b>{hp.raised}</b>
              </span>
              <span>
                <i style={{ background: SERIES.resolved }} /> {labels.resolved} <b>{hp.resolved}</b>
              </span>
            </div>
          )}
        </div>
      </div>
    </figure>
  );
}

/** Ranked horizontal bars for one measure, with the number beside each bar. */
export function BarList({
  rows,
  unit,
}: {
  rows: { key: string; label: string; value: number; note?: string }[];
  unit?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <p className="muted">Nothing in this period.</p>;
  return (
    <ul className="bar-list">
      {rows.map((r) => (
        <li key={r.key} title={`${r.label}: ${r.value}${unit ? ` ${unit}` : ''}`}>
          <span className="bar-label">{r.label}</span>
          <span className="bar-track">
            <span
              className="bar-fill"
              style={{ width: `${(r.value / max) * 100}%`, minWidth: r.value ? 3 : 0 }}
            />
          </span>
          <span className="bar-value">
            {r.value}
            {r.note && <span className="muted"> {r.note}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Saves rows as a spreadsheet file (CSV) the office can open in Excel or Google Sheets. */
export function downloadCsv(
  filename: string,
  header: string[],
  rows: (string | number | null)[][],
) {
  const cell = (v: string | number | null) => {
    const s = v === null ? '' : String(v);
    // Quote everything that needs it, and stop spreadsheet formulas from running.
    const safe = typeof v === 'string' && /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const text = [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${text}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Hours as something a person reads: "5 hours", "2.5 days". */
export function duration(hours: number | null) {
  if (hours === null) return 'No data';
  if (hours < 1) return 'Under an hour';
  if (hours < 48) return `${Math.round(hours)} ${Math.round(hours) === 1 ? 'hour' : 'hours'}`;
  const d = Math.round((hours / 24) * 10) / 10;
  return `${d} days`;
}
