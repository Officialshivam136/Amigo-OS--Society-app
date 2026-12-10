'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useActiveMembership, useUnreadCount } from '@amigo/web-core/complaints';

const ITEMS = [
  { href: '/', label: 'Jobs' },
  { href: '/notifications', label: 'Alerts' },
  { href: '/profile', label: 'Profile' },
] as const;

/** Bottom navigation, shown once the person is an active provider of a society. */
export function ProviderNav() {
  const path = usePathname();
  const { societyId } = useActiveMembership(['PROVIDER']);
  const unread = useUnreadCount(societyId);
  if (!societyId) return null;
  return (
    <nav className="bottom-nav" aria-label="Main">
      <div>
        {ITEMS.map((i) => {
          const current =
            i.href === '/' ? path === '/' || path.startsWith('/jobs') : path.startsWith(i.href);
          return (
            <Link key={i.href} href={i.href} aria-current={current ? 'page' : undefined}>
              {i.label}
              {i.href === '/notifications' && unread.count > 0 && (
                <span className="dot" aria-label={`${unread.count} unread`}>
                  {unread.count > 9 ? '9+' : unread.count}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
