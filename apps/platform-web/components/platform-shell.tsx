'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Button, Notice, Spinner } from '@amigo/ui';
import { LogoutButton, useMe } from '@amigo/web-core/client';

const NAV = [
  { href: '/', label: 'Societies' },
  { href: '/staff', label: 'Amigo staff' },
];

/** Only Amigo platform admins get past this. The API enforces the same rule on every call. */
export function PlatformShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const path = usePathname();
  const allowed = !!me.data?.user.is_platform_admin;

  const header = (
    <header className="topbar">
      <div className="topbar-inner">
        <span className="brand">Amigo OS Platform</span>
        <nav className="nav" aria-label="Main">
          {allowed &&
            NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                aria-current={
                  (
                    n.href === '/'
                      ? path === '/' || path.startsWith('/societies')
                      : path.startsWith(n.href)
                  )
                    ? 'page'
                    : undefined
                }
              >
                {n.label}
              </Link>
            ))}
        </nav>
        <span className="grow" />
        {me.data && <span className="muted">{me.data.user.name ?? me.data.user.mobile}</span>}
        <LogoutButton />
      </div>
    </header>
  );

  let body: ReactNode = children;
  if (me.loading) body = <Spinner />;
  else if (me.error)
    body = (
      <div className="stack">
        <Notice tone="error">{me.error.message}</Notice>
        <Button onClick={() => me.reload()}>Try again</Button>
      </div>
    );
  else if (!allowed)
    body = (
      <div className="stack">
        <h1>No access</h1>
        <Notice tone="warn">
          This console is for the Amigo OS team only. Society administrators use the admin app.
        </Notice>
      </div>
    );

  return (
    <>
      {header}
      <main className="page-wide">{body}</main>
    </>
  );
}
