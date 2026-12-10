import type { ReactNode } from 'react';
import { PlatformShell } from '@/components/platform-shell';
import { requireSession } from '@/lib/session';

export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireSession();
  return <PlatformShell>{children}</PlatformShell>;
}
