import { describe, expect, it } from 'vitest';
import { DEFAULT_SLA, resolveSla, resolutionDueAt, sniffMime, validateSlaOverride } from './index';

describe('SLA', () => {
  it('uses the spec defaults', () => {
    expect(DEFAULT_SLA.URGENT).toEqual({ responseMinutes: 30, resolutionMinutes: 240 });
    expect(resolveSla(undefined)).toEqual(DEFAULT_SLA);
  });
  it('applies a valid per-priority override and ignores malformed ones', () => {
    const p = resolveSla({
      HIGH: { responseMinutes: 60, resolutionMinutes: 600 },
      URGENT: { responseMinutes: -1 },
    });
    expect(p.HIGH).toEqual({ responseMinutes: 60, resolutionMinutes: 600 });
    expect(p.URGENT).toEqual(DEFAULT_SLA.URGENT);
  });
  it('does not let one resolve call mutate the shared defaults', () => {
    resolveSla({ NORMAL: { responseMinutes: 1, resolutionMinutes: 2 } });
    expect(DEFAULT_SLA.NORMAL.resolutionMinutes).toBe(4320);
  });
  it('computes due dates from the resolution target', () => {
    const t0 = new Date('2026-12-06T00:00:00Z');
    expect(resolutionDueAt(t0, 'URGENT', DEFAULT_SLA).toISOString()).toBe(
      '2026-12-06T04:00:00.000Z',
    );
  });
  it('validates overrides', () => {
    const ok = {
      NORMAL: { responseMinutes: 60, resolutionMinutes: 120 },
      HIGH: { responseMinutes: 30, resolutionMinutes: 60 },
      URGENT: { responseMinutes: 10, resolutionMinutes: 30 },
    };
    expect(validateSlaOverride(ok)).toBeNull();
    expect(validateSlaOverride({ ...ok, HIGH: undefined })).toMatch(/HIGH/);
    expect(
      validateSlaOverride({ ...ok, URGENT: { responseMinutes: 90, resolutionMinutes: 30 } }),
    ).toMatch(/cannot exceed/);
    expect(
      validateSlaOverride({ ...ok, NORMAL: { responseMinutes: 1.5, resolutionMinutes: 10 } }),
    ).toMatch(/whole-number/);
  });
});

describe('sniffMime', () => {
  const b = (...n: number[]) => new Uint8Array([...n, ...new Array(16).fill(0)]);
  const text = (s: string, at = 0) => {
    const a = new Uint8Array(32);
    [...s].forEach((c, i) => (a[at + i] = c.charCodeAt(0)));
    return a;
  };
  it('recognises allowed formats by content', () => {
    expect(sniffMime(b(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffMime(b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image/png');
    const webp = text('RIFF');
    [...'WEBP'].forEach((c, i) => (webp[8 + i] = c.charCodeAt(0)));
    expect(sniffMime(webp)).toBe('image/webp');
    expect(sniffMime(b(0x1a, 0x45, 0xdf, 0xa3))).toBe('video/webm');
    const mp4 = text('ftyp', 4);
    [...'isom'].forEach((c, i) => (mp4[8 + i] = c.charCodeAt(0)));
    expect(sniffMime(mp4)).toBe('video/mp4');
    const mov = text('ftyp', 4);
    [...'qt  '].forEach((c, i) => (mov[8 + i] = c.charCodeAt(0)));
    expect(sniffMime(mov)).toBe('video/quicktime');
  });
  it('rejects executables, scripts, HTML, SVG and empty input', () => {
    expect(sniffMime(text('MZ'))).toBeNull();
    expect(sniffMime(text('<html><script>'))).toBeNull();
    expect(sniffMime(text('<svg xmlns='))).toBeNull();
    expect(sniffMime(new Uint8Array(0))).toBeNull();
  });
});
