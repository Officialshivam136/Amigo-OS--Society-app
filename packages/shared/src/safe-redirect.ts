/**
 * Where to go after signing in, from the `next` address in the link.
 * Only a path inside the same app is accepted. Anything else (another site, `//host`, a backslash that browsers
 * read as a slash, an encoded slash or backslash, control characters, `javascript:`) falls back to the home screen,
 * so a crafted sign-in link cannot send a person to another site.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/')) return '/';
  // Control characters and spaces, backslashes, and encoded slashes/backslashes in the first segment.
  for (const ch of next) {
    const code = ch.charCodeAt(0);
    if (code <= 0x1f || code === 0x7f || ch === '\\') return '/';
  }
  if (/^\/(?:%2f|%5c)/i.test(next)) return '/';
  if (next.startsWith('//')) return '/';
  try {
    const u = new URL(next, 'http://amigo.invalid');
    if (u.origin !== 'http://amigo.invalid') return '/';
  } catch {
    return '/';
  }
  return next;
}
