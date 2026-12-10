'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { href: '/services', label: 'Bookings' },
  { href: '/services/providers', label: 'Providers' },
];

/** Section switcher for home services. */
export function ServicesTabs() {
  const path = usePathname();
  return (
    <nav className="section-tabs" aria-label="Home services sections">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className="section-tab"
          aria-current={
            (
              t.href === '/services'
                ? path === '/services' || path.startsWith('/services/bookings')
                : path.startsWith(t.href)
            )
              ? 'page'
              : undefined
          }
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
