'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Button, Icon, Notice, Spinner, type IconName } from '@amigo/ui';
import { ApiError, api } from '@amigo/web-core/client';
import { useAdmin } from './admin-shell';

export interface ActivityItem {
  id: string;
  area: 'complaints' | 'parking' | 'services' | 'members' | 'society' | 'other';
  action: string;
  actor: string;
  entity_type: string;
  entity_id: string | null;
  ref: string | null;
  detail: string | null;
  link: string | null;
  created_at: string;
}

const AREAS: { key: string; label: string }[] = [
  { key: '', label: 'Everything' },
  { key: 'complaints', label: 'Complaints' },
  { key: 'parking', label: 'Parking' },
  { key: 'services', label: 'Home services' },
  { key: 'members', label: 'Members' },
  { key: 'society', label: 'Notices and setup' },
];

const AREA_ICON: Record<ActivityItem['area'], IconName> = {
  complaints: 'requests',
  parking: 'car',
  services: 'wrench',
  members: 'users',
  society: 'building',
  other: 'clock',
};

/** What happened, as a verb phrase that reads after the person's name. */
const VERB: Record<string, string> = {
  COMPLAINT_CREATED: 'reported a complaint',
  COMPLAINT_UNDER_REVIEW: 'started reviewing complaint',
  COMPLAINT_ASSIGNED: 'assigned complaint',
  COMPLAINT_REASSIGNED: 'reassigned complaint',
  COMPLAINT_IN_PROGRESS: 'started work on complaint',
  COMPLAINT_ON_HOLD: 'put on hold complaint',
  COMPLAINT_RESOLVED: 'marked as resolved complaint',
  COMPLAINT_CLOSED: 'closed complaint',
  COMPLAINT_AUTO_CLOSED: 'closed complaint',
  COMPLAINT_REOPENED: 'reopened complaint',
  COMPLAINT_REJECTED: 'rejected complaint',
  COMPLAINT_FEEDBACK: 'rated the work on complaint',
  COMPLAINT_PRIORITY_CHANGED: 'changed the urgency of complaint',
  COMPLAINT_ATTACHMENTS_ADDED: 'added photos to complaint',
  PARKING_REPORT_CREATED: 'reported a parking problem',
  PARKING_REPORT_UNDER_REVIEW: 'started reviewing parking report',
  PARKING_REPORT_ASSIGNED: 'gave security parking report',
  PARKING_REPORT_REASSIGNED: 'reassigned parking report',
  PARKING_REPORT_IN_PROGRESS: 'started investigating parking report',
  PARKING_REPORT_RESOLVED: 'resolved parking report',
  PARKING_REPORT_CLOSED: 'closed parking report',
  PARKING_REPORT_REJECTED: 'rejected parking report',
  PARKING_ATTACHMENTS_ADDED: 'added photos to parking report',
  VEHICLE_REGISTERED: 'registered vehicle',
  VEHICLE_UPDATED: 'updated vehicle',
  SLOT_CREATED: 'created parking slot',
  SLOTS_GENERATED: 'created parking slots',
  SLOT_UPDATED: 'changed parking slot',
  BOOKING_CREATED: 'booked a service',
  BOOKING_ASSIGNED: 'gave a provider booking',
  BOOKING_REASSIGNED: 'changed the provider on booking',
  BOOKING_ACCEPTED: 'accepted booking',
  BOOKING_QUOTATION_SUBMITTED: 'sent a price for booking',
  BOOKING_QUOTATION_APPROVED: 'approved the price for booking',
  BOOKING_STARTED: 'started work on booking',
  BOOKING_COMPLETED: 'finished the work on booking',
  BOOKING_CLOSED: 'closed booking',
  BOOKING_DISPUTED: 'disputed booking',
  BOOKING_CANCELLED: 'cancelled booking',
  BOOKING_FEEDBACK_GIVEN: 'rated booking',
  BOOKING_ATTACHMENTS_ADDED: 'added photos to booking',
  PROVIDER_CREATED: 'added service provider',
  PROVIDER_UPDATED: 'updated service provider',
  PROVIDER_VERIFIED: 'verified service provider',
  PROVIDER_REJECTED: 'rejected service provider',
  PROVIDER_ACTIVATED: 'activated service provider',
  PROVIDER_DEACTIVATED: 'deactivated service provider',
  MEMBERSHIP_REQUESTED: 'asked to join the society',
  MEMBERSHIP_ACTIVE: 'approved member',
  MEMBERSHIP_REJECTED: 'turned down',
  MEMBERSHIP_SUSPENDED: 'suspended member',
  NEIGHBOUR_HANDLER_ADDED: 'made a private-case handler:',
  NEIGHBOUR_HANDLER_REMOVED: 'removed a private-case handler:',
  SOCIETY_ADMIN_ADDED: 'added an administrator:',
  SOCIETY_ADMIN_SUSPENDED: 'suspended administrator',
  SOCIETY_ADMIN_RESTORED: 'restored administrator',
  INVITATION_CREATED: 'created an invitation code',
  INVITATION_REVOKED: 'cancelled an invitation code',
  BUILDING_CREATED: 'added building',
  FLATS_GENERATED: 'added flats to',
  FLAT_CREATED: 'added a flat',
  CATEGORY_CREATED: 'added a complaint category',
  CATEGORY_UPDATED: 'changed a complaint category',
  SERVICE_CATEGORY_CREATED: 'added a service category',
  SERVICE_CATEGORY_UPDATED: 'changed a service category',
  COMPLAINT_SETTINGS_UPDATED: 'changed complaint response times',
  ANNOUNCEMENT_PUBLISHED: 'posted a notice',
  ANNOUNCEMENT_UPDATED: 'edited a notice',
  ANNOUNCEMENT_WITHDRAWN: 'took down a notice',
  SOCIETY_CREATED: 'set up the society',
  SOCIETY_UPDATED: 'updated the society details',
  SOCIETY_ACTIVATED: 'reactivated the society',
  SOCIETY_DEACTIVATED: 'deactivated the society',
};

