'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, Icon, Notice, Select, Spinner, type IconName } from '@amigo/ui';
import {
  getStoredSociety,
  LogoutButton,
  storeSociety,
  useMe,
  type MeResponse,
} from '@amigo/web-core/client';
import { useUnreadCount } from '@amigo/web-core/complaints';

interface AdminContext {
  societyId: string;
  societyName: string;
  /** SOCIETY_ADMIN sees everything; MAINTENANCE_STAFF sees only their assigned complaints; SECURITY only their parking tasks and vehicle lookup. */
  role: string;
  isAdmin: boolean;
  user: MeResponse['user'];
}

const Ctx = createContext<AdminContext | null>(null);
export const useAdmin = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAdmin must be used inside AdminShell');
  return v;
};

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
}
interface NavGroup {
  title?: string;
  items: NavItem[];
}

const ADMIN_NAV: NavGroup[] = [
  {
    items: [
      { href: '/', label: 'Dashboard', icon: 'grid' },
      { href: '/activity', label: 'Society activity', icon: 'activity' },
      { href: '/reports', label: 'Reports', icon: 'chart' },
    ],
  },
  {
    title: 'Daily work',
    items: [
      { href: '/complaints', label: 'Complaints', icon: 'requests' },
      { href: '/parking', label: 'Parking', icon: 'car' },
      { href: '/services', label: 'Home services', icon: 'wrench' },
      { href: '/neighbour', label: 'Private cases', icon: 'shield' },
    ],
  },
  {
    title: 'Your society',
    items: [
      { href: '/announcements', label: 'Notice board', icon: 'megaphone' },
      { href: '/members', label: 'Members', icon: 'users' },
      { href: '/invitations', label: 'Invitations', icon: 'mail' },
      { href: '/structure', label: 'Buildings & flats', icon: 'building' },
      { href: '/settings', label: 'Settings', icon: 'gear' },
    ],
  },
];
const STAFF_NAV: NavGroup[] = [
  { items: [{ href: '/complaints', label: 'My assignments', icon: 'requests' }] },
];
const SECURITY_NAV: NavGroup[] = [
  {
    items: [
      { href: '/parking', label: 'My parking tasks', icon: 'car' },
      { href: '/parking/vehicles', label: 'Vehicle lookup', icon: 'parkingSign' },
    ],
  },
];
const STAFF_PATHS = ['/complaints', '/notifications', '/help'];
const SECURITY_PATHS = ['/parking', '/notifications', '/help'];
const ROLE_NAME: Record<string, string> = {
  SOCIETY_ADMIN: 'Administrator',
  MAINTENANCE_STAFF: 'Maintenance staff',
  SECURITY: 'Security',
};

