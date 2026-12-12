'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Icon } from '@amigo/ui';

/** Shown inside the app frame while the next screen loads, so a tap always gets an answer. */
export function PageLoading() {
  return (
    <div className="page app-loading" role="status" aria-live="polite">
      <span className="visually-hidden">Loading</span>
      <div className="skeleton skeleton-title" />
      <div className="skeleton skeleton-card" />
      <div className="skeleton skeleton-card" />
      <div className="skeleton skeleton-card short" />
    </div>
  );
}

function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/** For a screen that failed to load. Offline gets its own words, because that is the usual cause on a phone. */
export function ErrorScreen({ reset }: { reset?: () => void }) {
  const online = useOnline();
  return (
    <div className="page app-state" role="alert">
      <span className="app-state-icon" aria-hidden="true">
        <Icon name={online ? 'bug' : 'bolt'} size={28} />
      </span>
      <h1>{online ? 'Something went wrong' : "You're offline"}</h1>
      <p className="muted">
        {online
          ? 'This screen did not load. Try again, or go back to the home screen.'
          : "You're offline. Check your internet connection, then try again."}
      </p>
      <div className="app-state-actions">
        {reset && (
          <button type="button" className="btn" onClick={reset}>
            Try again
          </button>
        )}
        <Link href="/" className="btn secondary">
          Go to home
        </Link>
      </div>
    </div>
  );
}

/** For a link that leads nowhere: an old notification, a mistyped address. */
export function NotFoundScreen() {
  return (
    <div className="page app-state">
      <span className="app-state-icon" aria-hidden="true">
        <Icon name="help" size={28} />
      </span>
      <h1>We couldn&apos;t find that page</h1>
      <p className="muted">The link may be old or mistyped.</p>
      <div className="app-state-actions">
        <Link href="/" className="btn">
          Go to home
        </Link>
      </div>
    </div>
  );
}

/** A small notice while the phone has no connection. Nothing is shown when online. */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div className="offline-banner" role="status">
      You&apos;re offline. Changes won&apos;t be saved until you reconnect.
    </div>
  );
}

/** The way back from an inner screen. Installed apps have no browser back button, so it is a full-size target. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="back-link">
      <Icon name="chevron" size={20} className="back-link-icon" aria-hidden="true" />
      <span>{children}</span>
    </Link>
  );
}
