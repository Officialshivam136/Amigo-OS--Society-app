'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Button, Notice, Spinner } from '@amigo/ui';
import { ApiError, api } from '@amigo/web-core/client';
import {
  PriorityBadge,
  StatusBadge,
  formatDateTime,
  useActiveMembership,
  type ComplaintListItem,
} from '@amigo/web-core/complaints';
import { useT } from '@amigo/web-core/i18n';

const TABS = [
  { key: 'open', label: 'Open' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'closed', label: 'Closed' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export function RequestRow({ c }: { c: ComplaintListItem }) {
  const t = useT();
  return (
    <Link className="list-item" href={`/requests/${c.id}`}>
      <span className="row-head">
        <span className="title">{c.title}</span>
        <StatusBadge status={c.status} />
      </span>
      <span className="row-sub">
        <span>{c.category.name}</span>
        {c.priority !== 'NORMAL' && <PriorityBadge priority={c.priority} />}
        <span className="grow" />
        <span className="row-ref">{c.complaint_number}</span>
      </span>
      <span className="muted">{t('Reported {when}', { when: formatDateTime(c.created_at) })}</span>
    </Link>
  );
}

export function RequestsList() {
  const t = useT();
  const { me, societyId } = useActiveMembership(['RESIDENT']);
  const [tab, setTab] = useState<Tab>('open');
  const [items, setItems] = useState<ComplaintListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string | null) => {
      if (!societyId) return;
      setLoading(true);
      setError(null);
      try {
        const q = `/complaints?tab=${tab}&limit=20${after ? `&cursor=${after}` : ''}`;
        const page = await api.page<ComplaintListItem>(q, societyId);
        setItems((cur) => (after ? [...cur, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not load your requests.');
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
        <h1>{t('My requests')}</h1>
        <Notice tone="info">
          {t('Your requests will appear here once your society office approves you.')}
        </Notice>
      </div>
    );
  }

  return (
    <div className="page stack">
      <div className="row between">
        <h1>{t('My requests')}</h1>
        <Link className="btn small" href="/report">
          {t('Report')}
        </Link>
      </div>
      <div className="chips" role="tablist" aria-label={t('Filter by status')}>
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
          {tab === 'open' ? 'You have no open requests.' : 'Nothing here yet.'}{' '}
          {tab === 'open' && <Link href="/report">{t('Report a problem')}</Link>}
        </p>
      )}
      <ul className="list">
        {items.map((c) => (
          <li key={c.id}>
            <RequestRow c={c} />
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
