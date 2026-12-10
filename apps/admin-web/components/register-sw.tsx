'use client';

import { useEffect } from 'react';

/** Registers the service worker that shows phone alerts. It never caches pages or API data. */
export function RegisterServiceWorker() {
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }, []);
  return null;
}
