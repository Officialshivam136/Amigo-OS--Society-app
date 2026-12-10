import { describe, expect, it } from 'vitest';
import {
  bucketFor,
  dayKey,
  median,
  resolveRange,
  slotsFor,
  startOfDay,
} from '../src/reports/range';

describe('report ranges', () => {
  it('starts a day at local midnight in the society time zone', () => {
    expect(startOfDay('2026-12-08', 'Asia/Kolkata').toISOString()).toBe('2026-12-07T18:30:00.000Z');
    // A day with a clock change still starts at local midnight.
    expect(startOfDay('2026-03-08', 'America/New_York').toISOString()).toBe(
      '2026-03-08T05:00:00.000Z',
    );
    expect(startOfDay('2026-03-09', 'America/New_York').toISOString()).toBe(
      '2026-03-09T04:00:00.000Z',
    );
  });

  it('puts late-evening events on the local day', () => {
    expect(dayKey(new Date('2026-12-07T19:00:00Z'), 'Asia/Kolkata')).toBe('2026-12-08');
    expect(dayKey(new Date('2026-12-07T18:00:00Z'), 'Asia/Kolkata')).toBe('2026-12-07');
  });

  it('defaults to the last 30 days and validates', () => {
    const r = resolveRange('Asia/Kolkata', undefined, undefined, new Date('2026-12-08T10:00:00Z'));
    expect(r).toMatchObject({ from: '2026-11-09', to: '2026-12-08', days: 30 });
    expect(r.end.toISOString()).toBe('2026-12-08T18:30:00.000Z');
    expect(() => resolveRange('Asia/Kolkata', '2026-12-09', '2026-12-01')).toThrow();
    expect(() => resolveRange('Asia/Kolkata', '2025-01-01', '2026-12-01')).toThrow();
    expect(() => resolveRange('Asia/Kolkata', '2026-02-30x')).toThrow();
    expect(() => resolveRange('Asia/Kolkata', '2026-02-30', '2026-03-05')).toThrow();
  });

  it('chooses day, week or month slots that cover the range exactly', () => {
    expect([bucketFor(31), bucketFor(32), bucketFor(183), bucketFor(184)]).toEqual([
      'day',
      'week',
      'week',
      'month',
    ]);
    const w = slotsFor(resolveRange('Asia/Kolkata', '2026-11-01', '2026-12-10'));
    expect(w.slots).toHaveLength(6);
    expect(w.slots.at(-1)).toEqual({ start: '2026-12-06', end: '2026-12-10' });
    expect(w.slotOf('2026-11-07')).toBe(0);
    expect(w.slotOf('2026-11-08')).toBe(1);
    expect(w.slotOf('2026-12-11')).toBe(-1);
    const m = slotsFor(resolveRange('Asia/Kolkata', '2026-02-20', '2026-12-05'));
    expect(m.slots[0]).toEqual({ start: '2026-02-20', end: '2026-02-28' });
    expect(m.slots.at(-1)).toEqual({ start: '2026-12-01', end: '2026-12-05' });
  });

  it('takes the median of odd and even lists', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 10])).toBe(3.5);
    expect(median([])).toBeNull();
  });
});
