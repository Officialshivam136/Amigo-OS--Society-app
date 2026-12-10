'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button, Card, Field, Notice, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api } from '@amigo/web-core/client';
import { toE164 } from './types';

export function NewSociety() {
  const router = useRouter();
  const [f, setF] = useState({
    name: '',
    code: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    timezone: 'Asia/Kolkata',
    admin_name: '',
    admin_mobile: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((cur) => ({ ...cur, [k]: e.target.value }));

  const mobile = toE164(f.admin_mobile);
  const code = f.code.trim().toUpperCase();
  const valid =
    f.name.trim().length >= 3 &&
    /^[A-Z0-9-]{3,20}$/.test(code) &&
    f.admin_name.trim().length >= 2 &&
    !!mobile &&
    (!f.pincode || /^\d{6}$/.test(f.pincode));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const opt = (v: string) => (v.trim() ? v.trim() : undefined);
      const created = await api.post<{ id: string }>('/platform/societies', {
        name: f.name.trim(),
        code,
        address: opt(f.address),
        city: opt(f.city),
        state: opt(f.state),
        pincode: opt(f.pincode),
        timezone: f.timezone.trim() || undefined,
        admin_name: f.admin_name.trim(),
        admin_mobile: mobile,
      });
      router.push(`/societies/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the society.');
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit} noValidate style={{ maxWidth: 640 }}>
      <Link href="/" className="muted">
        ← Societies
      </Link>
      <h1>Onboard a society</h1>
      <p className="muted">
        This creates the society, its standard complaint and service categories, and its first
        administrator. The administrator then signs in to the admin app with their mobile number and
        sets up buildings, flats and invitations.
      </p>

      <Card className="stack">
        <h2>Society</h2>
        <Field label="Name">
          <TextInput value={f.name} onChange={set('name')} placeholder="Sunrise Heights" />
        </Field>
        <Field label="Code" hint="(3-20 letters, digits or dashes; cannot be changed later)">
          <TextInput
            value={f.code}
            onChange={set('code')}
            placeholder="SUNRISE"
            style={{ textTransform: 'uppercase' }}
          />
        </Field>
        <Field label="Address" hint="(optional)">
          <TextInput value={f.address} onChange={set('address')} />
        </Field>
        <div className="row">
          <Field label="City" hint="(optional)">
            <TextInput value={f.city} onChange={set('city')} />
          </Field>
          <Field label="State" hint="(optional)">
            <TextInput value={f.state} onChange={set('state')} />
          </Field>
          <Field label="PIN code" hint="(optional)">
            <TextInput inputMode="numeric" value={f.pincode} onChange={set('pincode')} />
          </Field>
        </div>
        <Field label="Timezone">
          <TextInput value={f.timezone} onChange={set('timezone')} />
        </Field>
      </Card>

      <Card className="stack">
        <h2>First administrator</h2>
        <p className="muted">
          They will also be the society&apos;s first handler of private neighbour complaints.
        </p>
        <Field label="Name">
          <TextInput value={f.admin_name} onChange={set('admin_name')} />
        </Field>
        <Field label="Mobile number" hint="(10 digits)">
          <TextInput inputMode="tel" value={f.admin_mobile} onChange={set('admin_mobile')} />
        </Field>
        {f.admin_mobile && !mobile && (
          <Notice tone="warn">Enter a 10-digit Indian mobile number.</Notice>
        )}
      </Card>

      {error && <Notice tone="error">{error}</Notice>}
      <div>
        <Button type="submit" disabled={!valid || busy}>
          {busy ? <Spinner /> : 'Create society'}
        </Button>
      </div>
    </form>
  );
}
