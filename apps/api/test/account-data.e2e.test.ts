import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  createSociety,
  createTestApp,
  inSociety,
  login,
  nextMobile,
  ownerSql,
  type Session,
  type TestContext,
} from './helpers';

let ctx: TestContext;
let A: { id: string };
let admin: Session;
let flats: { id: string }[];
let categoryId: string;

const api = (p: string) => `/api/v1${p}`;
const get = (p: string, h: Record<string, string>) => ctx.http().get(api(p)).set(h);
const post = (p: string, h: Record<string, string>, body: object = {}) =>
  ctx.http().post(api(p)).set(h).send(body);
const patch = (p: string, h: Record<string, string>, body: object) =>
  ctx.http().patch(api(p)).set(h).send(body);

interface Person {
  s: Session;
  mobile: string;
  membershipId: string;
  h: Record<string, string>;
}

async function join(role: 'RESIDENT' | 'SOCIETY_ADMIN', flatId: string | null, name: string) {
  const inv = await post('/admin/invitations', inSociety(admin, A.id), {
    role,
    max_uses: 5,
    expires_in_days: 7,
  }).expect(201);
  const mobile = nextMobile();
  const s = await login(ctx, mobile);
  const res = await post(`/societies/${A.id}/memberships`, bearer(s), {
    code: inv.body.data.code,
    ...(flatId ? { flat_id: flatId, relationship: 'TENANT' } : {}),
    name,
  }).expect(201);
  if (res.body.data.status !== 'ACTIVE') {
    await patch(`/memberships/${res.body.data.id}`, inSociety(admin, A.id), {
      status: 'ACTIVE',
    }).expect(200);
  }
  return { s, mobile, membershipId: res.body.data.id as string, h: inSociety(s, A.id) } as Person;
}

const complaint = (p: Person, title: string) =>
  post('/complaints', p.h, {
    category_id: categoryId,
    title,
    description: `${title}: details only the reporter should get back`,
    location_type: 'INSIDE_FLAT',
    priority: 'NORMAL',
  }).expect(201);

beforeAll(async () => {
  ctx = await createTestApp();
  const a = await createSociety(ctx, 'ACCD', nextMobile(), 'Admin D');
  A = a;
  const [m] = await ownerSql<{ mobile: string }>('SELECT mobile FROM users WHERE id = $1', [
    a.admin_user_id,
  ]);
  admin = await login(ctx, m.mobile);
  const bld = await post('/admin/buildings', inSociety(admin, A.id), {
    name: 'Tower',
    code: 'D1',
  }).expect(201);
  await post(`/admin/buildings/${bld.body.data.id}/flats/generate`, inSociety(admin, A.id), {
    from_floor: 1,
    to_floor: 1,
    flats_per_floor: 6,
  }).expect(200);
  flats = (await get('/admin/flats?limit=100', inSociety(admin, A.id)).expect(200)).body.data;
  categoryId = (await get('/complaint-categories', inSociety(admin, A.id)).expect(200)).body.data[0]
    .id;
});
afterAll(() => ctx.app.close());

describe('download my data', () => {
  it('needs a sign-in', async () => {
    await ctx.http().get(api('/auth/me/export')).expect(401);
  });

  it('returns what the person gave us, and nothing that belongs to a neighbour', async () => {
    const asha = await join('RESIDENT', flats[0].id, 'Asha Verma');
    const ravi = await join('RESIDENT', flats[1].id, 'Ravi Nair');
    await complaint(asha, 'Asha leaking tap');
    await complaint(ravi, 'Ravi broken lift light');
    await post('/vehicles', asha.h, {
      registration_number: 'MH12AB1234',
      vehicle_type: 'CAR',
    }).expect(201);

    const res = await get('/auth/me/export', bearer(asha.s)).expect(200);
    const d = res.body.data;
    expect(d.account.mobile).toBe(asha.mobile);
    expect(d.account.name).toBe('Asha Verma');
    expect(d.memberships).toHaveLength(1);
    expect(d.memberships[0]).toMatchObject({ role: 'RESIDENT', status: 'ACTIVE' });
    const titles = d.complaints.map((c: { title: string }) => c.title);
    expect(titles).toEqual(['Asha leaking tap']);
    expect(d.vehicles.map((v: { registration_number: string }) => v.registration_number)).toEqual([
      'MH12AB1234',
    ]);
    expect(JSON.stringify(d)).not.toContain('Ravi');
    expect(JSON.stringify(d)).not.toContain('refresh');
    expect(res.headers['cache-control']).toMatch(/no-store/);
  });
});

