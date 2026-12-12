'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { formatRupees } from '@amigo/shared';
import { Button, Icon, Notice, Spinner } from '@amigo/ui';
import { Illustration } from '@amigo/web-core/graphics';
import { ApiError, api } from '@amigo/web-core/client';
import { useActiveMembership } from '@amigo/web-core/complaints';
import { BookingStatusBadge, bookingMeta, type BookingListItem } from '@amigo/web-core/services';
import { useT } from '@amigo/web-core/i18n';

const TABS = [
  { key: 'active', label: 'Current' },
  { key: 'completed', label: 'Done, waiting' },
  { key: 'past', label: 'Past' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export function JobsList() {
  const t = useT();
  const { me, societyId } = useActiveMembership(['PROVIDER']);
  const [tab, setTab] = useState<Tab>('active');
  const [items, setItems] = useState<BookingListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string | null) => {
      if (!societyId) return;
      setLoading(true);
      setError(null);
      try {
        const page = await api.page<BookingListItem>(
          `/service-bookings?tab=${tab}&limit=20${after ? `&cursor=${after}` : ''}`,
          societyId,
        );
        setItems((cur) => (after ? [...cur, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not load your jobs.');
      } finally {
        setLoading(false);
      }
    },
    [societyId, tab],
  );
  useEffect(() => {
    setItems([]);
    void load();
  }, [load]);

  if (me.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  if (!societyId) {
    return (
      <div className="page stack">
        <h1>{t('Your jobs')}</h1>
        <Notice tone="info">
          {t(
            'This mobile number is not registered as a service provider with any society yet. Ask the society office to add you.',
          )}
        </Notice>
      </div>
    );
  }

  // A job waiting for your answer comes first.
  const sorted = [...items].sort(
    (a, b) => Number(b.status === 'ASSIGNED') - Number(a.status === 'ASSIGNED'),
  );

  return (
    <div className="page stack">
      <div>
        <h1>{t('Your jobs')}</h1>
        <p className="muted">
          {me.data?.memberships.find((m) => m.society.id === societyId)?.society.name}
        </p>
      </div>
      <div className="chips" role="tablist" aria-label={t('Filter')}>
        {TABS.map((tb) => (
          <button
            key={tb.key}
            type="button"
            role="tab"
            className="chip"
            aria-pressed={tab === tb.key}
            aria-selected={tab === tb.key}
            onClick={() => setTab(tb.key)}
          >
            {t(tb.label)}
          </button>
        ))}
      </div>
      {error && (
        <Notice tone="error">
          {error}{' '}
          <Button variant="link" onClick={() => load()}>
            {t('Try again')}
          </Button>
        </Notice>
      )}
      {!error && !loading && items.length === 0 && (
        <div className="empty">
          {tab === 'active' ? (
            <Illustration name="jobs" />
          ) : (
            <span className="empty-icon" aria-hidden="true">
              <Icon name="inbox" />
            </span>
          )}
          <p>
            {tab === 'active'
              ? 'No jobs right now. New jobs from the society will show up here.'
              : tab === 'completed'
                ? 'No finished jobs are waiting for the resident.'
                : 'Closed and cancelled jobs will show up here.'}
          </p>
        </div>
      )}
      <ul className="list">
        {sorted.map((b) => (
          <li key={b.id}>
            <Link
              className={`list-item${b.status === 'ASSIGNED' ? ' needs-answer' : ''}`}
              href={`/jobs/${b.id}`}
            >
              <span className="row-head">
                <span className="title">
                  {b.category}
                  {b.resident?.flat ? `, ${b.resident.flat}` : ''}
                </span>
                <BookingStatusBadge status={b.status} provider />
              </span>
              <span className="muted">{b.summary}</span>
              <span className="row-sub">
                {b.approved_total_paise !== null && (
                  <span className="price">{formatRupees(b.approved_total_paise)}</span>
                )}
                <span className="grow" />
                <span className="row-ref">{bookingMeta(b)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {loading && <Spinner />}
      {!loading && cursor && (
        <Button variant="secondary" block onClick={() => load(cursor)}>
          {t('Show more')}
        </Button>
      )}
    </div>
  );
}
