'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Badge, Button, Card, Field, Notice, Select, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api, useApi } from '@amigo/web-core/client';
import { Stars, type AdminProvider, type ServiceCategory } from '@amigo/web-core/services';
import { useAdmin } from './admin-shell';
import { ServicesTabs } from './services-tabs';

export function ServiceProviders() {
  const { societyId, isAdmin } = useAdmin();
  const [status, setStatus] = useState('');
  const list = useApi(
    () =>
      api.get<AdminProvider[]>(
        `/admin/service-providers${status ? `?status=${status}` : ''}`,
        societyId,
      ),
    [societyId, status],
  );
  const cats = useApi(
    () => api.get<ServiceCategory[]>('/admin/service-categories', societyId),
    [societyId],
  );

  if (!isAdmin)
    return <Notice tone="warn">Only society administrators can manage services.</Notice>;

  return (
    <div className="stack">
      <h1>Home services</h1>
      <ServicesTabs />
      <Notice tone="info">
        A provider can be given jobs only after you verify them and make them active. Verification
        is your own check (for example ID and trade licence); note what you looked at.
      </Notice>

      <div className="filters">
        <Select aria-label="Show" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All providers</option>
          <option value="PENDING">Waiting for verification</option>
          <option value="VERIFIED">Verified</option>
          <option value="REJECTED">Rejected</option>
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Inactive</option>
        </Select>
      </div>
      {list.loading && <Spinner />}
      {list.error && <Notice tone="error">{list.error.message}</Notice>}
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Provider</th>
              <th>Services</th>
              <th>Verification</th>
              <th>Status</th>
              <th>Jobs</th>
              <th>Rating</th>
            </tr>
          </thead>
          <tbody>
            {(list.data ?? []).map((p) => (
              <tr key={p.id}>
                <td>
                  <Link href={`/services/providers/${p.id}`}>{p.business_name}</Link>
                  <div className="muted">
                    {p.contact_name} · {p.mobile}
                  </div>
                </td>
                <td>{p.categories.map((c) => c.name).join(', ')}</td>
                <td>
                  <Badge
                    tone={
                      p.verification_status === 'VERIFIED'
                        ? 'ok'
                        : p.verification_status === 'REJECTED'
                          ? 'bad'
                          : 'warn'
                    }
                  >
                    {p.verification_status === 'PENDING'
                      ? 'Waiting'
                      : p.verification_status.toLowerCase()}
                  </Badge>
                </td>
                <td>
                  {p.active_status === 'ACTIVE' ? (
                    p.is_available ? (
                      <Badge tone="ok">Active</Badge>
                    ) : (
                      <Badge tone="warn">Away</Badge>
                    )
                  ) : (
                    <Badge>Inactive</Badge>
                  )}
                </td>
                <td>
                  {p.jobs_open} open · {p.jobs_completed} done
                </td>
                <td>
                  <Stars value={p.rating_average} />
                </td>
              </tr>
            ))}
            {!list.loading && (list.data ?? []).length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  No providers yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AddProvider
        societyId={societyId}
        categories={(cats.data ?? []).filter((c) => c.is_active)}
        onAdded={() => void list.reload()}
      />
      <Categories
        societyId={societyId}
        categories={cats.data ?? []}
        onChanged={() => void cats.reload()}
      />
    </div>
  );
}

function AddProvider({
  societyId,
  categories,
  onAdded,
}: {
  societyId: string;
  categories: ServiceCategory[];
  onAdded: () => void;
}) {
  const [mobile, setMobile] = useState('');
  const [contact, setContact] = useState('');
  const [business, setBusiness] = useState('');
  const [coverage, setCoverage] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      const digits = mobile.replace(/\D/g, '').slice(-10);
      await api.post(
        '/admin/service-providers',
        {
          mobile: `+91${digits}`,
          contact_name: contact.trim(),
          business_name: business.trim(),
          ...(coverage.trim() ? { coverage_note: coverage.trim() } : {}),
          category_ids: picked,
        },
        societyId,
      );
      setOk(`${business.trim()} was added. Verify them below to let them take jobs.`);
      setMobile('');
      setContact('');
      setBusiness('');
      setCoverage('');
      setPicked([]);
      onAdded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add the provider.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <form className="stack" onSubmit={submit}>
        <h2>Add a provider</h2>
        <p className="muted">
          They sign in to the provider portal with this mobile number (one-time code).
        </p>
        <Field label="Business name">
          <TextInput value={business} onChange={(e) => setBusiness(e.target.value)} required />
        </Field>
        <Field label="Contact person">
          <TextInput value={contact} onChange={(e) => setContact(e.target.value)} required />
        </Field>
        <Field label="Mobile number" hint="(10 digits)">
          <TextInput
            inputMode="numeric"
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            required
          />
        </Field>
        <Field label="Where they work" hint="(optional)">
          <TextInput value={coverage} onChange={(e) => setCoverage(e.target.value)} />
        </Field>
        <fieldset className="stack">
          <legend>Services they offer</legend>
          {categories.map((c) => (
            <label key={c.id} className="check">
              <input
                type="checkbox"
                checked={picked.includes(c.id)}
                onChange={(e) =>
                  setPicked((cur) =>
                    e.target.checked ? [...cur, c.id] : cur.filter((x) => x !== c.id),
                  )
                }
              />{' '}
              {c.name}
            </label>
          ))}
        </fieldset>
        {error && <Notice tone="error">{error}</Notice>}
        {ok && <Notice tone="ok">{ok}</Notice>}
        <div>
          <Button
            type="submit"
            disabled={
              busy ||
              picked.length === 0 ||
              business.trim().length < 2 ||
              contact.trim().length < 2 ||
              mobile.replace(/\D/g, '').length < 10
            }
          >
            {busy ? <Spinner /> : 'Add provider'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function Categories({
  societyId,
  categories,
  onChanged,
}: {
  societyId: string;
  categories: ServiceCategory[];
  onChanged: () => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api.post('/admin/service-categories', { name: name.trim() }, societyId);
      setName('');
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add the category.');
    }
  }
  async function toggle(c: ServiceCategory) {
    setError(null);
    try {
      await api.patch(`/admin/service-categories/${c.id}`, { is_active: !c.is_active }, societyId);
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change the category.');
    }
  }

  return (
    <Card className="stack">
      <h2>Service categories</h2>
      <ul className="list">
        {categories.map((c) => (
          <li key={c.id} className="list-item static">
            <div className="row between">
              <span>
                {c.name} {!c.is_active && <Badge>Hidden</Badge>}
              </span>
              <Button variant="secondary" small onClick={() => toggle(c)}>
                {c.is_active ? 'Hide' : 'Show'}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <form className="row" onSubmit={add}>
        <TextInput
          aria-label="New category"
          placeholder="New category"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" small disabled={name.trim().length < 2}>
          Add
        </Button>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
    </Card>
  );
}