export const verbFor = (action: string) => VERB[action] ?? action.replace(/_/g, ' ').toLowerCase();

const dayLabel = (d: Date) => {
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
};
const timeOf = (d: Date) =>
  d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });

/** One line of the feed: who did what to which thing, and when. */
export function ActivityRow({ item }: { item: ActivityItem }) {
  const when = new Date(item.created_at);
  const body = (
    <>
      <span className={`activity-icon area-${item.area}`}>
        <Icon name={AREA_ICON[item.area]} size={18} />
      </span>
      <span className="grow activity-text">
        <span>
          <strong>{item.actor}</strong> {verbFor(item.action)}
          {item.ref && item.ref !== item.actor && (
            <strong className="activity-ref"> {item.ref}</strong>
          )}
        </span>
        {item.detail && <span className="muted activity-detail">{item.detail}</span>}
      </span>
      <time className="muted activity-time" dateTime={item.created_at}>
        {timeOf(when)}
      </time>
    </>
  );
  return item.link ? (
    <Link href={item.link} className="activity-row">
      {body}
    </Link>
  ) : (
    <div className="activity-row">{body}</div>
  );
}

export function ActivityFeed() {
  const { societyId, isAdmin } = useAdmin();
  const [area, setArea] = useState('');
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string | null) => {
      setLoading(true);
      setError(null);
      const p = new URLSearchParams({ limit: '40' });
      if (area) p.set('area', area);
      if (after) p.set('cursor', after);
      try {
        const page = await api.page<ActivityItem>(`/admin/activity?${p}`, societyId);
        setItems((cur) => (after ? [...cur, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not load the activity.');
      } finally {
        setLoading(false);
      }
    },
    [societyId, area],
  );
  useEffect(() => {
    if (isAdmin) void load();
  }, [load, isAdmin]);

  if (!isAdmin) return <Notice tone="warn">Only society administrators can see this.</Notice>;

  // Group consecutive items by day.
  const days: { label: string; items: ActivityItem[] }[] = [];
  for (const it of items) {
    const label = dayLabel(new Date(it.created_at));
    const last = days[days.length - 1];
    if (last?.label === label) last.items.push(it);
    else days.push({ label, items: [it] });
  }

  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <div className="row between">
        <div>
          <h1>Society activity</h1>
          <p className="muted" style={{ margin: 0 }}>
            Everything that happens in your society, newest first. Tap a line to open it.
          </p>
        </div>
        <Button variant="secondary" small disabled={loading} onClick={() => load()}>
          Refresh
        </Button>
      </div>

      <div className="chips" role="group" aria-label="Show">
        {AREAS.map((a) => (
          <button
            key={a.key}
            type="button"
            className="chip"
            aria-pressed={area === a.key}
            onClick={() => setArea(a.key)}
          >
            {a.label}
          </button>
        ))}
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {!loading && !error && items.length === 0 && (
        <p className="muted">Nothing has happened here yet.</p>
      )}

      {days.map((d) => (
        <section key={d.label} className="panel activity-day" aria-label={d.label}>
          <h2>{d.label}</h2>
          <ul className="activity-list">
            {d.items.map((it) => (
              <li key={it.id}>
                <ActivityRow item={it} />
              </li>
            ))}
          </ul>
        </section>
      ))}

      {loading && <Spinner />}
      {!loading && cursor && (
        <div>
          <Button variant="secondary" onClick={() => load(cursor)}>
            Show older
          </Button>
        </div>
      )}
      <p className="muted">
        Private neighbour complaints are not listed here, to protect the people involved. Case
        handlers see each case&apos;s history under Private cases.
      </p>
    </div>
  );
}
