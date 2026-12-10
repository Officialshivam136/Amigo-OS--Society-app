'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useActiveMembership, useUnreadCount } from '@amigo/web-core/complaints';
import { Icon, type IconName } from '@amigo/ui';

const ITEMS: { href: string; label: string; icon: IconName }[] = [
  { href: '/', label: 'Home', icon: 'home' },
  { href: '/requests', label: 'Requests', icon: 'requests' },
  { href: '/parking', label: 'Parking', icon: 'car' },
  { href: '/services', label: 'Services', icon: 'wrench' },
  { href: '/notifications', label: 'Alerts', icon: 'bell' },
];

/** Mobile bottom navigation. Only shown once the person is an approved resident of a society. */
export function BottomNav() {
  const path = usePathname();
  const { societyId } = useActiveMembership(['RESIDENT']);
  const unread = useUnreadCount(societyId);
  if (!societyId) return null;

  return (
    <nav className="bottom-nav" aria-label="Main">
      <div>
        {ITEMS.map((i) => {
          const current = i.href === '/' ? path === '/' : path.startsWith(i.href);
          return (
            <Link key={i.href} href={i.href} aria-current={current ? 'page' : undefined}>
              <span className="nav-icon">
                <Icon name={i.icon} />
              </span>
              <span>{i.label}</span>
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
