'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BOOKING_STAFF_STATUS_LABEL, formatRupees } from '@amigo/shared';
import { Button, Card, Field, Notice, Select, Spinner } from '@amigo/ui';
import { api, useApi } from '@amigo/web-core/client';
import { AttachmentGallery, Timeline, formatDateTime } from '@amigo/web-core/complaints';
import {
  BookingMessages,
  BookingStatusBadge,
  QuotationList,
  ReasonAction,
  Stars,
  bookingFileUrl,
  useRunner,
  type BookingDetail,
  type ProviderCard,
} from '@amigo/web-core/services';
import { useAdmin } from './admin-shell';
import { ServicesTabs } from './services-tabs';
import { BackLink } from '@amigo/web-core/screens';

export function ServiceBookingView({ id }: { id: string }) {
  const { societyId, isAdmin } = useAdmin();
  const detail = useApi(
    () => api.get<BookingDetail>(`/service-bookings/${id}`, societyId),
    [societyId, id],
  );
  const runner = useRunner(() => void detail.reload());
  const [outcome, setOutcome] = useState<'CLOSE' | 'REWORK'>('REWORK');

  if (!isAdmin)
    return <Notice tone="warn">Only society administrators can manage services.</Notice>;
  if (detail.loading) return <Spinner />;
  if (detail.error) {
    return (
      <div className="stack">
        <Notice tone="error">
          {detail.error.status === 404 ? 'That booking does not exist.' : detail.error.message}
        </Notice>
        <BackLink href="/services">All bookings</BackLink>
      </div>
    );
  }
  const b = detail.data!;
  const a = b.allowed;
  const base = `/service-bookings/${b.id}`;

  return (
    <div className="stack">
      <ServicesTabs />
      <BackLink href="/services">All bookings</BackLink>
      <div>
        <h1>
          {b.booking_number} · {b.category}
        </h1>
        <div className="meta">
          <BookingStatusBadge status={b.status} staff />
          {b.approved_total_paise !== null && (
            <span className="muted">Agreed price {formatRupees(b.approved_total_paise)}</span>
          )}
        </div>
      </div>
      {runner.error && <Notice tone="error">{runner.error}</Notice>}

      {a.can_assign && (
        <AssignBox
          booking={b}
          societyId={societyId}
          onDone={() => void detail.reload()}
          current={b.provider?.id ?? null}
        />
      )}

      {b.status === 'DISPUTED' && a.can_resolve_dispute && (
        <Card className="stack">
          <h2>Decide the dispute</h2>
          <p>
            The resident reported:{' '}
            <em>“{[...b.history].reverse().find((h) => h.to_status === 'DISPUTED')?.reason}”</em>
          </p>
          <div className="priority-group" role="group" aria-label="Outcome">
            <button
              type="button"
              aria-pressed={outcome === 'REWORK'}
              onClick={() => setOutcome('REWORK')}
            >
              Provider must put it right
            </button>
            <button
              type="button"
              aria-pressed={outcome === 'CLOSE'}
              onClick={() => setOutcome('CLOSE')}
            >
              Close, work is fine
            </button>
          </div>
          <ReasonAction
            label="Record the decision"
            prompt="Why did you decide this? Both sides will see it."
            confirmLabel="Record decision"
            run={(note) =>
              runner.run(() => api.post(`${base}/resolve-dispute`, { outcome, note }, societyId))
            }
          />
        </Card>
      )}

      {b.status === 'COMPLETED' && a.can_close && (
        <Card className="stack">
          <h2>Waiting for the resident</h2>
          <p className="muted">
            The provider finished the work. If the resident does not respond, you can close it for
            them.
          </p>
          <div>
            <Button
              variant="secondary"
              disabled={runner.busy}
              onClick={() => runner.run(() => api.post(`${base}/close`, {}, societyId))}
            >
              Close this job
            </Button>
          </div>
        </Card>
      )}

      <Card className="stack">
        <h2>Request</h2>
        <p>{b.description}</p>
        <dl className="kv">
          <dt>Resident</dt>
          <dd>
            {b.resident?.name} · {b.resident?.flat}
            {b.contact.resident_mobile && (
              <>
                {' '}
                · <a href={`tel:${b.contact.resident_mobile}`}>{b.contact.resident_mobile}</a>
              </>
            )}
          </dd>
          <dt>Provider</dt>
          <dd>
            {b.provider ? (
              <>
                <Link href={`/services/providers/${b.provider.id}`}>
                  {b.provider.business_name}
                </Link>{' '}
                ({b.provider.contact_name})
                {b.contact.provider_mobile && (
                  <>
                    {' '}
                    · <a href={`tel:${b.contact.provider_mobile}`}>{b.contact.provider_mobile}</a>
                  </>
                )}
              </>
            ) : (
              <span className="muted">Not assigned</span>
            )}
          </dd>
          {b.preferred_date && (
            <>
              <dt>Preferred</dt>
              <dd>
                {b.preferred_date}
                {b.preferred_window ? `, ${b.preferred_window.replace('-', ' to ')}` : ''}
              </dd>
            </>
          )}
          {b.access_instructions && (
            <>
              <dt>Access</dt>
              <dd>{b.access_instructions}</dd>
            </>
          )}
          {b.completion_notes && (
            <>
              <dt>Completion notes</dt>
              <dd>{b.completion_notes}</dd>
            </>
          )}
          <dt>Requested</dt>
          <dd>{formatDateTime(b.created_at)}</dd>
          {b.feedback && (
            <>
              <dt>Rating</dt>
              <dd>
                <Stars value={b.feedback.rating} />
                {b.feedback.comment ? ` · “${b.feedback.comment}”` : ''}
              </dd>
            </>
          )}
        </dl>
        <AttachmentGallery
          attachments={b.attachments}
          societyId={societyId}
          urlPath={bookingFileUrl(b.id)}
        />
      </Card>

      {b.quotations.length > 0 && (
        <Card className="stack">
          <h2>Quotations</h2>
          <QuotationList quotations={b.quotations} />
        </Card>
      )}

      <Card className="stack">
        <h2>Messages</h2>
        <BookingMessages societyId={societyId} booking={b} onSent={() => void detail.reload()} />
      </Card>

      <Card className="stack">
        <h2>History</h2>
        <Timeline history={b.history} labels={BOOKING_STAFF_STATUS_LABEL} />
      </Card>

      {a.can_cancel && (
        <ReasonAction
          label="Cancel this booking"
          prompt="Why is it being cancelled? The resident and provider will see this."
          confirmLabel="Cancel booking"
          danger
          run={(reason) => runner.run(() => api.post(`${base}/cancel`, { reason }, societyId))}
        />
      )}
    </div>
  );
}

