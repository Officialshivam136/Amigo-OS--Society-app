import type { ReactNode } from 'react';
import { AdminShell } from '@/components/admin-shell';
import { requireSession } from '@/lib/session';

export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireSession();
  return <AdminShell>{children}</AdminShell>;
}
