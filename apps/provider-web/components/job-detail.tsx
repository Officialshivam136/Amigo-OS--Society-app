'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { BOOKING_STAFF_STATUS_LABEL, formatRupees } from '@amigo/shared';
import { Button, Card, Field, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { api, useApi } from '@amigo/web-core/client';
import {
  AddEvidence,
  AttachmentGallery,
  Timeline,
  UploadPicker,
  formatDateTime,
  useActiveMembership,
  useUploads,
} from '@amigo/web-core/complaints';
import {
  BookingMessages,
  BookingStatusBadge,
  QuotationList,
  ReasonAction,
  Stars,
  bookingFileUrl,
  parseRupees,
  useRunner,
  type BookingDetail,
} from '@amigo/web-core/services';
import { SuccessMark } from '@amigo/web-core/graphics';
import { BackLink } from '@amigo/web-core/screens';
import { useT } from '@amigo/web-core/i18n';

export function JobDetailView({ id }: { id: string }) {
  const t = useT();
  const { me, societyId } = useActiveMembership(['PROVIDER']);
  const detail = useApi(
    () =>
      societyId
        ? api.get<BookingDetail>(`/service-bookings/${id}`, societyId)
        : Promise.resolve(null),
    [societyId, id],
  );
  const runner = useRunner(() => void detail.reload());
  // A short "done" moment after the provider sends a quotation or marks the job finished.
  const [sent, setSent] = useState<string | null>(null);
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(null), 2200);
    return () => clearTimeout(t);
  }, [sent]);
  const finished = (text: string) => () => {
    setSent(text);
    void detail.reload();
  };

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
          {detail.error.status === 404
            ? 'This job is not available to you. It may have been given to someone else.'
            : detail.error.message}
        </Notice>
        <Link className="btn secondary block" href="/">
          {t('Back to jobs')}
        </Link>
      </div>
    );
  }
  const b = detail.data;
  if (!b || !societyId) return null;
  const a = b.allowed;
  const base = `/service-bookings/${b.id}`;
  const revising =
    b.status !== 'ACCEPTED' && b.status !== 'AWAITING_APPROVAL' && a.can_submit_quotation;

  return (
    <div className="page stack">
      <BackLink href="/">{t('Your jobs')}</BackLink>
      {sent && (
        <div className="success-note" role="status">
          <SuccessMark />
          <strong>{sent}</strong>
        </div>
      )}
      <div>
        <h1>
          {b.category} · {b.resident?.flat}
        </h1>
        <div className="meta">
          <BookingStatusBadge status={b.status} provider />
          <span className="muted">{b.booking_number}</span>
          {b.approved_total_paise !== null && (
            <span className="muted">
              {t('Agreed {amount}', { amount: formatRupees(b.approved_total_paise) })}
            </span>
          )}
        </div>
      </div>
      {runner.error && <Notice tone="error">{runner.error}</Notice>}

      {a.can_accept && (
        <Card className="stack">
          <h2>{t('New job: can you take it?')}</h2>
          <div className="row">
            <Button
              disabled={runner.busy}
              onClick={() => runner.run(() => api.post(`${base}/accept`, {}, societyId))}
            >
              {runner.busy ? <Spinner /> : 'Accept'}
            </Button>
            {a.can_reject && (
              <ReasonAction
                label={t('Decline')}
                prompt="Why can you not take it? The office will offer it to someone else."
                confirmLabel="Decline job"
                danger
                run={(reason) =>
                  runner.run(() => api.post(`${base}/reject`, { reason }, societyId))
                }
              />
            )}
          </div>
        </Card>
      )}

      {b.status === 'AWAITING_APPROVAL' && (
        <Notice tone="info">
          {t(
            'Waiting for the resident to approve your quotation. You can send a new one to replace it.',
          )}
        </Notice>
      )}
      {b.status === 'CONFIRMED' && (
        <Notice tone="ok">
          {t('The resident approved the price. You can start the work')}
          {b.contact.resident_mobile ? ' and call them to fix a time.' : '.'}
        </Notice>
      )}
      {b.status === 'COMPLETED' && (
        <Notice tone="info">
          {t('You marked this done. Waiting for the resident to confirm it.')}
        </Notice>
      )}
      {b.status === 'DISPUTED' && (
        <Notice tone="warn">
          {t('The resident reported a problem. The society office will decide what happens next')}
          {b.history.at(-1)?.reason ? `: “${b.history.at(-1)?.reason}”` : '.'}
        </Notice>
      )}
      {b.status === 'IN_PROGRESS' && b.history.at(-1)?.from_status === 'DISPUTED' && (
        <Notice tone="warn">
          {t(
            'The office asked you to put this right: “{reason}”. Mark it done again when finished.',
            { reason: b.history.at(-1)?.reason ?? '' },
          )}
        </Notice>
      )}

      {a.can_submit_quotation && (
        <QuotationForm
          key={b.quotations.length}
          societyId={societyId}
          bookingId={b.id}
          revising={revising}
          onDone={finished('Quotation sent')}
        />
      )}

      {a.can_start && (
        <Card className="stack">
          <h2>{t('Ready to begin?')}</h2>
          <div>
            <Button
              disabled={runner.busy}
              onClick={() => runner.run(() => api.post(`${base}/start`, {}, societyId))}
            >
              {runner.busy ? <Spinner /> : 'Start work'}
            </Button>
          </div>
        </Card>
      )}

      {a.can_complete && (
        <CompleteForm
          societyId={societyId}
          bookingId={b.id}
          onDone={finished('Marked as done')}
          priceLine={
            b.approved_total_paise !== null
              ? `Agreed price: ${formatRupees(b.approved_total_paise)}`
              : null
          }
        />
      )}

      <Card className="stack">
        <h2>{t('The job')}</h2>
        <p>{b.description}</p>
        <dl className="kv">
          <dt>{t('Resident')}</dt>
          <dd>
            {b.resident?.name} · {b.resident?.flat}
          </dd>
          {b.contact.resident_mobile ? (
            <>
              <dt>{t('Phone')}</dt>
              <dd>
                <a href={`tel:${b.contact.resident_mobile}`}>{b.contact.resident_mobile}</a>
              </dd>
            </>
          ) : (
            <>
              <dt>{t('Phone')}</dt>
              <dd className="muted">{t('Shown once the resident approves your quotation')}</dd>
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
              <dt>{t('Access')}</dt>
              <dd>{b.access_instructions}</dd>
            </>
          )}
          {b.completion_notes && (
            <>
              <dt>{t('Your notes')}</dt>
              <dd>{b.completion_notes}</dd>
            </>
          )}
          <dt>{t('Requested')}</dt>
          <dd>{formatDateTime(b.created_at)}</dd>
          {b.feedback && (
            <>
              <dt>{t('Rating')}</dt>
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
        {a.can_add_attachments && (
          <details>
            <summary>{t('Add photos')}</summary>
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
          <h2>{t('Your quotations')}</h2>
          <QuotationList quotations={b.quotations} />
        </Card>
      )}

      <Card className="stack">
        <h2>{t('Messages')}</h2>
        <BookingMessages societyId={societyId} booking={b} onSent={() => void detail.reload()} />
      </Card>

      <Card className="stack">
        <h2>{t('Progress')}</h2>
        <Timeline history={b.history} labels={BOOKING_STAFF_STATUS_LABEL} />
      </Card>
    </div>
  );
}

const VALIDITY = [
  { days: 3, label: '3 days' },
  { days: 7, label: '7 days' },
  { days: 14, label: '14 days' },
  { days: 30, label: '30 days' },
];

/** Amounts are typed in rupees and sent as whole paise; the server recomputes the total and checks every figure. */
function QuotationForm({
  societyId,
  bookingId,
  revising,
  onDone,
}: {
  societyId: string;
  bookingId: string;
  revising: boolean;
  onDone: () => void;
}) {
  const t = useT();
  const [labour, setLabour] = useState('');
  const [material, setMaterial] = useState('');
  const [tax, setTax] = useState('');
  const [notes, setNotes] = useState('');
  const [days, setDays] = useState(7);
  const runner = useRunner(onDone);

  const l = parseRupees(labour || '0');
  const m = parseRupees(material || '0');
  const tx = parseRupees(tax || '0');
  const valid = l !== null && m !== null && tx !== null && l + m + tx > 0;
  const total = valid ? l + m + tx : null;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    void runner.run(() =>
      api.post(
        `/service-bookings/${bookingId}/quotations`,
        {
          labour_paise: l,
          material_paise: m,
          tax_paise: t,
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          valid_until: new Date(Date.now() + days * 86_400_000).toISOString(),
        },
        societyId,
      ),
    );
  }

  return (
    <Card>
      <form className="stack" onSubmit={submit} noValidate>
        <h2>{revising ? 'Revise the price' : 'Send a quotation'}</h2>
        {revising ? (
          <p className="muted">
            {t(
              'The resident must approve the new price before work continues. The earlier approved price stays on record.',
            )}
          </p>
        ) : (
          <p className="muted">{t('The resident approves the price before you start.')}</p>
        )}
        <Field label={t('Labour (₹)')}>
          <TextInput
            inputMode="decimal"
            value={labour}
            onChange={(e) => setLabour(e.target.value)}
          />
        </Field>
        <Field label={t('Material (₹)')}>
          <TextInput
            inputMode="decimal"
            value={material}
            onChange={(e) => setMaterial(e.target.value)}
          />
        </Field>
        <Field label={t('Tax (₹)')}>
          <TextInput inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} />
        </Field>
        <p>
          <strong>
            {t('Total: {amount}', { amount: total === null ? '—' : formatRupees(total) })}
          </strong>
        </p>
        <Field label={t('What is included?')} hint={t('(optional)')}>
          <textarea
            className="input"
            rows={3}
            maxLength={1000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        <Field label={t('Price is valid for')}>
          <Select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {VALIDITY.map((v) => (
              <option key={v.days} value={v.days}>
                {t(v.label)}
              </option>
            ))}
          </Select>
        </Field>
        {!valid && (labour || material || tax) && (
          <Notice tone="warn">
            {t(
              'Enter amounts in rupees, with at most two decimals (for example 1250 or 1250.50). The total must be more than zero.',
            )}
          </Notice>
        )}
        {runner.error && <Notice tone="error">{runner.error}</Notice>}
        <Button type="submit" disabled={!valid || runner.busy}>
          {runner.busy ? <Spinner /> : revising ? 'Send revised quotation' : 'Send quotation'}
        </Button>
      </form>
    </Card>
  );
}