function AssignBox({
  booking,
  societyId,
  current,
  onDone,
}: {
  booking: BookingDetail;
  societyId: string;
  current: string | null;
  onDone: () => void;
}) {
  const providers = useApi(
    () =>
      api.get<ProviderCard[]>(`/services/providers?category_id=${booking.category_id}`, societyId),
    [societyId, booking.category_id],
  );
  const [choice, setChoice] = useState('');
  const runner = useRunner(onDone);
  const options = (providers.data ?? []).filter((p) => p.id !== current);

  return (
    <Card className="stack">
      <h2>{current ? 'Swap the provider' : 'Choose a provider'}</h2>
      {current && (
        <p className="muted">
          {booking.provider?.business_name} has not accepted yet. You can give the job to someone
          else.
        </p>
      )}
      {providers.loading && <Spinner />}
      {!providers.loading && options.length === 0 && (
        <Notice tone="warn">
          No other approved, active provider covers {booking.category}. Verify and activate one
          under <Link href="/services/providers">Providers</Link>.
        </Notice>
      )}
      {options.length > 0 && (
        <Field label="Approved providers for this service">
          <Select value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">Choose one</option>
            {options.map((p) => (
              <option key={p.id} value={p.id} disabled={!p.is_available}>
                {p.business_name}
                {p.rating_average ? ` · ${p.rating_average}★` : ''} · {p.jobs_open} open
                {!p.is_available ? ' · not taking jobs' : ''}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {runner.error && <Notice tone="error">{runner.error}</Notice>}
      <div>
        <Button
          disabled={!choice || runner.busy}
          onClick={() =>
            runner.run(() =>
              api.patch(
                `/service-bookings/${booking.id}/assign`,
                { provider_id: choice },
                societyId,
              ),
            )
          }
        >
          {runner.busy ? <Spinner /> : 'Assign'}
        </Button>
      </div>
    </Card>
  );
}
