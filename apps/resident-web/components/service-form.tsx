'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { TIME_WINDOWS } from '@amigo/shared';
import { Button, Card, Field, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { SuccessMark } from '@amigo/web-core/graphics';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import { UploadPicker, useActiveMembership, useUploads } from '@amigo/web-core/complaints';
import { Stars, type ProviderCard, type ServiceCategory } from '@amigo/web-core/services';
import { useT } from '@amigo/web-core/i18n';

interface Created {
  id: string;
  booking_number: string;
}

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function ServiceForm({ initialCategory }: { initialCategory: string }) {
  const t = useT();
  const router = useRouter();
  const { me, societyId } = useActiveMembership(['RESIDENT']);
  const uploads = useUploads(societyId);
  const categories = useApi(
    () =>
      societyId
        ? api.get<ServiceCategory[]>('/services/categories', societyId)
        : Promise.resolve([] as ServiceCategory[]),
    [societyId],
  );
  const [categoryId, setCategoryId] = useState(initialCategory);
  const [description, setDescription] = useState('');
  const [date, setDate] = useState('');
  const [window, setWindow] = useState('');
  const [access, setAccess] = useState('');
  const [providerId, setProviderId] = useState('');
  const [providers, setProviders] = useState<ProviderCard[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Created | null>(null);
  const idemKey = useRef<string>(crypto.randomUUID());

  // Approved providers for the chosen trade.
  useEffect(() => {
    setProviderId('');
    if (!societyId || !categoryId) {
      setProviders([]);
      return;
    }
    api
      .get<ProviderCard[]>(`/services/providers?category_id=${categoryId}`, societyId)
      .then(setProviders)
      .catch(() => setProviders([]));
  }, [societyId, categoryId]);

  if (me.loading || categories.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  if (!societyId) {
    return (
      <div className="page stack">
        <h1>{t('Book a service')}</h1>
        <Notice tone="info">
          {t('You can book a service once your society office approves your request to join.')}
        </Notice>
        <Link className="btn secondary block" href="/">
          {t('Back')}
        </Link>
      </div>
    );
  }

  const valid = !!categoryId && description.trim().length >= 10 && !uploads.busy;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      setDone(
        await api.post<Created>(
          '/service-bookings',
          {
            category_id: categoryId,
            description: description.trim(),
            ...(date ? { preferred_date: date } : {}),
            ...(window ? { preferred_window: window } : {}),
            ...(access.trim() ? { access_instructions: access.trim() } : {}),
            ...(providerId ? { provider_id: providerId } : {}),
            ...(uploads.ids.length ? { attachment_ids: uploads.ids } : {}),
          },
          societyId,
          { 'idempotency-key': idemKey.current },
        ),
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not send your request. Please check your connection and try again.',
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
          <strong>{t('Your request was sent.')}</strong>
          <div>{t('Reference: {number}', { number: done.booking_number })}</div>
          <div>
            {providerId
              ? 'The provider will confirm and send you a quotation to approve.'
              : 'The society office will choose an approved provider for you.'}
          </div>
        </Notice>
        <Button block onClick={() => router.push(`/services/${done.id}`)}>
          {t('View my booking')}
        </Button>
        <Link className="btn secondary block" href="/services">
          {t('Back to services')}
        </Link>
      </div>
    );
  }

  return (
    <form className="page stack" onSubmit={submit} noValidate>
      <div>
        <h1>{t('Book a service')}</h1>
        <p className="muted">
          {t('You will see the price in a quotation and approve it before any work starts.')}
        </p>
      </div>

      <Field label={t('What kind of service?')}>
        <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
          <option value="">{t('Choose one')}</option>
          {(categories.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>

      <Field label={t('What needs doing?')} hint={t('(describe the problem)')}>
        <textarea
          className="input"
          rows={4}
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>

      <div className="row">
        <Field label={t('Preferred date')} hint={t('(optional)')}>
          <TextInput
            type="date"
            min={todayLocal()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Field label={t('Time')} hint={t('(optional)')}>
          <Select value={window} onChange={(e) => setWindow(e.target.value)}>
            <option value="">{t('Any time')}</option>
            {TIME_WINDOWS.map((w) => (
              <option key={w} value={w}>
                {w.replace('-', ' to ')}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field
        label={t('Anything the provider should know?')}
        hint={t('(optional, e.g. a pet, gate code goes through security)')}
      >
        <TextInput value={access} maxLength={500} onChange={(e) => setAccess(e.target.value)} />
      </Field>

      {categoryId && (
        <Card className="stack">
          <h2>{t('Who should do it?')}</h2>
          <label className="check">
            <input
              type="radio"
              name="provider"
              checked={providerId === ''}
              onChange={() => setProviderId('')}
            />{' '}
            {t('Let the society office choose')}
          </label>
          {providers.map((p) => (
            <label key={p.id} className="check" style={{ opacity: p.is_available ? 1 : 0.6 }}>
              <input
                type="radio"
                name="provider"
                disabled={!p.is_available}
                checked={providerId === p.id}
                onChange={() => setProviderId(p.id)}
              />{' '}
              <strong>{p.business_name}</strong>
              <span className="muted">
                {' '}
                · <Stars value={p.rating_average} />
                {p.rating_count > 0 ? ` (${p.rating_count})` : ''} ·{' '}
                {t('{n} jobs done', { n: p.jobs_completed })}
                {p.coverage_note ? ` · ${p.coverage_note}` : ''}
                {!p.is_available
                  ? ` · not taking jobs${p.availability_note ? `: ${p.availability_note}` : ''}`
                  : ''}
              </span>
            </label>
          ))}
          {providers.length === 0 && (
            <p className="muted">
              {t('No approved providers for this service yet. The office will arrange one.')}
            </p>
          )}
        </Card>
      )}

      <Card>
        <h2>{t('Photos')}</h2>
        <UploadPicker uploads={uploads} />
      </Card>

      {error && <Notice tone="error">{error}</Notice>}
      <div className="sticky-actions">
        <Button block type="submit" disabled={!valid || busy}>
          {busy ? <Spinner /> : uploads.busy ? 'Uploading…' : 'Send request'}
        </Button>
      </div>
    </form>
  );
}
