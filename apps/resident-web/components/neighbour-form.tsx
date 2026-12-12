'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CONFIDENTIALITY_EXPLAINER,
  NEIGHBOUR_CATEGORY_LABEL,
  type Confidentiality,
  type NeighbourCategory,
} from '@amigo/shared';
import { Button, Card, Field, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { SuccessMark } from '@amigo/web-core/graphics';
import { ApiError, api } from '@amigo/web-core/client';
import { UploadPicker, useActiveMembership, useUploads } from '@amigo/web-core/complaints';
import { useT } from '@amigo/web-core/i18n';

interface Created {
  id: string;
  case_number: string;
}
interface FlatOption {
  id: string;
  label: string;
}

export function NeighbourForm() {
  const t = useT();
  const router = useRouter();
  const { me, societyId } = useActiveMembership(['RESIDENT']);
  const uploads = useUploads(societyId);
  const [category, setCategory] = useState<NeighbourCategory | ''>('');
  const [description, setDescription] = useState('');
  const [note, setNote] = useState('');
  const [flatQuery, setFlatQuery] = useState('');
  const [flats, setFlats] = useState<FlatOption[]>([]);
  const [flatId, setFlatId] = useState('');
  const [mode, setMode] = useState<Confidentiality>('CONFIDENTIAL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Created | null>(null);
  // One key per form fill: a retry after a dropped connection returns the same case.
  const idemKey = useRef<string>(crypto.randomUUID());

  // Search flats as the person types (labels only).
  useEffect(() => {
    if (!societyId || flatQuery.trim().length < 1) {
      setFlats([]);
      return;
    }
    const t = setTimeout(() => {
      api
        .get<FlatOption[]>(
          `/neighbour-complaints/flat-options?q=${encodeURIComponent(flatQuery.trim())}`,
          societyId,
        )
        .then(setFlats)
        .catch(() => setFlats([]));
    }, 250);
    return () => clearTimeout(t);
  }, [flatQuery, societyId]);

  if (me.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  if (!societyId) {
    return (
      <div className="page stack">
        <h1>{t('Neighbour complaint')}</h1>
        <Notice tone="info">
          {t(
            'You can raise a private concern once your society office approves your request to join.',
          )}
        </Notice>
        <Link className="btn secondary block" href="/">
          {t('Back')}
        </Link>
      </div>
    );
  }

  const valid = !!category && description.trim().length >= 10 && !uploads.busy;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      setDone(
        await api.post<Created>(
          '/neighbour-complaints',
          {
            category,
            description: description.trim(),
            confidentiality: mode,
            ...(flatId ? { subject_flat_id: flatId } : {}),
            ...(note.trim() ? { location_note: note.trim() } : {}),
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
          : 'Could not send your complaint. Please check your connection and try again.',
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
          <strong>{t('Your private complaint was received.')}</strong>
          <div>{t('Reference: {number}', { number: done.case_number })}</div>
          <div>{t('An authorised case handler will review it. You will get an update here.')}</div>
        </Notice>
        <Button block onClick={() => router.push(`/neighbour/${done.id}`)}>
          {t('View my case')}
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
        <h1>{t('Neighbour complaint')}</h1>
        <p className="muted">
          {t('For concerns about a neighbour that you want handled privately.')}
        </p>
      </div>

      <Card className="stack">
        <h2>{t('Who can see this?')}</h2>
        <div className="priority-group" role="group" aria-label={t('Privacy')}>
          <button
            type="button"
            aria-pressed={mode === 'CONFIDENTIAL'}
            onClick={() => setMode('CONFIDENTIAL')}
          >
            {t('Confidential')}
          </button>
          <button
            type="button"
            aria-pressed={mode === 'ANONYMOUS'}
            onClick={() => setMode('ANONYMOUS')}
          >
            {t('Anonymous')}
          </button>
        </div>
        <ul>
          {CONFIDENTIALITY_EXPLAINER[mode].map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </Card>

      <Field label={t('What is it about?')}>
        <Select
          value={category}
          onChange={(e) => setCategory(e.target.value as NeighbourCategory)}
          required
        >
          <option value="">{t('Choose one')}</option>
          {Object.entries(NEIGHBOUR_CATEGORY_LABEL).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </Select>
      </Field>

      <Field label={t('Describe what is happening')} hint={t('(what, how often, since when)')}>
        <textarea
          className="input"
          rows={5}
          maxLength={3000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>

      <Field label={t('Which flat is it about?')} hint={t('(optional, search by flat number)')}>
        <TextInput
          value={flatQuery}
          placeholder={t('For example 302')}
          onChange={(e) => {
            setFlatQuery(e.target.value);
            setFlatId('');
          }}
        />
      </Field>
      {flats.length > 0 && !flatId && (
        <Select
          aria-label={t('Matching flats')}
          value={flatId}
          onChange={(e) => setFlatId(e.target.value)}
        >
          <option value="">{t('Choose the flat')}</option>
          {flats.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </Select>
      )}
      {flatId && (
        <p className="muted">
          {t('Flat chosen: {label}.', { label: flats.find((f) => f.id === flatId)?.label ?? '' })}{' '}
          <Button type="button" variant="link" onClick={() => setFlatId('')}>
            {t('Change')}
          </Button>
        </p>
      )}

      <Field label={t('Where exactly?')} hint={t('(optional, e.g. terrace, parking, stairwell)')}>
        <TextInput value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      </Field>

      <Card>
        <h2>{t('Photos or a short video')}</h2>
        <UploadPicker uploads={uploads} />
      </Card>

      {error && <Notice tone="error">{error}</Notice>}
      <div className="sticky-actions">
        <Button block type="submit" disabled={!valid || busy}>
          {busy ? <Spinner /> : uploads.busy ? 'Uploading…' : 'Send privately'}
        </Button>
      </div>
    </form>
  );
}
