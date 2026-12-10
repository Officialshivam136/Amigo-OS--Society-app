/**
 * Security headers for every Amigo web app (used from each app's next.config.ts).
 *
 * The Content Security Policy is the "without nonces" form from the Next.js guide: scripts only from this origin
 * (inline is needed for Next's own bootstrapping and our small boot scripts). Uploads and photos go straight to file
 * storage, so its origin is allowed for connect/img/media: STORAGE_ORIGIN, or the API's origin in development.
 */
export function securityHeaders(env: Record<string, string | undefined> = process.env) {
  const isDev = env.NODE_ENV !== 'production';
  const apiOrigin = (() => {
    try {
      return new URL(env.API_URL ?? 'http://localhost:4000/api/v1').origin;
    } catch {
      return '';
    }
  })();
  const storage = (env.STORAGE_ORIGIN ?? apiOrigin).trim();

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data: ${storage}`.trim(),
    `media-src 'self' blob: ${storage}`.trim(),
    `connect-src 'self' ${storage}`.trim(),
    "font-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');

  return [
    {
      source: '/(.*)',
      headers: [
        { key: 'Content-Security-Policy', value: csp },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        // Camera for photo capture through the file picker; nothing else.
        {
          key: 'Permissions-Policy',
          value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()',
        },
        ...(isDev
          ? []
          : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]),
      ],
    },
    {
      // The service worker must always be fresh, or a fix to it would take days to reach phones.
      source: '/sw.js',
      headers: [
        { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
      ],
    },
  ];
}
