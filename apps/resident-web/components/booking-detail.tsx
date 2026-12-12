'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BOOKING_STATUS_LABEL, formatRupees } from '@amigo/shared';
import { Button, Card, Field, Notice, Spinner } from '@amigo/ui';
import { api, useApi } from '@amigo/web-core/client';
import {
  AddEvidence,
  AttachmentGallery,
  Timeline,
  formatDateTime,
  useActiveMembership,
} from '@amigo/web-core/complaints';
import {
  BookingMessages,
  BookingStatusBadge,
  QuotationList,
  RatingPicker,
  ReasonAction,
  bookingFileUrl,
  useRunner,
  type BookingDetail,
} from '@amigo/web-core/services';
import { BackLink } from '@amigo/web-core/screens';
import { useT } from '@amigo/web-core/i18n';

export function BookingDetailView({ id }: { id: string }) {
  const t = useT();
  const { me, societyId } = useActiveMembership(['RESIDENT']);
  const detail = useApi(
    () =>
      societyId
        ? api.get<BookingDetail>(`/service-bookings/${id}`, societyId)
        : Promise.resolve(null),
    [societyId, id],
  );
  const runner = useRunner(() => void detail.reload());
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');

  if (me.loading || detail.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  if (detail.error) {
    return (
      <div className="page stack">
        <Notice tone="error">
          {detail.error.status === 404 ? 'We could not find that booking.' : detail.error.message}
        </Notice>
        <Link className="btn secondary block" href="/services">
          {t('Back to services')}
        </Link>
      </div>
    );
  }
  const b = detail.data;
  if (!b || !societyId) return null;
  const a = b.allowed;
  const pending = b.quotations.find((q) => q.status === 'SUBMITTED');
  const base = `/service-bookings/${b.id}`;

  return (
    <div className="page stack">
      <BackLink href="/services">{t('Home services')}</BackLink>
      <div>
        <h1>{b.category}</h1>
        <div className="meta">
          <BookingStatusBadge status={b.status} />
          <span className="muted">{b.booking_number}</span>
          {b.approved_total_paise !== null && (
            <span className="muted">
              {t('Agreed price {amount}', { amount: formatRupees(b.approved_total_paise) })}
            </span>
          )}
        </div>
      </div>

      {runner.error && <Notice tone="error">{runner.error}</Notice>}

      {b.status === 'REQUESTED' && (
        <Notice tone="info">
          {t(
            'The society office is choosing an approved provider for you. You will get an alert when one is assigned.',
          )}
        </Notice>
      )}
      {b.status === 'ASSIGNED' && (
        <Notice tone="info">
          {t('Waiting for {name} to accept your request.', {
            name: b.provider?.business_name ?? t('the provider'),
          })}
        </Notice>
      )}
      {b.status === 'ACCEPTED' && (
        <Notice tone="info">
          {t('{name} accepted. They will send you a price to approve before any work starts.', {
            name: b.provider?.business_name ?? '',
          })}
        </Notice>
      )}

      {pending && (
        <Card className="stack">
          <h2>{b.approved_quotation_id ? 'The price was revised' : 'Quotation to approve'}</h2>
          <p>
            <strong>{formatRupees(pending.total_paise)}</strong>{' '}
            {t('from {name}', { name: b.provider?.business_name ?? '' })}
            {pending.expired ? '. This quotation has expired: ask for a new one.' : '.'}
          </p>
          {b.approved_quotation_id && (
            <p className="muted">
              {t('Until you approve it, the earlier agreed price of {amount} still stands.', {
                amount: formatRupees(b.approved_total_paise ?? 0),
              })}
            </p>
          )}
          <div className="row">
            {a.can_approve_quotation && (
              <Button
                disabled={runner.busy}
                onClick={() =>
                  runner.run(() =>
                    api.post(`${base}/quotations/${pending.id}/approve`, {}, societyId),
                  )
                }
              >
                {runner.busy ? <Spinner /> : `Approve ${formatRupees(pending.total_paise)}`}
              </Button>
            )}
            {a.can_reject_quotation && (
              <ReasonAction
                label={t('Decline')}
                prompt="Why are you declining? (optional)"
                confirmLabel="Decline quotation"
                optional
                run={(reason) =>
                  runner.run(() =>
                    api.post(
                      `${base}/quotations/${pending.id}/reject`,
                      reason ? { reason } : {},
                      societyId,
                    ),
                  )
                }
              />
            )}
          </div>
        </Card>
      )}

      {b.status === 'COMPLETED' && (
        <Card className="stack">
          <h2>{t('Is the work done?')}</h2>
          {b.completion_notes && (
            <p>
              <strong>{t('{name} says:', { name: b.provider?.business_name ?? '' })}</strong>{' '}
              {b.completion_notes}
            </p>
          )}
          <div className="row">
            {a.can_close && (
              <Button
                disabled={runner.busy}
                onClick={() => runner.run(() => api.post(`${base}/close`, {}, societyId))}
              >
                {runner.busy ? <Spinner /> : 'Yes, it is done'}
              </Button>
            )}
            {a.can_dispute && (
              <ReasonAction
                label={t('There is a problem')}
                prompt="What is wrong?"
                confirmLabel="Report the problem"
                run={(reason) =>
                  runner.run(() => api.post(`${base}/dispute`, { reason }, societyId))
                }
              />
            )}
          </div>
        </Card>
      )}
      {b.status === 'DISPUTED' && (
        <Notice tone="warn">
          {t(
            'You reported a problem. The society office is looking into it and will decide what happens next.',
          )}
        </Notice>
      )}

      {a.can_rate && (
        <Card className="stack">
          <h2>{t('How was {name}?', { name: b.provider?.business_name ?? '' })}</h2>
          <RatingPicker value={rating} onChange={setRating} />
          <Field label={t('Anything to add?')} hint={t('(optional)')}>
            <textarea
              className="input"
              rows={2}
              maxLength={1000}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </Field>
          <Button
            disabled={runner.busy}
            onClick={() =>
              runner.run(() =>
                api.post(
                  `${base}/feedback`,
                  { rating, ...(comment.trim() ? { comment: comment.trim() } : {}) },
                  societyId,
                ),
              )
            }
          >
            {runner.busy ? <Spinner /> : 'Send rating'}
          </Button>
        </Card>
      )}
      {b.feedback && (
        <Notice tone="ok">
          {t('You rated this {n} out of 5', { n: b.feedback.rating })}
          {b.feedback.comment ? `: “${b.feedback.comment}”` : '.'}
        </Notice>
      )}

      <Card className="stack">
        <h2>{t('Details')}</h2>
        <p>{b.description}</p>
        <dl className="kv">
          {b.provider && (
            <>
              <dt>{t('Provider')}</dt>
              <dd>
                {b.provider.business_name} ({b.provider.contact_name})
              </dd>
            </>
          )}
          {b.contact.provider_mobile && (
            <>
              <dt>{t('Phone')}</dt>
              <dd>
                <a href={`tel:${b.contact.provider_mobile}`}>{b.contact.provider_mobile}</a>
              </dd>
            </>
          )}
          {b.preferred_date && (
            <>
              <dt>{t('Preferred')}</dt>
              <dd>
                {b.preferred_date}
                {b.preferred_window ? `, ${b.preferred_window.replace('-', ' to ')}` : ''}
              </dd>
            </>
          )}
          {b.access_instructions && (
            <>
              <dt>{t('Notes for provider')}</dt>
              <dd>{b.access_instructions}</dd>
            </>
          )}
          <dt>{t('Requested')}</dt>
          <dd>{formatDateTime(b.created_at)}</dd>
        </dl>
        <AttachmentGallery
          attachments={b.attachments}
          societyId={societyId}
          urlPath={bookingFileUrl(b.id)}
        />
        {a.can_add_attachments && (
          <details>
            <summary>{t('Add more photos')}</summary>
            <div style={{ marginTop: 8 }}>
              <AddEvidence
                societyId={societyId}
                complaintId={b.id}
                resource="service-bookings"
                onAdded={() => void detail.reload()}
              />
            </div>
          </details>
        )}
      </Card>

      {b.quotations.length > 0 && (
        <Card className="stack">
          <h2>{t('Quotations')}</h2>
          <QuotationList quotations={b.quotations} />
        </Card>
      )}

      <Card className="stack">
        <h2>{t('Messages')}</h2>
        <BookingMessages societyId={societyId} booking={b} onSent={() => void detail.reload()} />
      </Card>

      <Card className="stack">
        <h2>{t('Progress')}</h2>
        <Timeline history={b.history} labels={BOOKING_STATUS_LABEL} />
      </Card>

      {a.can_cancel && (
        <ReasonAction
          label={t('Cancel this booking')}
          prompt="Why are you cancelling?"
          confirmLabel="Cancel booking"
          danger
          run={(reason) => runner.run(() => api.post(`${base}/cancel`, { reason }, societyId))}
        />
      )}
    </div>
  );
}
