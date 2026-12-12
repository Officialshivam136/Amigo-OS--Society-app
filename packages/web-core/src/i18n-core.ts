import { Fragment, createElement, type ReactNode } from 'react';
import { HI } from './hi';

/** Languages the apps can show. English is the source text; every other language is a lookup on that English. */
export type Lang = 'en' | 'hi';
export const LANGS: { code: Lang; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी' },
];
export const LANG_COOKIE = 'amigo_lang';

const DICTIONARIES: Record<Lang, Record<string, string>> = { en: {}, hi: HI };

export const asLang = (v: string | undefined | null): Lang => (v === 'hi' ? 'hi' : 'en');

const fill = (text: string, vars?: Record<string, string | number>) =>
  vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;

/**
 * The English text is the key. A missing translation shows the English, never a blank or a key name,
 * so a screen that has not been translated yet still works. `{name}` marks a value filled in at run time.
 */
export function translate(
  lang: Lang,
  text: string,
  vars?: Record<string, string | number>,
): string {
  return fill(DICTIONARIES[lang][text] ?? text, vars);
}

/** Like translate, for text with a styled or linked part: `{who}` is replaced by the given element. */
export function translateRich(
  lang: Lang,
  text: string,
  parts: Record<string, ReactNode>,
): ReactNode[] {
  const source = DICTIONARIES[lang][text] ?? text;
  return source.split(/(\{\w+\})/).map((piece, i) => {
    const key = /^\{(\w+)\}$/.exec(piece)?.[1];
    return createElement(Fragment, { key: i }, key && key in parts ? parts[key] : piece);
  });
}
