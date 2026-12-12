import { cookies } from 'next/headers';
import { LANG_COOKIE, asLang, translate, type Lang } from './i18n-core';

/** The language the person chose, read on the server from their cookie (English when they have not chosen). */
export async function getLang(): Promise<Lang> {
  return asLang((await cookies()).get(LANG_COOKIE)?.value);
}

/** `const t = await getT()` for server components such as a page header. */
export async function getT() {
  const lang = await getLang();
  return (text: string, vars?: Record<string, string | number>) => translate(lang, text, vars);
}
