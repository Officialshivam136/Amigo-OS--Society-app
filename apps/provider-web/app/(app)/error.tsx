'use client';

import { ErrorScreen } from '@amigo/web-core/screens';

export default function AppError({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <ErrorScreen retry={retry} />;
}
