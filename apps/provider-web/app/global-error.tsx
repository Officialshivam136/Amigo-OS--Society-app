'use client';

import '@amigo/ui/styles.css';
import './provider.css';

import { ErrorScreen } from '@amigo/web-core/screens';

/** Replaces the whole page when even the root layout fails, so it brings its own html and body. */
export default function GlobalError({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <ErrorScreen retry={retry} />
      </body>
    </html>
  );
}
