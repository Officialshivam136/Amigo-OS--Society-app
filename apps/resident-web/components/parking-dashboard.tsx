'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { VEHICLE_TYPE_LABEL, normalizeRegistration, type VehicleType } from '@amigo/shared';
import { Badge, Button, Card, Field, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import { formatDateTime, useActiveMembership } from '@amigo/web-core/complaints';
import {
  ParkingStatusBadge,
  type ParkingReportListItem,
  type SlotItem,
  type VehicleItem,
} from '@amigo/web-core/parking';
import { useT } from '@amigo/web-core/i18n';

const TABS = [
  { key: 'open', label: 'Open' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'closed', label: 'Closed' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export function ParkingDashboard() {
  const t = useT();
  const { me, societyId, current } = useActiveMembership(['RESIDENT']);

  if (me.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  if (!societyId) {
    return (
      <div className="page stack">
        <h1>{t('Parking')}</h1>
        <Notice tone="info">
          {t('Parking is available once your society office approves your request to join.')}
        </Notice>
      </div>
    );
  }
  const hasFlat = !!current?.membership.flat;
  return (
    <div className="page stack">
      <div className="row between">
        <h1>{t('Parking')}</h1>
        <Link className="btn small" href="/parking/report">
          {t('Report an issue')}
        </Link>
      </div>
      <Slots societyId={societyId} />
      <Vehicles societyId={societyId} canAdd={hasFlat} />
      <Reports societyId={societyId} />
    </div>
  );
}

function Slots({ societyId }: { societyId: string }) {
  const t = useT();
  const slots = useApi(() => api.get<SlotItem[]>('/parking-slots/my', societyId), [societyId]);
  if (slots.loading) return <Spinner />;
  if (slots.error) return <Notice tone="error">{slots.error.message}</Notice>;
  const items = slots.data ?? [];
  return (
    <Card className="stack">
      <h2>{t('My parking slots')}</h2>
      {items.length === 0 ? (
        <p className="muted">
          {t('No slot has been allocated to your flat yet. Your society office does this.')}
        </p>
      ) : (
        <ul className="list">
          {items.map((s) => (
            <li key={s.id} className="row between">
              <strong>{s.label}</strong>
              <span className="muted">
                {s.vehicle ? s.vehicle.registration_number : t('No vehicle assigned')}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Vehicles({ societyId, canAdd }: { societyId: string; canAdd: boolean }) {
  const t = useT();
  const list = useApi(
    () => api.get<VehicleItem[]>('/vehicles?status=ACTIVE&limit=50', societyId),
    [societyId],
  );
  const [adding, setAdding] = useState(false);
  const [reg, setReg] = useState('');
  const [type, setType] = useState<VehicleType>('CAR');
  const [model, setModel] = useState('');
  const [colour, setColour] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(
        '/vehicles',
        {
          registration_number: reg,
          vehicle_type: type,
          ...(model.trim() ? { make_model: model.trim() } : {}),
          ...(colour.trim() ? { colour: colour.trim() } : {}),
        },
        societyId,
      );
      setReg('');
      setModel('');
      setColour('');
      setAdding(false);
      void list.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add the vehicle. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(v: VehicleItem) {
    if (!window.confirm(`Remove ${v.registration_number} from your vehicles?`)) return;
    try {
      await api.patch(`/vehicles/${v.id}`, { status: 'INACTIVE' }, societyId);
      void list.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove it. Try again.');
    }
  }

  return (
    <Card className="stack">
      <div className="row between">
        <h2>{t('My vehicles')}</h2>
        {canAdd && !adding && (
          <Button small variant="secondary" onClick={() => setAdding(true)}>
            {t('Add vehicle')}
          </Button>
        )}
      </div>
      {list.loading && <Spinner />}
      {list.error && <Notice tone="error">{list.error.message}</Notice>}
      {list.data && list.data.length === 0 && !adding && (
        <p className="muted">
          {canAdd
            ? 'You have not added a vehicle yet.'
            : 'Vehicles can be added once your account is linked to a flat.'}
        </p>
      )}
      <ul className="list">
        {(list.data ?? []).map((v) => (
          <li key={v.id} className="row between">
            <span>
              <strong>{v.registration_number}</strong>{' '}
              <span className="muted">
                {[VEHICLE_TYPE_LABEL[v.vehicle_type], v.make_model, v.colour]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              {v.slot && (
                <>
                  {' '}
                  <Badge tone="ok">{t('Slot {label}', { label: v.slot.label })}</Badge>
                </>
              )}
            </span>
            <Button small variant="link" onClick={() => remove(v)}>
              {t('Remove')}
            </Button>
          </li>
        ))}
      </ul>
      {adding && (
        <form className="stack" onSubmit={add} noValidate>
          <Field label={t('Registration number')} hint={t('(for example MH12 AB 1234)')}>
            <TextInput
              value={reg}
              maxLength={20}
              autoCapitalize="characters"
              onChange={(e) => setReg(e.target.value.toUpperCase())}
            />
          </Field>
          <Field label={t('Type')}>
            <Select value={type} onChange={(e) => setType(e.target.value as VehicleType)}>
              {Object.entries(VEHICLE_TYPE_LABEL).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('Make and model')} hint={t('(optional)')}>
            <TextInput value={model} maxLength={60} onChange={(e) => setModel(e.target.value)} />
          </Field>
          <Field label={t('Colour')} hint={t('(optional)')}>
            <TextInput value={colour} maxLength={30} onChange={(e) => setColour(e.target.value)} />
          </Field>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="row">
            <Button type="submit" disabled={busy || normalizeRegistration(reg).length < 4}>
              {busy ? <Spinner /> : 'Save vehicle'}
            </Button>
            <Button
              variant="secondary"
              type="button"
              onClick={() => {
                setAdding(false);
                setError(null);
              }}
            >
              {t('Cancel')}
            </Button>
          </div>
        </form>
      )}
      {!adding && error && <Notice tone="error">{error}</Notice>}
    </Card>
  );
}

function Reports({ societyId }: { societyId: string }) {
  const t = useT();
  const [tab, setTab] = useState<Tab>('open');
  const [items, setItems] = useState<ParkingReportListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const page = await api.page<ParkingReportListItem>(
          `/parking-reports?tab=${tab}&limit=20${after ? `&cursor=${after}` : ''}`,
          societyId,
        );
        setItems((cur) => (after ? [...cur, ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Could not load your reports.');
      } finally {
        setLoading(false);
      }
    },
    [societyId, tab],
  );
  useEffect(() => {
    setItems([]);
    void load();
  }, [load]);

  return (
    <section className="stack" aria-label={t('Parking reports')}>
      <h2>{t('My parking reports')}</h2>
      <div className="chips" role="tablist" aria-label={t('Filter by status')}>
        {TABS.map((tb) => (
          <button
            key={tb.key}
            type="button"
            role="tab"
            className="chip"
            aria-pressed={tab === tb.key}
            aria-selected={tab === tb.key}
            onClick={() => setTab(tb.key)}
          >
            {t(tb.label)}
          </button>
        ))}
      </div>
      {error && (
        <Notice tone="error">
          {error}{' '}
          <Button variant="link" onClick={() => load()}>
            {t('Try again')}
          </Button>
        </Notice>
      )}
      {!error && !loading && items.length === 0 && (
        <p className="muted">
          {tab === 'open' ? 'You have no open parking reports.' : 'Nothing here yet.'}
        </p>
      )}
      <ul className="list">
        {items.map((r) => (
          <li key={r.id}>
            <Link className="list-item" href={`/parking/${r.id}`}>
              <span className="row-head">
                <span className="title">{r.category_label}</span>
                <ParkingStatusBadge status={r.status} />
              </span>
              <span className="row-sub">
                <span>{r.location}</span>
                <span className="grow" />
                {r.vehicle_registration && <span className="plate">{r.vehicle_registration}</span>}
              </span>
              <span className="row-sub">
                <span className="muted">
                  {t('Reported {when}', { when: formatDateTime(r.created_at) })}
                </span>
                <span className="grow" />
                <span className="row-ref">{r.report_number}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {loading && <Spinner />}
      {!loading && cursor && (
        <Button variant="secondary" block onClick={() => load(cursor)}>
          {t('Show more')}
        </Button>
      )}
    </section>
  );
}
