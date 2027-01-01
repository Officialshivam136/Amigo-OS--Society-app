'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import {
  PARKING_CATEGORY_LABEL,
  isPlausibleRegistration,
  normalizeRegistration,
  type ParkingCategory,
} from '@amigo/shared';
import { Button, Card, Field, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { SuccessMark } from '@amigo/web-core/graphics';
import { ApiError, api } from '@amigo/web-core/client';
import { UploadPicker, useActiveMembership, useUploads } from '@amigo/web-core/complaints';
import { useT } from '@amigo/web-core/i18n';

interface Created {
  id: string;
  report_number: string;
}

export function ParkingReportForm() {
  const t = useT();
  const router = useRouter();
  const { me, societyId } = useActiveMembership(['RESIDENT']);
  const uploads = useUploads(societyId);
  const [category, setCategory] = useState<ParkingCategory | ''>('');
  const [location, setLocation] = useState('');
  const [plate, setPlate] = useState('');
  const [description, setDescription] = useState('');
  const [phone, setPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Created | null>(null);
  // One key per form fill: a retry after a dropped connection returns the same report.
  const idemKey = useRef<string>(crypto.randomUUID());

  if (me.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  if (!societyId) {
    return (
      <div className="page stack">
        <h1>{t('Report a parking issue')}</h1>
        <Notice tone="info">
          {t(
            'You can report parking issues once your society office approves your request to join.',
          )}
        </Notice>
        <Link className="btn secondary block" href="/">
          {t('Back')}
        </Link>
      </div>
    );
  }

  const plateNorm = normalizeRegistration(plate);
  const plateOk = !plateNorm || isPlausibleRegistration(plateNorm);
  const valid =
    !!category &&
    location.trim().length >= 3 &&
    description.trim().length >= 5 &&
    plateOk &&
    !uploads.busy;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      setDone(
        await api.post<Created>(
          '/parking-reports',
          {
            category,
            location: location.trim(),
            description: description.trim(),
            ...(plateNorm ? { vehicle_registration: plateNorm } : {}),
            contact_preference: phone ? 'PHONE_CALL' : 'IN_APP',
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
          <strong>{t('Your parking report was sent.')}</strong>
          <div>{t('Reference: {number}', { number: done.report_number })}</div>
          <div>{t('Your society office will review it and you will get an update here.')}</div>
        </Notice>
        <Button block onClick={() => router.push(`/parking/${done.id}`)}>
          {t('View my report')}
        </Button>
        <Link className="btn secondary block" href="/parking">
          {t('Back to parking')}
        </Link>
      </div>
    );
  }

  return (
    <form className="page stack" onSubmit={submit} noValidate>
      <div>
        <h1>{t('Report a parking issue')}</h1>
        <p className="muted">
          {t('A photo of the vehicle and its number plate helps security a lot.')}
        </p>
      </div>

      <Field label={t('What is the problem?')}>
        <Select
          value={category}
          onChange={(e) => setCategory(e.target.value as ParkingCategory)}
          required
        >
          <option value="">{t('Choose one')}</option>
          {Object.entries(PARKING_CATEGORY_LABEL).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </Select>
      </Field>

      <Field label={t('Where is it?')} hint={t('(for example: Tower B, near the gate)')}>
        <TextInput value={location} maxLength={200} onChange={(e) => setLocation(e.target.value)} />
      </Field>

      <Field label={t('Vehicle number')} hint={t('(if you know it)')}>
        <TextInput
          value={plate}
          maxLength={20}
          autoCapitalize="characters"
          onChange={(e) => setPlate(e.target.value.toUpperCase())}
        />
      </Field>
      {!plateOk && (
        <Notice tone="warn">
          {t(
            'That does not look like a vehicle number. It should be like MH12AB1234, or leave it empty.',
          )}
        </Notice>
      )}

      <Field label={t('Describe what happened')}>
        <textarea
          className="input"
          rows={4}
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>

      <label className="check">
        <input type="checkbox" checked={phone} onChange={(e) => setPhone(e.target.checked)} />{' '}
        {t('You may phone me about this')}
      </label>

      <Card>
        <h2>{t('Photos')}</h2>
        <UploadPicker uploads={uploads} />
      </Card>

      {error && <Notice tone="error">{error}</Notice>}
      <div className="sticky-actions">
        <Button block type="submit" disabled={!valid || busy}>
          {busy ? <Spinner /> : uploads.busy ? 'Uploading photos…' : 'Send report'}
        </Button>
      </div>
    </form>
  );
}
