import type { ReactNode } from 'react';
import { BottomNav } from '@/components/bottom-nav';
import { Header } from '@/components/header';
import { requireSession } from '@/lib/session';

export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireSession();
  return (
    <>
      <Header />
      <div className="has-bottom-nav">{children}</div>
      <BottomNav />
    </>
  );
}
