'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Icon, Notice, Select, Spinner, type IconName } from '@amigo/ui';
import {
  api,
  getStoredSociety,
  storeSociety,
  useApi,
  useMe,
  type MeResponse,
} from '@amigo/web-core/client';
import { Illustration } from '@amigo/web-core/graphics';
import { useUnreadCount, type ComplaintListItem } from '@amigo/web-core/complaints';
import { HomeNotices } from './notices';
import { RequestRow } from './requests-list';
import { useT } from '@amigo/web-core/i18n';

type Entry = MeResponse['memberships'][number];

const flatLabel = (e: Entry) =>
  e.membership.flat
    ? `${e.membership.flat.building.name}, flat ${e.membership.flat.flat_number}`
    : null;

export function ResidentHome() {
  const t = useT();
  const me = useMe();
  const [selected, setSelected] = useState<string | null>(null);

  const entries = me.data?.memberships ?? [];
  const active = useMemo(
    () => entries.filter((e) => e.membership.status === 'ACTIVE' && e.society.status === 'ACTIVE'),
    [entries],
  );

  useEffect(() => {
    if (!active.length) return;
    const stored = getStoredSociety();
    setSelected(active.some((e) => e.society.id === stored) ? stored : active[0].society.id);
  }, [active]);

  if (me.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  if (me.error) {
    return (
      <div className="page stack">
        <Notice tone="error">{me.error.message}</Notice>
        <Button onClick={() => me.reload()}>{t('Try again')}</Button>
      </div>
    );
  }

  const user = me.data!.user;
  const hello = user.name ? `Hello, ${user.name.split(' ')[0]}` : 'Welcome';

  // 1. Not in any society yet.
  if (entries.length === 0) {
    return (
      <div className="home">
        <section className="home-hero">
          <div className="home-hero-inner">
            <p className="home-greet">{hello}</p>
            <h1 className="hero-title">{t("Let's get you into your society")}</h1>
          </div>
        </section>
        <div className="page stack home-body">
          <ol className="steps">
            <li>
              <strong>{t('Get an invitation code')}</strong>
              <span className="muted">{t('Your society office gives one to each flat.')}</span>
            </li>
            <li>
              <strong>{t('Enter it and pick your flat')}</strong>
              <span className="muted">{t('Tell us if you own it or rent it.')}</span>
            </li>
            <li>
              <strong>{t('The office approves you')}</strong>
              <span className="muted">
                {t('Then you can report problems and book services here.')}
              </span>
            </li>
          </ol>
          <Link className="btn block" href="/join">
            {t('Enter invitation code')}
          </Link>
        </div>
      </div>
    );
  }

  // 2. Applied but not active.
  if (active.length === 0) {
    const e = entries[0];
    const status = e.membership.status;
    const flat = e.membership.flat;
    return (
      <div className="home">
        <section className="home-hero">
          <div className="home-hero-inner">
            <p className="home-greet">{hello}</p>
            <div className="home-place">
              {flat && (
                <div className="nameplate" aria-label={flatLabel(e) ?? undefined}>
                  <span className="nameplate-building">{flat.building.name}</span>
                  <span className="nameplate-flat">{flat.flat_number}</span>
                </div>
              )}
              <div className="home-society">
                <strong>{e.society.name}</strong>
                <div>
                  <Badge tone={status === 'PENDING' ? 'warn' : 'bad'}>
                    {status === 'PENDING'
                      ? 'Waiting for approval'
                      : status === 'REJECTED'
                        ? 'Not approved'
                        : 'Access paused'}
                  </Badge>
                </div>
              </div>
            </div>
          </div>
        </section>
        <div className="page stack home-body">
          {status === 'PENDING' && (
            <ol className="steps">
              <li className="done">
                <strong>{t('Code entered')}</strong>
                <span className="muted">{t('Your request has reached the society office.')}</span>
              </li>
              <li className="current">
                <strong>{t('The office checks your details')}</strong>
                <span className="muted">{t('They see your request on their dashboard.')}</span>
              </li>
              <li>
                <strong>{t('Your home opens here')}</strong>
                <span className="muted">{t('We will show it as soon as they approve.')}</span>
              </li>
            </ol>
          )}
          {status === 'REJECTED' && (
            <Notice tone="warn">
              {t(
                'Your request was not approved. Check your details with the society office and apply again with a new code.',
              )}
            </Notice>
          )}
          {status === 'SUSPENDED' && (
            <Notice tone="warn">
              {t('Your access has been paused. Please contact your society office.')}
            </Notice>
          )}
          <Button block onClick={() => me.reload()}>
            {t('Check again')}
          </Button>
          {(status === 'REJECTED' || status === 'PENDING') && (
            <Link className="btn secondary block" href="/join">
              {status === 'PENDING' ? 'Use a different code' : 'Apply again'}
            </Link>
          )}
        </div>
      </div>
    );
  }

  // 3. Active member.
  const current = active.find((e) => e.society.id === selected) ?? active[0];
  const isResident = current.membership.role === 'RESIDENT';
  const societyId = current.society.id;

  const flat = current.membership.flat;
  const firstName = user.name?.split(' ')[0];

  return (
    <div className="home">
      <section className="home-hero" aria-label={t('Your home')}>
        <div className="home-hero-inner">
          <p className="home-greet">
            {t(greeting())}
            {firstName ? `, ${firstName}` : ''}
          </p>
          <div className="home-place">
            {flat && (
              <div className="nameplate" aria-label={flatLabel(current) ?? undefined}>
                <span className="nameplate-building">{flat.building.name}</span>
                <span className="nameplate-flat">{flat.flat_number}</span>
              </div>
            )}
            <div className="home-society">
              {active.length > 1 ? (
                <Select
                  aria-label={t('Society')}
                  value={current.society.id}
                  onChange={(e) => {
                    storeSociety(e.target.value);
                    setSelected(e.target.value);
                  }}
                >
                  {active.map((e) => (
                    <option key={e.society.id} value={e.society.id}>
                      {e.society.name}
                    </option>
                  ))}
                </Select>
              ) : (
                <strong>{current.society.name}</strong>
              )}
            </div>
          </div>
          {isResident && (
            <Link className="btn block hero-cta" href="/report">
              <Icon name="plus" size={20} /> {t('Report a problem')}
            </Link>
          )}
        </div>
      </section>

      <div className="page stack home-body">
        {!isResident && (
          <Notice tone="info">
            {t('You are signed in as {role}. Staff tools are in the admin app.', {
              role: current.membership.role.replace('_', ' ').toLowerCase(),
            })}
          </Notice>
        )}

        {isResident && societyId && (
          <>
            <RightNow societyId={societyId} />
            <HomeNotices societyId={societyId} />
            <nav className="shortcuts" aria-label={t('Shortcuts')}>
              <Shortcut href="/parking/report" icon="parkingSign" label={t('Parking issue')} />
              <Shortcut href="/services/new" icon="wrench" label={t('Book a service')} />
              <Shortcut href="/neighbour" icon="shield" label={t('Private complaint')} />
              <Shortcut href="/parking" icon="car" label={t('My vehicles')} />
            </nav>
            <Link href="/help" className="everything-link">
              <span className="status-icon">
                <Icon name="grid" size={20} />
              </span>
              <span className="grow">
                <strong>{t('See everything you can do')}</strong>
                <span className="muted">{t('All features, explained simply')}</span>
              </span>
              <Icon name="chevron" size={18} className="status-chevron" />
            </Link>
            <RecentRequests societyId={societyId} />
          </>
        )}

        <Link className="muted join-link" href="/join">
          {t('Join another society')}
        </Link>
      </div>
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function Shortcut({ href, icon, label }: { href: string; icon: IconName; label: string }) {
  return (
    <Link className="shortcut" href={href}>
      <span className="shortcut-icon">
        <Icon name={icon} />
      </span>
      <span>{label}</span>
    </Link>
  );
}

/** Counts items on the first page of a list; "20+" when there are more. */
function useCount(paths: string[], societyId: string) {
  const r = useApi(async () => {
    const pages = await Promise.all(paths.map((p) => api.page<unknown>(p, societyId)));
    const n = pages.reduce((sum, p) => sum + p.items.length, 0);
    return { n, more: pages.some((p) => p.nextCursor) };
  }, [societyId, paths.join('|')]);
  if (!r.data) return null;
  return r.data.more ? `${r.data.n}+` : String(r.data.n);
}

function RightNow({ societyId }: { societyId: string }) {
  const t = useT();
  const requests = useCount(
    ['/complaints?tab=open&limit=20', '/complaints?tab=in_progress&limit=20'],
    societyId,
  );
  const parking = useCount(['/parking-reports?tab=open&limit=20'], societyId);
  const bookings = useCount(['/service-bookings?tab=active&limit=20'], societyId);
  const unread = useUnreadCount(societyId);

  return (
    <section aria-labelledby="right-now">
      <h2 id="right-now">{t('Right now')}</h2>
      <ul className="status-list">
        <StatusRow
          href="/requests"
          icon="requests"
          label={t('Requests being handled')}
          count={requests}
        />
        <StatusRow href="/parking" icon="car" label={t('Parking reports open')} count={parking} />
        <StatusRow href="/services" icon="wrench" label={t('Service bookings')} count={bookings} />
        <StatusRow
          href="/notifications"
          icon="bell"
          label={t('Unread alerts')}
          count={String(unread.count)}
          attention={unread.count > 0}
        />
      </ul>
    </section>
  );
}

function StatusRow({
  href,
  icon,
  label,
  count,
  attention,
}: {
  href: string;
  icon: IconName;
  label: string;
  count: string | null;
  attention?: boolean;
}) {
  const zero = count === '0';
  return (
    <li>
      <Link href={href} className="status-row">
        <span className="status-icon">
          <Icon name={icon} size={20} />
        </span>
        <span className="grow">{label}</span>
        <span
          className={`status-count${zero ? ' zero' : ''}${attention ? ' attention' : ''}`}
          aria-label={count === null ? 'Loading' : undefined}
        >
          {count ?? '–'}
        </span>
        <Icon name="chevron" size={18} className="status-chevron" />
      </Link>
    </li>
  );
}

function RecentRequests({ societyId }: { societyId: string }) {
  const t = useT();
  const list = useApi(
    () => api.get<ComplaintListItem[]>('/complaints?limit=3', societyId),
    [societyId],
  );
  return (
    <section className="stack" aria-labelledby="recent">
      <div className="row between">
        <h2 id="recent">{t('Your latest requests')}</h2>
        <Link href="/requests">{t('See all')}</Link>
      </div>
      {list.loading && <Spinner />}
      {list.error && <Notice tone="error">{list.error.message}</Notice>}
      {list.data && list.data.length === 0 && (
        <div className="empty">
          <Illustration name="requests" />
          <p>{t('Nothing reported yet.')}</p>
          <Link href="/report">{t('Report a problem')}</Link>
        </div>
      )}
      <ul className="list">
        {(list.data ?? []).map((c) => (
          <li key={c.id}>
            <RequestRow c={c} />
          </li>
        ))}
      </ul>
    </section>
  );
}
