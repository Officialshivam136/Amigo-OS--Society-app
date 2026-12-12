'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button, Card, Field, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api, storeSociety, useMe } from '@amigo/web-core/client';
import { useT } from '@amigo/web-core/i18n';

interface Preview {
  society: { id: string; name: string; city: string | null };
  role: string;
  flat: { id: string; flat_number: string; building: { name: string } } | null;
  buildings:
    | {
        id: string;
        name: string;
        flats: { id: string; flat_number: string; floor_number: number }[];
      }[]
    | null;
  existing_membership_status: string | null;
}

const RELATIONSHIPS = [
  ['OWNER', 'I own this flat'],
  ['TENANT', 'I rent this flat'],
  ['FAMILY_MEMBER', 'I am a family member'],
] as const;

export function JoinFlow() {
  const t = useT();
  const router = useRouter();
  const me = useMe();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [buildingId, setBuildingId] = useState('');
  const [flatId, setFlatId] = useState('');
  const [relationship, setRelationship] = useState<string>('OWNER');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = (err: unknown) =>
    setError(
      err instanceof ApiError && err.code === 'RATE_LIMITED'
        ? 'Too many attempts. Please wait a few minutes and try again.'
        : err instanceof ApiError
          ? err.message
          : 'Something went wrong.',
    );

  async function check(e: FormEvent) {
    e.preventDefault();
    if (code.trim().length < 4 || busy) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await api.post<Preview>('/invitations/validate', { code }));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/societies/${preview.society.id}/memberships`, {
        code,
        ...(preview.buildings ? { flat_id: flatId } : {}),
        ...(preview.role === 'RESIDENT' ? { relationship } : {}),
        name: name.trim() || me.data?.user.name || undefined,
      });
      storeSociety(preview.society.id);
      router.replace('/');
      router.refresh();
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }

  const building = preview?.buildings?.find((b) => b.id === buildingId);
  const needsName = !me.data?.user.name;
  const canSubmit =
    !!preview && (!preview.buildings || !!flatId) && (!needsName || name.trim().length >= 2);
  const already = preview?.existing_membership_status;

  return (
    <div className="page stack">
      <div>
        <h1>{t('Join your society')}</h1>
        <p className="muted">
          {t('Enter the code from your society office. They will approve your request.')}
        </p>
      </div>

      {!preview ? (
        <Card>
          <form className="stack" onSubmit={check} noValidate>
            <Field label={t('Invitation code')}>
              <TextInput
                className="input code"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder={t('ABCD-2345')}
                autoCapitalize="characters"
                autoComplete="off"
                maxLength={20}
                autoFocus
              />
            </Field>
            {error && <Notice tone="error">{error}</Notice>}
            <Button block type="submit" disabled={code.trim().length < 4 || busy}>
              {busy ? <Spinner /> : 'Continue'}
            </Button>
          </form>
        </Card>
      ) : already === 'ACTIVE' || already === 'PENDING' ? (
        <Card className="stack">
          <h2>{preview.society.name}</h2>
          <Notice tone="info">
            {already === 'ACTIVE'
              ? 'You are already a member of this society.'
              : 'You have already applied. We are waiting for the society office to approve you.'}
          </Notice>
          <Link className="btn block" href="/">
            {t('Go to home')}
          </Link>
        </Card>
      ) : (
        <Card>
          <form className="stack" onSubmit={submit} noValidate>
            <div>
              <h2>{preview.society.name}</h2>
              {preview.society.city && <p className="muted">{preview.society.city}</p>}
            </div>

            {needsName && (
              <Field label={t('Your name')}>
                <TextInput
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  maxLength={80}
                />
              </Field>
            )}

            {preview.flat && (
              <Notice tone="info">
                {t('This invitation is for {building}, flat {flat}.', {
                  building: preview.flat.building.name,
                  flat: preview.flat.flat_number,
                })}
              </Notice>
            )}

            {preview.buildings && (
              <>
                <Field label={t('Tower / building')}>
                  <Select
                    value={buildingId}
                    onChange={(e) => {
                      setBuildingId(e.target.value);
                      setFlatId('');
                    }}
                  >
                    <option value="">{t('Select')}</option>
                    {preview.buildings.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('Flat number')}>
                  <Select
                    value={flatId}
                    onChange={(e) => setFlatId(e.target.value)}
                    disabled={!building}
                  >
                    <option value="">{t('Select')}</option>
                    {building?.flats.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.flat_number}
                      </option>
                    ))}
                  </Select>
                </Field>
              </>
            )}

            {preview.role === 'RESIDENT' && (
              <Field label={t('Your relationship to the flat')}>
                <Select value={relationship} onChange={(e) => setRelationship(e.target.value)}>
                  {RELATIONSHIPS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
            )}

            {error && <Notice tone="error">{error}</Notice>}
            <Button block type="submit" disabled={!canSubmit || busy}>
              {busy ? <Spinner /> : 'Send request'}
            </Button>
            <Button
              block
              type="button"
              variant="secondary"
              onClick={() => {
                setPreview(null);
                setError(null);
              }}
            >
              {t('Use a different code')}
            </Button>
          </form>
        </Card>
      )}
      <Link className="muted" href="/">
        {t('Back')}
      </Link>
    </div>
  );
}
