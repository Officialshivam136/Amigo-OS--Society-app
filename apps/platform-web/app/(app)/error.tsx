'use client';

import { ErrorScreen } from '@amigo/web-core/screens';

export default function AppError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <ErrorScreen reset={reset} />;
}
