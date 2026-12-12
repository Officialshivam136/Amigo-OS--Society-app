'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import {
  BOOKING_STAFF_STATUS_LABEL,
  BOOKING_STATUS_LABEL,
  formatRupees,
  type BookingStatus,
} from '@amigo/shared';
import { Badge, Button, Field, Notice, Spinner } from '@amigo/ui';
import { ApiError, api } from './client';
import { formatDateTime } from './complaints';
import { useT } from './i18n';

// Shapes of the home-service API responses, shared by the resident, admin and provider apps.

export interface ServiceCategory {
  id: string;
  name: string;
  is_active: boolean;
}

export interface ProviderCard {
  id: string;
  business_name: string;
  coverage_note: string | null;
  is_available: boolean;
  availability_note: string | null;
  categories: { id: string; name: string }[];
  jobs_completed: number;
  jobs_open: number;
  rating_average: number | null;
  rating_count: number;
}

export interface AdminProvider extends ProviderCard {
  contact_name: string;
  mobile: string;
  membership_status: string;
  verification_status: 'PENDING' | 'VERIFIED' | 'REJECTED';
  verification_note: string | null;
  verified_at: string | null;
  active_status: 'ACTIVE' | 'INACTIVE';
  recent_jobs?: {
    id: string;
    booking_number: string;
    status: BookingStatus;
    category: string;
    rating: number | null;
    created_at: string;
  }[];
}

export interface ProviderSelf {
  id: string;
  business_name: string;
  contact_name: string;
  coverage_note: string | null;
  categories: { id: string; name: string }[];
  verification_status: 'PENDING' | 'VERIFIED' | 'REJECTED';
  verification_note: string | null;
  active_status: 'ACTIVE' | 'INACTIVE';
  is_available: boolean;
  availability_note: string | null;
  jobs_completed: number;
  jobs_open: number;
  rating_average: number | null;
  rating_count: number;
}

export interface BookingListItem {
  id: string;
  booking_number: string;
  status: BookingStatus;
  status_label: string;
  category: string;
  category_id: string;
  summary: string;
  created_at: string;
  preferred_date: string | null;
  approved_total_paise: number | null;
  provider: { id: string; business_name: string; contact_name: string } | null;
  /** Null for the resident themself. */
  resident: { name: string | null; flat: string | null } | null;
}

export interface QuotationView {
  id: string;
  version: number;
  labour_paise: number;
  material_paise: number;
  tax_paise: number;
  total_paise: number;
  notes: string | null;
  valid_until: string;
  status: 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'SUPERSEDED';
  expired: boolean;
  is_current: boolean;
  created_at: string;
}

export interface BookingDetail extends BookingListItem {
  description: string;
  preferred_window: string | null;
  access_instructions: string | null;
  completion_notes: string | null;
  completed_at: string | null;
  closed_at: string | null;
  approved_quotation_id: string | null;
  feedback: { rating: number; comment: string | null; at: string } | null;
  contact: { resident_mobile: string | null; provider_mobile: string | null };
  quotations: QuotationView[];
  attachments: {
    id: string;
    file_name: string;
    content_type: string;
    size_bytes: number;
    kind: 'image' | 'video';
    by: string;
    created_at: string;
  }[];
  messages: { id: string; body: string; author: string; mine: boolean; created_at: string }[];
  history: {
    id: string;
    from_status: BookingStatus | null;
    to_status: BookingStatus;
    reason: string | null;
    by: string;
    created_at: string;
  }[];
  allowed: {
    can_assign: boolean;
    can_accept: boolean;
    can_reject: boolean;
    can_submit_quotation: boolean;
    can_approve_quotation: boolean;
    can_reject_quotation: boolean;
    can_start: boolean;
    can_complete: boolean;
    can_close: boolean;
    can_dispute: boolean;
    can_resolve_dispute: boolean;
    can_cancel: boolean;
    can_rate: boolean;
    can_message: boolean;
    can_add_attachments: boolean;
  };
}

// ───────────────────────── helpers ─────────────────────────

const TONE: Partial<Record<BookingStatus, 'ok' | 'warn' | 'bad'>> = {
  REQUESTED: 'warn',
  AWAITING_APPROVAL: 'warn',
  COMPLETED: 'warn',
  DISPUTED: 'bad',
  CANCELLED: 'bad',
  CLOSED: 'ok',
};

/**
 * `staff` picks the neutral wording used by the provider and the office. `provider` adds the one
 * status that reads differently to the provider themselves: a job waiting for their answer.
 */
export function BookingStatusBadge({
  status,
  staff = false,
  provider = false,
}: {
  status: BookingStatus;
  staff?: boolean;
  provider?: boolean;
}) {
  const t = useT();
  if (provider && status === 'ASSIGNED')
    return <Badge tone="warn">{t('New job, please reply')}</Badge>;
  const labels = staff || provider ? BOOKING_STAFF_STATUS_LABEL : BOOKING_STATUS_LABEL;
  return <Badge tone={TONE[status]}>{t(labels[status])}</Badge>;
}

export const bookingStatusLabels = (staff: boolean) =>
  staff ? BOOKING_STAFF_STATUS_LABEL : BOOKING_STATUS_LABEL;

/** Where a booking's files are served: only through the booking, after the same access check. */
export const bookingFileUrl = (bookingId: string) => (attachmentId: string) =>
  `/service-bookings/${bookingId}/attachments/${attachmentId}/url`;

/**
 * Turns what a person typed ("1250", "1,250.50") into whole paise, or null if it is not a plain rupee amount.
 * Works on the text, never on floating-point numbers, so ₹0.10 + ₹0.20 style drift cannot happen.
 */
