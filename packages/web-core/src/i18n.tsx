'use client';

import { createContext, useCallback, useContext, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { LANGS, LANG_COOKIE, translate, translateRich, type Lang } from './i18n-core';

export type { Lang } from './i18n-core';

const LangContext = createContext<Lang>('en');

/** The server reads the language cookie and passes it here, so the first paint is already in the right language. */
export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);

export interface T {
  (text: string, vars?: Record<string, string | number>): string;
  rich: (text: string, parts: Record<string, ReactNode>) => ReactNode[];
}

/** `const t = useT(); t('Report a problem')`. */
export function useT(): T {
  const lang = useContext(LangContext);
  const t = useCallback(
    (text: string, vars?: Record<string, string | number>) => translate(lang, text, vars),
    [lang],
  ) as T;
  t.rich = (text, parts) => translateRich(lang, text, parts);
  return t;
}

/** Choose the language. It is remembered in a small cookie so the server can render it, then the page refreshes. */
export function LanguageSwitch() {
  const lang = useLang();
  const router = useRouter();
  const t = useT();
  function choose(code: Lang) {
    if (code === lang) return;
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${LANG_COOKIE}=${code}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    router.refresh();
  }
  return (
    <div className="lang-switch" role="group" aria-label={t('Language')}>
      {LANGS.map((l) => (
        <button
          key={l.code}
          type="button"
          className={`chip${lang === l.code ? ' active' : ''}`}
          aria-pressed={lang === l.code}
          lang={l.code}
          onClick={() => choose(l.code)}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}
