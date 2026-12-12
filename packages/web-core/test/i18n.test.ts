import { describe, expect, it } from 'vitest';
import { asLang, translate, translateRich } from '../src/i18n-core';
import { HI } from '../src/hi';

const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('translate', () => {
  it('returns the English text when the language is English', () => {
    expect(translate('en', 'Log out')).toBe('Log out');
  });
  it('returns Hindi when there is a translation', () => {
    expect(translate('hi', 'Log out')).toBe(HI['Log out']);
    expect(HI['Log out']).not.toBe('Log out');
  });
  it('falls back to English for text with no translation', () => {
    expect(translate('hi', 'Some brand new sentence')).toBe('Some brand new sentence');
  });
  it('fills in {name} markers in both languages', () => {
    expect(translate('en', 'Booked {when}', { when: 'today' })).toBe('Booked today');
    expect(translate('hi', 'Booked {when}', { when: 'आज' })).toContain('आज');
  });
  it('leaves an unknown marker untouched instead of printing "undefined"', () => {
    expect(translate('en', 'Hello {who}', {})).toBe('Hello {who}');
  });
  it('puts elements into rich text', () => {
    const out = translateRich('en', 'See {a} and {b}', { a: 'X', b: 'Y' });
    const text = out.map((el) => (el as { props: { children: string } }).props.children).join('');
    expect(text).toBe('See X and Y');
  });
  it('treats an unknown or missing language as English', () => {
    expect(asLang(undefined)).toBe('en');
    expect(asLang('fr')).toBe('en');
    expect(asLang('hi')).toBe('hi');
  });
});

describe('the Hindi dictionary', () => {
  it('keeps exactly the same {markers} as the English text, so no value goes missing', () => {
    const bad = Object.entries(HI).filter(([en, hi]) => vars(en).join() !== vars(hi).join());
    expect(bad.map(([en]) => en)).toEqual([]);
  });
  it('has no empty or unchanged entries', () => {
    const bad = Object.entries(HI).filter(([en, hi]) => hi.trim() === '' || hi === en);
    expect(bad.map(([en]) => en)).toEqual([]);
  });
});