describe('delete my account', () => {
  it('needs the exact word DELETE, so it cannot happen by accident', async () => {
    const p = await join('RESIDENT', flats[2].id, 'Meena Joshi');
    await post('/auth/me/delete', bearer(p.s), {}).expect(400);
    await post('/auth/me/delete', bearer(p.s), { confirm: 'delete' }).expect(400);
    await get('/auth/me', bearer(p.s)).expect(200);
  });

  it('removes who they are but keeps the society records they filed', async () => {
    const p = await join('RESIDENT', flats[3].id, 'Kiran Rao');
    const c = (await complaint(p, 'Kiran gate light')).body.data;
    await post('/vehicles', p.h, { registration_number: 'MH14ZZ9999', vehicle_type: 'CAR' }).expect(
      201,
    );
    await post('/devices/register', bearer(p.s), {
      subscription: {
        endpoint: 'https://push.example.com/send/kiran',
        keys: { p256dh: 'BPublicKeyPublicKeyPublicKey1234567890', auth: 'authsecret12345678' },
      },
    });

    const res = await post('/auth/me/delete', bearer(p.s), { confirm: 'DELETE' }).expect(200);
    expect(res.body.data.deleted).toBe(true);

    const [u] = await ownerSql<{
      mobile: string;
      name: string;
      email: string | null;
      status: string;
    }>('SELECT mobile, name, email, status FROM users WHERE id = $1', [p.s.userId]);
    expect(u.status).toBe('DELETED');
    expect(u.name).toBe('Deleted user');
    expect(u.email).toBeNull();
    expect(u.mobile).not.toBe(p.mobile);
    expect(u.mobile).not.toContain(p.mobile.slice(-6));

    const count = async (table: string) =>
      Number(
        (
          await ownerSql<{ n: string }>(`SELECT count(*) n FROM ${table} WHERE user_id = $1`, [
            p.s.userId,
          ])
        )[0].n,
      );
    expect(await count('refresh_tokens')).toBe(0);
    expect(await count('device_tokens')).toBe(0);
    expect(await count('notifications')).toBe(0);
    expect(
      Number(
        (
          await ownerSql<{ n: string }>('SELECT count(*) n FROM otp_challenges WHERE mobile = $1', [
            p.mobile,
          ])
        )[0].n,
      ),
    ).toBe(0);

    const [mem] = await ownerSql<{ status: string }>(
      'SELECT status FROM memberships WHERE id = $1',
      [p.membershipId],
    );
    expect(mem.status).toBe('SUSPENDED');
    const [veh] = await ownerSql<{ registration_number: string; status: string }>(
      'SELECT registration_number, status FROM vehicles WHERE owner_membership_id = $1',
      [p.membershipId],
    );
    expect(veh.registration_number).not.toContain('MH14ZZ9999');
    expect(veh.status).toBe('INACTIVE');
    // The office still sees the repair record, just not who the person was.
    const seen = await get(`/complaints/${c.id}`, inSociety(admin, A.id)).expect(200);
    expect(seen.body.data.title).toBe('Kiran gate light');
    const [log] = await ownerSql<{ action: string }>(
      "SELECT action FROM audit_logs WHERE actor_id = $1 AND action = 'ACCOUNT_DELETED'",
      [p.s.userId],
    );
    expect(log?.action).toBe('ACCOUNT_DELETED');
  });

  it('ends every session straight away, and the number can start fresh', async () => {
    const p = await join('RESIDENT', flats[5].id, 'Latha Menon');
    await post('/auth/me/delete', bearer(p.s), { confirm: 'DELETE' }).expect(200);
    await get('/auth/me', bearer(p.s)).expect(403);
    await ctx
      .http()
      .post(api('/auth/token/refresh'))
      .send({ refresh_token: p.s.refresh })
      .expect(401);
    const again = await login(ctx, p.mobile);
    expect(again.userId).not.toBe(p.s.userId);
    const me = await get('/auth/me', bearer(again)).expect(200);
    expect(me.body.data.memberships).toHaveLength(0);
  });

  it('will not leave a society with no office admin', async () => {
    const res = await post('/auth/me/delete', bearer(admin), { confirm: 'DELETE' }).expect(409);
    expect(res.body.error.code).toBe('SOLE_ADMIN');
    await get('/auth/me', bearer(admin)).expect(200);
  });

  it('will not let a provider walk away from a job that is still open', async () => {
    const A_ = inSociety(admin, A.id);
    const cats = (await get('/admin/service-categories', A_).expect(200)).body.data as {
      id: string;
    }[];
    const providerMobile = nextMobile();
    const pr = await post('/admin/service-providers', A_, {
      mobile: providerMobile,
      contact_name: 'Pappu Owner',
      business_name: 'Pappu Plumbing',
      category_ids: [cats[0].id],
    }).expect(201);
    await post(`/admin/service-providers/${pr.body.data.id}/verify`, A_, {
      status: 'VERIFIED',
      note: 'Checked ID and trade licence at the office',
    }).expect(200);
    await post(`/admin/service-providers/${pr.body.data.id}/active`, A_, { active: true }).expect(
      200,
    );
    const provider = await login(ctx, providerMobile);
    const resident = await join('RESIDENT', flats[4].id, 'Usha Pillai');
    const booking = await post('/service-bookings', resident.h, {
      category_id: cats[0].id,
      description: 'The kitchen tap is leaking and the washer needs replacing',
    }).expect(201);
    await patch(`/service-bookings/${booking.body.data.id}/assign`, A_, {
      provider_id: pr.body.data.id,
    }).expect(200);

    const blocked = await post('/auth/me/delete', bearer(provider), { confirm: 'DELETE' }).expect(
      409,
    );
    expect(blocked.body.error.code).toBe('OPEN_JOBS');

    await post(`/service-bookings/${booking.body.data.id}/cancel`, resident.h, {
      reason: 'Fixed it myself',
    }).expect(200);
    await post('/auth/me/delete', bearer(provider), { confirm: 'DELETE' }).expect(200);
    const [row] = await ownerSql<{
      business_name: string;
      contact_name: string;
      active_status: string;
    }>('SELECT business_name, contact_name, active_status FROM service_providers WHERE id = $1', [
      pr.body.data.id,
    ]);
    expect(row.business_name).toBe('Deleted provider');
    expect(row.contact_name).toBe('Deleted provider');
    expect(row.active_status).toBe('INACTIVE');
  });
});
