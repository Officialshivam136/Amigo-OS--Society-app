'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BOOKING_STAFF_STATUS_LABEL } from '@amigo/shared';
import { Badge, Button, Card, Notice, Spinner } from '@amigo/ui';
import { api, useApi } from '@amigo/web-core/client';
import { formatDateTime } from '@amigo/web-core/complaints';
import {
  ReasonAction,
  Stars,
  useRunner,
  type AdminProvider,
  type ServiceCategory,
} from '@amigo/web-core/services';
import { useAdmin } from './admin-shell';
import { ServicesTabs } from './services-tabs';
import { BackLink } from '@amigo/web-core/screens';

export function ServiceProviderView({ id }: { id: string }) {
  const { societyId, isAdmin } = useAdmin();
  const detail = useApi(
    () => api.get<AdminProvider>(`/admin/service-providers/${id}`, societyId),
    [societyId, id],
  );
  const cats = useApi(
    () => api.get<ServiceCategory[]>('/admin/service-categories', societyId),
    [societyId],
  );
  const runner = useRunner(() => void detail.reload());
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  if (!isAdmin)
    return <Notice tone="warn">Only society administrators can manage services.</Notice>;
  if (detail.loading) return <Spinner />;
  if (detail.error) {
    return (
      <div className="stack">
        <Notice tone="error">
          {detail.error.status === 404 ? 'That provider does not exist.' : detail.error.message}
        </Notice>
        <BackLink href="/services/providers">Providers</BackLink>
      </div>
    );
  }
  const p = detail.data!;
  const base = `/admin/service-providers/${p.id}`;

  return (
    <div className="stack">
      <ServicesTabs />
      <BackLink href="/services/providers">Providers</BackLink>
      <div>
        <h1>{p.business_name}</h1>
        <div className="meta">
          <Badge
            tone={
              p.verification_status === 'VERIFIED'
                ? 'ok'
                : p.verification_status === 'REJECTED'
                  ? 'bad'
                  : 'warn'
            }
          >
            {p.verification_status === 'PENDING'
              ? 'Waiting for verification'
              : p.verification_status.toLowerCase()}
          </Badge>
          <Badge tone={p.active_status === 'ACTIVE' ? 'ok' : undefined}>
            {p.active_status === 'ACTIVE' ? 'Active' : 'Inactive'}
          </Badge>
          {p.active_status === 'ACTIVE' && !p.is_available && <Badge tone="warn">Away</Badge>}
        </div>
      </div>
      {runner.error && <Notice tone="error">{runner.error}</Notice>}

      <Card className="stack">
        <h2>Verification</h2>
        <p className="muted">
          This is your record that you checked this provider (for example their ID and trade
          licence). It is not stored as a document here.
        </p>
        {p.verification_note && (
          <p>
            <strong>Last note:</strong> {p.verification_note}
            {p.verified_at ? ` (${formatDateTime(p.verified_at)})` : ''}
          </p>
        )}
        <div className="row">
          {p.verification_status !== 'VERIFIED' && (
            <ReasonAction
              label="Verify"
              prompt="What did you check? (for example: ID and licence seen on 12 March)"
              confirmLabel="Mark as verified"
              run={(note) =>
                runner.run(() =>
                  api.post(`${base}/verify`, { status: 'VERIFIED', note }, societyId),
                )
              }
            />
          )}
          {p.verification_status !== 'REJECTED' && (
            <ReasonAction
              label={p.verification_status === 'VERIFIED' ? 'Withdraw verification' : 'Reject'}
              prompt="Why? This also makes the provider inactive."
              confirmLabel="Reject provider"
              danger
              run={(note) =>
                runner.run(() =>
                  api.post(`${base}/verify`, { status: 'REJECTED', note }, societyId),
                )
              }
            />
          )}
        </div>
        <div className="row">
          {p.active_status === 'INACTIVE' ? (
            <Button
              disabled={runner.busy || p.verification_status !== 'VERIFIED'}
              onClick={() =>
                runner.run(() => api.post(`${base}/active`, { active: true }, societyId))
              }
            >
              Make active
            </Button>
          ) : (
            <Button
              variant="secondary"
              disabled={runner.busy}
              onClick={() =>
                runner.run(() => api.post(`${base}/active`, { active: false }, societyId))
              }
            >
              Make inactive
            </Button>
          )}
          {p.verification_status !== 'VERIFIED' && (
            <span className="muted">Only verified providers can be made active.</span>
          )}
        </div>
      </Card>

      <Card className="stack">
        <h2>Details</h2>
        <dl className="kv">
          <dt>Contact</dt>
          <dd>
            {p.contact_name} · <a href={`tel:${p.mobile}`}>{p.mobile}</a>
          </dd>
          <dt>Works in</dt>
          <dd>{p.coverage_note ?? <span className="muted">Not set</span>}</dd>
          <dt>Availability</dt>
          <dd>
            {p.is_available ? 'Taking jobs' : 'Not taking jobs'}
            {p.availability_note ? ` · ${p.availability_note}` : ''}
          </dd>
          <dt>Services</dt>
          <dd>{p.categories.map((c) => c.name).join(', ')}</dd>
        </dl>
        {!editing ? (
          <div>
            <Button
              variant="secondary"
              small
              onClick={() => {
                setPicked(p.categories.map((c) => c.id));
                setEditing(true);
              }}
            >
              Change services
            </Button>
          </div>
        ) : (
          <div className="stack">
            {(cats.data ?? [])
              .filter((c) => c.is_active || picked.includes(c.id))
              .map((c) => (
                <label key={c.id} className="check">
                  <input
                    type="checkbox"
                    checked={picked.includes(c.id)}
                    onChange={(e) =>
                      setPicked((cur) =>
                        e.target.checked ? [...cur, c.id] : cur.filter((x) => x !== c.id),
                      )
                    }
                  />{' '}
                  {c.name}
                </label>
              ))}
            <div className="row">
              <Button
                small
                disabled={runner.busy || picked.length === 0}
                onClick={() =>
                  runner.run(async () => {
                    await api.patch(base, { category_ids: picked }, societyId);
                    setEditing(false);
                  })
                }
              >
                Save
              </Button>
              <Button small variant="secondary" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </Card>

      <Card className="stack">
        <h2>Performance</h2>
        <dl className="kv">
          <dt>Open jobs</dt>
          <dd>{p.jobs_open}</dd>
          <dt>Jobs completed</dt>
          <dd>{p.jobs_completed}</dd>
          <dt>Rating</dt>
          <dd>
            <Stars value={p.rating_average} />
            {p.rating_count > 0
              ? ` from ${p.rating_count} rating${p.rating_count === 1 ? '' : 's'}`
              : ''}
          </dd>
        </dl>
        {p.recent_jobs && p.recent_jobs.length > 0 && (
          <ul className="list">
            {p.recent_jobs.map((j) => (
              <li key={j.id}>
                <Link className="list-item" href={`/services/bookings/${j.id}`}>
                  <span className="title">
                    {j.booking_number} · {j.category}
                  </span>
                  <span className="muted">
                    {BOOKING_STAFF_STATUS_LABEL[j.status]}
                    {j.rating ? ` · ${j.rating}★` : ''} · {formatDateTime(j.created_at)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
