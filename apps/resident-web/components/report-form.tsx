'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { EMERGENCY_NOTICE, type ComplaintPriority } from '@amigo/shared';
import { Button, Card, Field, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { SuccessMark } from '@amigo/web-core/graphics';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import {
  LOCATION_LABEL,
  UploadPicker,
  useActiveMembership,
  useUploads,
} from '@amigo/web-core/complaints';
import { useT } from '@amigo/web-core/i18n';

const PRIORITIES: { value: ComplaintPriority; label: string }[] = [
  { value: 'NORMAL', label: 'Normal' },
  { value: 'HIGH', label: 'High' },
  { value: 'URGENT', label: 'Urgent' },
];

interface Category {
  id: string;
  name: string;
}
interface Created {
  id: string;
  complaint_number: string;
  emergency_notice?: string;
}

export function ReportForm() {
  const t = useT();
  const router = useRouter();
  const { me, societyId, current } = useActiveMembership(['RESIDENT']);
  const categories = useApi(
    () =>
      societyId ? api.get<Category[]>('/complaint-categories', societyId) : Promise.resolve([]),
    [societyId],
  );
  const uploads = useUploads(societyId);

  const hasFlat = !!current?.membership.flat;
  const [categoryId, setCategoryId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState<string>('');
  const [locationRef, setLocationRef] = useState('');
  const [priority, setPriority] = useState<ComplaintPriority>('NORMAL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Created | null>(null);
  // One key per form fill: if the network drops after the server saved it, retrying returns the same complaint.
  const idemKey = useRef<string>(crypto.randomUUID());

  if (me.loading || categories.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  if (me.error)
    return (
      <div className="page">
        <Notice tone="error">{me.error.message}</Notice>
      </div>
    );
  if (!societyId) {
    return (
      <div className="page stack">
        <h1>{t('Report a problem')}</h1>
        <Notice tone="info">
          {t('You can report problems once your society office approves your request to join.')}
        </Notice>
        <Link className="btn secondary block" href="/">
          {t('Back')}
        </Link>
      </div>
    );
  }

  const locationValue = location || (hasFlat ? 'INSIDE_FLAT' : 'COMMON_AREA');
  const titleTooShort = title.trim().length < 3;
  const descriptionTooShort = description.trim().length < 5;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || uploads.busy) return;
    const issue = !categoryId
      ? { field: 'report-category', message: 'Choose a category before sending your report.' }
      : titleTooShort
        ? { field: 'report-title', message: 'Enter a title with at least 3 characters.' }
        : descriptionTooShort
          ? {
              field: 'report-description',
              message: 'Describe the problem in at least 5 characters.',
            }
          : null;
    if (issue) {
      setError(t(issue.message));
      const field = e.currentTarget.querySelector<HTMLElement>(`#${issue.field}`);
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: 'center' });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.post<Created>(
        '/complaints',
        {
          category_id: categoryId,
          title: title.trim(),
          description: description.trim(),
          location_type: locationValue,
          ...(locationRef.trim() ? { location_reference: locationRef.trim() } : {}),
          priority,
          ...(uploads.ids.length ? { attachment_ids: uploads.ids } : {}),
        },
        societyId,
        { 'idempotency-key': idemKey.current },
      );
      setDone(created);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not send your report. Please check your connection and try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="page stack">
        <SuccessMark />
        <Notice tone="ok">
          <strong>{t('Your report was sent.')}</strong>
          <div>{t('Reference: {number}', { number: done.complaint_number })}</div>
          <div>{t('Your society office will review it and you will get an update here.')}</div>
        </Notice>
        {done.emergency_notice && <Notice tone="warn">{done.emergency_notice}</Notice>}
        <Button block onClick={() => router.push(`/requests/${done.id}`)}>
          {t('View my request')}
        </Button>
        <Link className="btn secondary block" href="/">
          {t('Back to home')}
        </Link>
      </div>
    );
  }

  return (
    <form className="page stack" onSubmit={submit} noValidate>
      <div>
        <h1>{t('Report a problem')}</h1>
        <p className="muted">{t('Tell us what is wrong. Photos help a lot.')}</p>
      </div>

      <Field label={t('What kind of problem is it?')}>
        <Select
          id="report-category"
          value={categoryId}
          onChange={(e) => {
            setCategoryId(e.target.value);
            setError(null);
          }}
          aria-invalid={!!error && !categoryId}
          required
        >
          <option value="">{t('Choose a category')}</option>
          {(categories.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>

      <Field label={t('Short title')} hint={t('(for example: Water leaking from ceiling)')}>
        <TextInput
          id="report-title"
          value={title}
          minLength={3}
          maxLength={120}
          required
          aria-describedby="report-title-hint"
          aria-invalid={!!error && titleTooShort}
          onChange={(e) => {
            setTitle(e.target.value);
            setError(null);
          }}
        />
        <span className="hint" id="report-title-hint">
          {t('At least 3 characters.')}
        </span>
      </Field>

      <Field label={t('Describe the problem')}>
        <textarea
          id="report-description"
          className="input"
          rows={4}
          minLength={5}
          maxLength={2000}
          required
          aria-describedby="report-description-hint"
          aria-invalid={!!error && descriptionTooShort}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            setError(null);
          }}
        />
        <span className="hint" id="report-description-hint">
          {t('At least 5 characters.')}
        </span>
      </Field>

      <Field label={t('Where is it?')}>
        <Select value={locationValue} onChange={(e) => setLocation(e.target.value)}>
          {Object.entries(LOCATION_LABEL)
            .filter(([k]) => k !== 'INSIDE_FLAT' || hasFlat)
            .map(([k, label]) => (
              <option key={k} value={k}>
                {t(label)}
              </option>
            ))}
        </Select>
      </Field>

      {locationValue !== 'INSIDE_FLAT' && (
        <Field label={t('Which place exactly?')} hint={t('(optional, e.g. Tower B lift 2)')}>
          <TextInput
            value={locationRef}
            maxLength={120}
            onChange={(e) => setLocationRef(e.target.value)}
          />
        </Field>
      )}

      <div>
        <div className="field" style={{ fontWeight: 600, fontSize: '0.9rem' }}>
          {t('How urgent is it?')}
        </div>
        <div className="priority-group" role="group" aria-label={t('Urgency')}>
          {PRIORITIES.map((p) => (
            <button
              key={p.value}
              type="button"
              className={p.value === 'URGENT' ? 'urgent' : ''}
              aria-pressed={priority === p.value}
              onClick={() => setPriority(p.value)}
            >
              {t(p.label)}
            </button>
          ))}
        </div>
      </div>
      {priority === 'URGENT' && <Notice tone="warn">{EMERGENCY_NOTICE}</Notice>}

      <Card>
        <h2>{t('Photos or a short video')}</h2>
        <UploadPicker uploads={uploads} />
      </Card>

      {error && <Notice tone="error">{error}</Notice>}
      <div className="sticky-actions">
        <Button block type="submit" disabled={busy || uploads.busy}>
          {busy ? <Spinner /> : uploads.busy ? t('Uploading photos…') : t('Send report')}
        </Button>
      </div>
    </form>
  );
}
