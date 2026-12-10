'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAdmin } from './admin-shell';

const TABS = [
  { href: '/parking', label: 'Reports' },
  { href: '/parking/slots', label: 'Slots' },
  { href: '/parking/vehicles', label: 'Vehicles' },
];

/** Section switcher for the admin. Security staff have their own two-item menu in the top bar instead. */
export function ParkingTabs() {
  const { isAdmin } = useAdmin();
  const path = usePathname();
  if (!isAdmin) return null;
  return (
    <nav className="section-tabs" aria-label="Parking sections">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className="section-tab"
          aria-current={
            (t.href === '/parking' ? path === '/parking' : path.startsWith(t.href))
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
