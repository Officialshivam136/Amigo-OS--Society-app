import { describe, expect, it } from 'vitest';
import { safeNextPath } from './safe-redirect';

describe('safeNextPath', () => {
  it('keeps a normal in-app path, with its query and hash', () => {
    expect(safeNextPath('/requests/abc?tab=open#top')).toBe('/requests/abc?tab=open#top');
    expect(safeNextPath('/')).toBe('/');
  });

  it('falls back to home when there is nothing usable', () => {
    expect(safeNextPath(null)).toBe('/');
    expect(safeNextPath(undefined)).toBe('/');
    expect(safeNextPath('')).toBe('/');
    expect(safeNextPath('requests')).toBe('/');
  });

  it('refuses other sites, in every spelling browsers accept', () => {
    for (const bad of [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '\\\\evil.example',
      '/\\/evil.example',
      '/%5Cevil.example',
      '/%2f%2fevil.example',
      'javascript:alert(1)',
      '/\t/evil.example',
      '/\n/evil.example',
      ' //evil.example',
    ]) {
      expect(safeNextPath(bad), bad).toBe('/');
    }
  });
});
