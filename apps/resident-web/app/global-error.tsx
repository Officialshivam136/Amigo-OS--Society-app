'use client';

import '@amigo/ui/styles.css';
import './resident.css';
import { ErrorScreen } from '@amigo/web-core/screens';

/** Replaces the whole page when even the root layout fails, so it brings its own html and body. */
export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <ErrorScreen reset={reset} />
      </body>
    </html>
  );
}
