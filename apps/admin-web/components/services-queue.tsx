'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { BookingStatus, BOOKING_STAFF_STATUS_LABEL, formatRupees } from '@amigo/shared';
import { Button, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api } from '@amigo/web-core/client';
import { formatDateTime } from '@amigo/web-core/complaints';
import { BookingStatusBadge, type BookingListItem } from '@amigo/web-core/services';
import { useAdmin } from './admin-shell';
import { ServicesTabs } from './services-tabs';

export function ServicesQueue() {
  const { societyId, isAdmin } = useAdmin();
  const [view, setView] = useState<'' | 'unassigned' | 'disputed' | 'completed'>('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [items, setItems] = useState<BookingListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string | null) => {
      setLoading(true);
      setError(null);
      const p = new URLSearchParams({ limit: '25' });
      if (view === 'unassigned') p.set('unassigned', 'true');
      else if (view === 'disputed') p.set('status', 'DISPUTED');
      else if (view === 'completed') p.set('status', 'COMPLETED');
      else if (status) p.set('status', status);
      if (q.trim()) p.set('q', q.trim());
      if (after) p.set('cursor', after);
      try {
        const page = await api.page<BookingListItem>(`/service-bookings?${p}`, societyId);
        setItems((cur) => (after ? [...cur, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not load bookings.');
      } finally {
        setLoading(false);
      }
    },
    [societyId, status, q, view],
  );
  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);

  if (!isAdmin)
    return <Notice tone="warn">Only society administrators can manage services.</Notice>;

  return (
    <div className="stack">
      <h1>Home services</h1>
      <ServicesTabs />
      <div className="chips" role="group" aria-label="Quick views">
        {(
          [
            ['', 'All'],
            ['unassigned', 'Needs a provider'],
            ['completed', 'Waiting for resident'],
            ['disputed', 'Disputed'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            className="chip"
            aria-pressed={view === k}
            onClick={() => setView(k)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="filters">
        <TextInput
          type="search"
          placeholder="Search by booking number"
          aria-label="Search by booking number"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select
          aria-label="Status"
          value={status}
          disabled={view !== ''}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">Any status</option>
          {Object.values(BookingStatus).map((s) => (
            <option key={s} value={s}>
              {BOOKING_STAFF_STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Booking</th>
              <th>Service</th>
              <th>Resident</th>
              <th>Provider</th>
              <th>Status</th>
              <th>Price</th>
              <th>Requested</th>
            </tr>
          </thead>
          <tbody>
            {items.map((b) => (
              <tr key={b.id}>
                <td className="code">
                  <Link href={`/services/bookings/${b.id}`}>{b.booking_number}</Link>
                </td>
                <td>{b.category}</td>
                <td>
                  {b.resident?.name ?? 'Resident'}
                  <div className="muted">{b.resident?.flat}</div>
                </td>
                <td>{b.provider?.business_name ?? <span className="muted">Not assigned</span>}</td>
                <td>
                  <BookingStatusBadge status={b.status} staff />
                </td>
                <td>
                  {b.approved_total_paise === null ? '' : formatRupees(b.approved_total_paise)}
                </td>
                <td>{formatDateTime(b.created_at)}</td>
              </tr>
            ))}
            {!loading && items.length === 0 && (
              <tr>
                <td colSpan={7} className="muted">
                  No bookings here.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {loading && <Spinner />}
      {!loading && cursor && (
        <Button variant="secondary" onClick={() => load(cursor)}>
          Show more
        </Button>
      )}
    </div>
  );
}
