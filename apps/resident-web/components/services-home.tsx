'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { formatRupees } from '@amigo/shared';
import { Button, Icon, Notice, Spinner, categoryIcon } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import { formatDateTime, useActiveMembership } from '@amigo/web-core/complaints';
import {
  BookingStatusBadge,
  type BookingListItem,
  type ServiceCategory,
} from '@amigo/web-core/services';
import { useT } from '@amigo/web-core/i18n';

const TABS = [
  { key: 'active', label: 'Active' },
  { key: 'completed', label: 'To confirm' },
  { key: 'past', label: 'Past' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export function ServicesHome() {
  const t = useT();
  const { me, societyId } = useActiveMembership(['RESIDENT']);
  const categories = useApi(
    () =>
      societyId
        ? api.get<ServiceCategory[]>('/services/categories', societyId)
        : Promise.resolve([] as ServiceCategory[]),
    [societyId],
  );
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
        setError(e instanceof ApiError ? e.message : 'Could not load your bookings.');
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
        <h1>{t('Home services')}</h1>
        <Notice tone="info">
          {t('You can book a service once your society office approves your request to join.')}
        </Notice>
      </div>
    );
  }

  return (
    <div className="page stack">
      <div>
        <h1>{t('Home services')}</h1>
        <p className="muted">{t('Plumbers, electricians and more, approved by your society.')}</p>
      </div>

      <section className="stack" aria-label={t('Book a service')}>
        <h2>{t('What do you need?')}</h2>
        {categories.loading && <Spinner />}
        {categories.error && <Notice tone="error">{categories.error.message}</Notice>}
        <div className="service-grid">
          {(categories.data ?? []).map((c) => (
            <Link key={c.id} className="service-tile" href={`/services/new?category=${c.id}`}>
              <span className="service-icon">
                <Icon name={categoryIcon(c.name)} />
              </span>
              <span>{c.name}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="stack" aria-label={t('My bookings')}>
        <h2>{t('My bookings')}</h2>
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
          <p className="muted">
            {tab === 'active'
              ? 'No active bookings. Choose a service above to start one.'
              : tab === 'completed'
                ? 'Nothing is waiting for your confirmation.'
                : 'Nothing here yet.'}
          </p>
        )}
        <ul className="list">
          {items.map((b) => (
            <li key={b.id}>
              <Link className="list-item" href={`/services/${b.id}`}>
                <span className="row-head">
                  <span className="title">{b.category}</span>
                  <BookingStatusBadge status={b.status} />
                </span>
                <span className="row-sub">
                  <span>{b.provider ? b.provider.business_name : 'Provider not assigned yet'}</span>
                  <span className="grow" />
                  {b.approved_total_paise !== null && (
                    <strong>{formatRupees(b.approved_total_paise)}</strong>
                  )}
                </span>
                <span className="row-sub">
                  <span className="muted">
                    {t('Booked {when}', { when: formatDateTime(b.created_at) })}
                  </span>
                  <span className="grow" />
                  <span className="row-ref">{b.booking_number}</span>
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
      </section>
    </div>
  );
}
