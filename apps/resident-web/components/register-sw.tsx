'use client';

import { useEffect } from 'react';

/** Registers the service worker (offline fallback + phone alerts). It never caches pages or API data, so it is safe in dev too. */
export function RegisterServiceWorker() {
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }, []);
  return null;
}
