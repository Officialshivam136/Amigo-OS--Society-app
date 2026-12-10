import { BadRequestException } from '@nestjs/common';

/** Dates in reports are calendar days in the society's own time zone, written YYYY-MM-DD. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MS_DAY = 86_400_000;
export const MAX_DAYS = 366;

export type Bucket = 'day' | 'week' | 'month';

export interface ReportRange {
  from: string;
  to: string;
  /** First instant of `from` and first instant after `to`, in UTC. */
  start: Date;
  end: Date;
  days: number;
  timezone: string;
}

/** The society's calendar day that an instant falls on. */
export function dayKey(at: Date, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/** How far ahead of UTC the zone is at that instant, in ms. */
function offsetAt(at: Date, tz: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(
    +parts.year,
    +parts.month - 1,
    +parts.day,
    +parts.hour,
    +parts.minute,
    +parts.second,
  );
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant a calendar day starts in the zone. */
export function startOfDay(day: string, tz: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - offsetAt(new Date(guess), tz);
  t = guess - offsetAt(new Date(t), tz); // second pass settles days with a clock change
  return new Date(t);
}

export const addDays = (day: string, n: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * MS_DAY).toISOString().slice(0, 10);

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_DAY);

/** Rejects days that do not exist, such as 2026-02-30, which Date.parse would quietly roll over. */
const isRealDay = (v: string) => {
  if (!DAY.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === v;
};

const bad = (message: string) => new BadRequestException({ code: 'VALIDATION_FAILED', message });

/** Validates a from/to pair. Defaults to the last 30 days, today included. */
export function resolveRange(
  tz: string,
  from?: string,
  to?: string,
  now = new Date(),
): ReportRange {
  for (const v of [from, to])
    if (v !== undefined && !isRealDay(v)) throw bad('Dates must look like 2026-12-31');
  const today = dayKey(now, tz);
  const t = to ?? today;
  const f = from ?? addDays(t, -29);
  const span = daysBetween(f, t) + 1;
  if (span < 1) throw bad('The start date must be on or before the end date');
  if (span > MAX_DAYS) throw bad(`A report can cover at most ${MAX_DAYS} days`);
  return {
    from: f,
    to: t,
    start: startOfDay(f, tz),
    end: startOfDay(addDays(t, 1), tz),
    days: span,
    timezone: tz,
  };
}

/** Day by day for a month, week by week up to six months, then by month. */
export const bucketFor = (days: number): Bucket =>
  days <= 31 ? 'day' : days <= 183 ? 'week' : 'month';

export interface Slot {
  start: string;
  end: string;
}

/** The trend's time slots, covering the range exactly. Weeks count from the range's first day. */
export function slotsFor(r: ReportRange): {
  bucket: Bucket;
  slots: Slot[];
  slotOf: (day: string) => number;
} {
  const bucket = bucketFor(r.days);
  const slots: Slot[] = [];
  if (bucket === 'month') {
    let s = r.from;
    while (s <= r.to) {
      const [y, m] = s.split('-').map(Number);
      const nextMonth = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
      const e = addDays(nextMonth, -1) < r.to ? addDays(nextMonth, -1) : r.to;
      slots.push({ start: s, end: e });
      s = nextMonth;
    }
  } else {
    const size = bucket === 'day' ? 1 : 7;
    for (let i = 0; i < r.days; i += size) {
      const s = addDays(r.from, i);
      const e = addDays(r.from, Math.min(i + size, r.days) - 1);
      slots.push({ start: s, end: e });
    }
  }
  const slotOf = (day: string) => slots.findIndex((x) => day >= x.start && day <= x.end);
  return { bucket, slots, slotOf };
}

export const hoursBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 3_600_000;

export const round1 = (n: number) => Math.round(n * 10) / 10;

export function average(xs: number[]): number | null {
  return xs.length ? round1(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return round1(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
}