export function parseRupees(text: string): number | null {
  const t = text.trim().replace(/,/g, '');
  const m = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
}

export function Stars({ value }: { value: number | null }) {
  const t = useT();
  if (value === null) return <span className="muted">{t('No ratings yet')}</span>;
  return (
    <span aria-label={`${value} out of 5`}>
      {'★'.repeat(Math.round(value))}
      {'☆'.repeat(5 - Math.round(value))} <span className="muted">{value}</span>
    </span>
  );
}

export function RatingPicker({
  value,
  onChange,
}: {
  value: number;
  onChange: (n: number) => void;
}) {
  const t = useT();
  return (
    <div className="priority-group" role="group" aria-label={t('Rating')}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" aria-pressed={value === n} onClick={() => onChange(n)}>
          {n} ★
        </button>
      ))}
    </div>
  );
}

// ───────────────────────── quotations ─────────────────────────

const Q_STATUS: Record<QuotationView['status'], string> = {
  SUBMITTED: 'Waiting for decision',
  APPROVED: 'Approved',
  REJECTED: 'Declined',
  SUPERSEDED: 'Replaced by a newer quotation',
};

/** Every quotation ever sent for this job, newest first. The approved one is marked. Amounts are exact. */
export function QuotationList({ quotations }: { quotations: QuotationView[] }) {
  const t = useT();
  if (!quotations.length) return <p className="muted">{t('No quotation yet.')}</p>;
  return (
    <ul className="list" aria-label={t('Quotations')}>
      {[...quotations].reverse().map((q) => (
        <li key={q.id} className="list-item static">
          <div className="row between">
            <strong>
              {t('Quotation {n}', { n: q.version })} · {formatRupees(q.total_paise)}
            </strong>
            <Badge tone={q.status === 'APPROVED' ? 'ok' : q.status === 'REJECTED' ? 'bad' : 'warn'}>
              {q.is_current ? t('Approved price') : t(Q_STATUS[q.status])}
            </Badge>
          </div>
          <dl className="kv">
            <dt>{t('Labour')}</dt>
            <dd>{formatRupees(q.labour_paise)}</dd>
            <dt>{t('Material')}</dt>
            <dd>{formatRupees(q.material_paise)}</dd>
            <dt>{t('Tax')}</dt>
            <dd>{formatRupees(q.tax_paise)}</dd>
            <dt>{t('Total')}</dt>
            <dd>
              <strong>{formatRupees(q.total_paise)}</strong>
            </dd>
            {q.status === 'SUBMITTED' && (
              <>
                <dt>{t('Valid until')}</dt>
                <dd>
                  {formatDateTime(q.valid_until)}
                  {q.expired ? ' (expired)' : ''}
                </dd>
              </>
            )}
          </dl>
          {q.notes && <p className="muted">{q.notes}</p>}
        </li>
      ))}
    </ul>
  );
}

// ───────────────────────── actions ─────────────────────────

/** A button that asks for a short written reason before doing something that needs one. */
export function ReasonAction({
  label,
  prompt,
  confirmLabel,
  optional = false,
  danger = false,
  run,
  children,
}: {
  label: string;
  prompt: string;
  confirmLabel: string;
  optional?: boolean;
  danger?: boolean;
  run: (reason: string) => Promise<unknown>;
  children?: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await run(reason.trim());
      setOpen(false);
      setReason('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button variant={danger ? 'secondary' : 'secondary'} onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  }
  return (
    <form className="stack" onSubmit={go}>
      <Field label={prompt}>
        <textarea
          className="input"
          rows={3}
          maxLength={1000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
      {children}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="row">
        <Button type="submit" disabled={busy || (!optional && reason.trim().length < 3)}>
          {busy ? <Spinner /> : confirmLabel}
        </Button>
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
          {t('Not now')}
        </Button>
      </div>
    </form>
  );
}

/** Runs one action and reports failure in place. Reloads the booking afterwards. */
export function useRunner(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
      onDone(); // the booking may have changed under us: show the current state
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run, clear: () => setError(null) };
}

// ───────────────────────── messages ─────────────────────────

/** Questions and answers between the resident, the provider and the office. */
export function BookingMessages({
  societyId,
  booking,
  onSent,
}: {
  societyId: string;
  booking: BookingDetail;
  onSent: () => void;
}) {
  const t = useT();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/service-bookings/${booking.id}/messages`, { body: body.trim() }, societyId);
      setBody('');
      onSent();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      {booking.messages.length === 0 ? (
        <p className="muted">{t('No messages yet.')}</p>
      ) : (
        <ul className="comments" aria-label={t('Messages')}>
          {booking.messages.map((m) => (
            <li key={m.id} className={m.mine ? 'mine' : undefined}>
              <div className="muted">
                <strong>{m.author}</strong> · {formatDateTime(m.created_at)}
              </div>
              <div>{m.body}</div>
            </li>
          ))}
        </ul>
      )}
      {booking.allowed.can_message && (
        <form className="stack" onSubmit={send}>
          <textarea
            className="input"
            rows={2}
            maxLength={1000}
            aria-label={t('Message')}
            placeholder={t('Ask a question or add a detail')}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" small disabled={!body.trim() || busy}>
            {busy ? <Spinner /> : 'Send'}
          </Button>
        </form>
      )}
    </div>
  );
}

/** One line for list rows. */
export function bookingMeta(b: BookingListItem): string {
  const when = formatDateTime(b.created_at);
  return `${b.booking_number} · ${when}`;
}