export function AdminShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const path = usePathname();
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const adminOf = useMemo(
    () =>
      (me.data?.memberships ?? []).filter(
        (e) =>
          (e.membership.role === 'SOCIETY_ADMIN' ||
            e.membership.role === 'MAINTENANCE_STAFF' ||
            e.membership.role === 'SECURITY') &&
          e.membership.status === 'ACTIVE' &&
          e.society.status === 'ACTIVE',
      ),
    [me.data],
  );

  useEffect(() => {
    if (!adminOf.length) return;
    const stored = getStoredSociety();
    setSelected(adminOf.some((e) => e.society.id === stored) ? stored : adminOf[0].society.id);
  }, [adminOf]);

  // Close the phone menu whenever the page changes.
  useEffect(() => setMenuOpen(false), [path]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const role = adminOf.find((e) => e.society.id === selected)?.membership.role;
  const isAdmin = role === 'SOCIETY_ADMIN';
  const unread = useUnreadCount(selected ?? undefined);
  const nav = isAdmin ? ADMIN_NAV : role === 'SECURITY' ? SECURITY_NAV : STAFF_NAV;

  useEffect(() => {
    // Staff only get their own screens; send them there if they land anywhere else.
    if (role === 'MAINTENANCE_STAFF' && !STAFF_PATHS.some((p) => path.startsWith(p)))
      router.replace('/complaints');
    if (role === 'SECURITY' && !SECURITY_PATHS.some((p) => path.startsWith(p)))
      router.replace('/parking');
  }, [role, path, router]);

  const isCurrent = (href: string) => {
    if (href === '/') return path === '/';
    // "Parking" should not light up on the vehicle lookup page for security staff.
    if (href === '/parking' && role === 'SECURITY' && path.startsWith('/parking/vehicles'))
      return false;
    return path.startsWith(href);
  };
  const user = me.data?.user;
  const currentEntry = adminOf.find((e) => e.society.id === selected);

  const sidebar = (
    <aside className={`sidebar${menuOpen ? ' open' : ''}`} aria-label="Main menu">
      <div className="sidebar-head">
        <Link href="/" className="sidebar-brand">
          Amigo <span>society office</span>
        </Link>
        <button
          type="button"
          className="icon-btn sidebar-close"
          aria-label="Close menu"
          onClick={() => setMenuOpen(false)}
        >
          <Icon name="close" />
        </button>
      </div>
      {adminOf.length > 1 && selected ? (
        <Select
          aria-label="Society"
          className="society-switch"
          value={selected}
          onChange={(e) => {
            storeSociety(e.target.value);
            setSelected(e.target.value);
          }}
        >
          {adminOf.map((e) => (
            <option key={e.society.id} value={e.society.id}>
              {e.society.name}
            </option>
          ))}
        </Select>
      ) : currentEntry ? (
        <div className="society-name">{currentEntry.society.name}</div>
      ) : null}

      {adminOf.length > 0 && (
        <nav className="side-nav" aria-label="Main">
          {nav.map((g, gi) => (
            <div key={gi} className="side-group">
              {g.title && <div className="side-title">{g.title}</div>}
              {g.items.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={isCurrent(n.href) ? 'page' : undefined}
                >
                  <Icon name={n.icon} size={20} />
                  <span>{n.label}</span>
                </Link>
              ))}
            </div>
          ))}
          <div className="side-group">
            <Link
              href="/notifications"
              aria-current={path.startsWith('/notifications') ? 'page' : undefined}
            >
              <Icon name="bell" size={20} />
              <span className="grow">Alerts</span>
              {unread.count > 0 && (
                <span className="side-count" aria-label={`${unread.count} unread`}>
                  {unread.count > 99 ? '99+' : unread.count}
                </span>
              )}
            </Link>
            <Link href="/help" aria-current={path.startsWith('/help') ? 'page' : undefined}>
              <Icon name="help" size={20} />
              <span>Help</span>
            </Link>
          </div>
        </nav>
      )}

      <div className="sidebar-foot">
        {user && (
          <div className="who">
            <strong>{user.name ?? user.mobile}</strong>
            {role && <span className="muted">{ROLE_NAME[role] ?? role}</span>}
          </div>
        )}
        <LogoutButton />
      </div>
    </aside>
  );

  const mobileBar = (
    <header className="mobile-bar">
      <button
        type="button"
        className="icon-btn"
        aria-label="Open menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen(true)}
      >
        <Icon name="menu" />
      </button>
      <span className="mobile-title">{currentEntry?.society.name ?? 'Amigo'}</span>
      <Link href="/help" className="icon-btn mobile-alerts" aria-label="Help">
        <Icon name="help" />
      </Link>
      {adminOf.length > 0 && (
        <Link href="/notifications" className="icon-btn mobile-alerts" aria-label="Alerts">
          <Icon name="bell" />
          {unread.count > 0 && (
            <span className="dot">{unread.count > 99 ? '99+' : unread.count}</span>
          )}
        </Link>
      )}
    </header>
  );

  const frame = (content: ReactNode) => (
    <div className="admin-app">
      {sidebar}
      {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" />}
      <div className="admin-main">
        {mobileBar}
        {content}
      </div>
    </div>
  );

  if (me.loading)
    return frame(
      <div className="admin-content">
        <Spinner />
      </div>,
    );
  if (me.error) {
    return frame(
      <div className="admin-content stack">
        <Notice tone="error">{me.error.message}</Notice>
        <div>
          <Button onClick={() => me.reload()}>Try again</Button>
        </div>
      </div>,
    );
  }
  if (adminOf.length === 0 || !selected || !currentEntry) {
    return frame(
      <div className="admin-content stack" style={{ maxWidth: 640 }}>
        <h1>No access</h1>
        <Notice tone="warn">
          This account is not an active administrator, maintenance or security staff member of any
          society. If you expected access, ask your society administrator or the Amigo OS team.
        </Notice>
      </div>,
    );
  }

  return (
    <Ctx.Provider
      value={{
        societyId: currentEntry.society.id,
        societyName: currentEntry.society.name,
        role: currentEntry.membership.role,
        isAdmin: currentEntry.membership.role === 'SOCIETY_ADMIN',
        user: me.data!.user,
      }}
    >
      {frame(
        <main className="admin-content" key={currentEntry.society.id}>
          {children}
        </main>,
      )}
    </Ctx.Provider>
  );
}
