'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Button, Notice, Spinner } from '@amigo/ui';
import { ApiError, api } from '@amigo/web-core/client';
import { formatDateTime, useActiveMembership } from '@amigo/web-core/complaints';
import { NeighbourStatusBadge, type NeighbourCaseListItem } from '@amigo/web-core/neighbour';

const TABS = [
  { key: 'open', label: 'Open' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'closed', label: 'Closed' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export function NeighbourList() {
  const { me, societyId } = useActiveMembership(['RESIDENT']);
  const [tab, setTab] = useState<Tab>('open');
  const [items, setItems] = useState<NeighbourCaseListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string | null) => {
      if (!societyId) return;
      setLoading(true);
      setError(null);
      try {
        const page = await api.page<NeighbourCaseListItem>(
          `/neighbour-complaints?tab=${tab}&limit=20${after ? `&cursor=${after}` : ''}`,
          societyId,
        );
        setItems((cur) => (after ? [...cur, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not load your private cases.');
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
        <h1>Neighbour complaint</h1>
        <Notice tone="info">
          You can raise a private concern once your society office approves your request to join.
        </Notice>
      </div>
    );
  }

  return (
    <div className="page stack">
      <div className="row between">
        <h1>My private cases</h1>
        <Link className="btn small" href="/neighbour/new">
          New
        </Link>
      </div>
      <p className="muted">
        Only you and the society’s authorised case handlers can see these. Your neighbour is never
        told who complained.
      </p>
      <div className="chips" role="tablist" aria-label="Filter by status">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            className="chip"
            aria-pressed={tab === t.key}
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {error && (
        <Notice tone="error">
          {error}{' '}
          <Button variant="link" onClick={() => load()}>
            Try again
          </Button>
        </Notice>
      )}
      {!error && !loading && items.length === 0 && (
        <p className="muted">
          {tab === 'open' ? 'You have no open private cases.' : 'Nothing here yet.'}
        </p>
      )}
      <ul className="list">
        {items.map((c) => (
          <li key={c.id}>
            <Link className="list-item" href={`/neighbour/${c.id}`}>
              <span className="row-head">
                <span className="title">{c.category_label}</span>
                <NeighbourStatusBadge status={c.status} />
              </span>
              <span className="row-sub">
                <span>
                  {c.confidentiality === 'ANONYMOUS'
                    ? 'Anonymous: nobody sees your name'
                    : 'Confidential: only case handlers see your name'}
                </span>
              </span>
              <span className="row-sub">
                <span className="muted">Raised {formatDateTime(c.created_at)}</span>
                <span className="grow" />
                <span className="row-ref">{c.case_number}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {loading && <Spinner />}
      {!loading && cursor && (
        <Button variant="secondary" block onClick={() => load(cursor)}>
          Show more
        </Button>
      )}
    </div>
  );
}