function CompleteForm({
  societyId,
  bookingId,
  priceLine,
  onDone,
}: {
  societyId: string;
  bookingId: string;
  priceLine: string | null;
  onDone: () => void;
}) {
  const t = useT();
  const uploads = useUploads(societyId);
  const [notes, setNotes] = useState('');
  const runner = useRunner(onDone);
  return (
    <Card className="stack">
      <h2>{t('Finished the work?')}</h2>
      {priceLine && <p className="muted">{priceLine}</p>}
      <Field label={t('What was done?')}>
        <textarea
          className="input"
          rows={3}
          maxLength={2000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
      <div>
        <strong>{t('Photos of the finished work')}</strong>
        <UploadPicker uploads={uploads} />
      </div>
      {runner.error && <Notice tone="error">{runner.error}</Notice>}
      <Button
        disabled={runner.busy || uploads.busy || notes.trim().length < 5}
        onClick={() =>
          runner.run(() =>
            api.post(
              `/service-bookings/${bookingId}/complete`,
              {
                completion_notes: notes.trim(),
                ...(uploads.ids.length ? { attachment_ids: uploads.ids } : {}),
              },
              societyId,
            ),
          )
        }
      >
        {runner.busy ? <Spinner /> : uploads.busy ? 'Uploading…' : 'Mark as done'}
      </Button>
    </Card>
  );
}
