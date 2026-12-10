import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  createTestApp,
  inSociety,
  login,
  nextMobile,
  ownerSql,
  type Session,
  type TestContext,
} from './helpers';

let ctx: TestContext;
let root: Session; // Amigo staff
let societyId: string;
let firstAdminMobile: string;

const api = (p: string) => `/api/v1${p}`;
const get = (p: string, h: Record<string, string>) => ctx.http().get(api(p)).set(h);
const post = (p: string, h: Record<string, string>, body: object = {}) =>
  ctx.http().post(api(p)).set(h).send(body);
const patch = (p: string, h: Record<string, string>, body: object) =>
  ctx.http().patch(api(p)).set(h).send(body);
const del = (p: string, h: Record<string, string>) => ctx.http().delete(api(p)).set(h);

async function makeRoot(): Promise<Session> {
  const mobile = nextMobile();
  await ownerSql(
    'INSERT INTO users (id, mobile, name, is_platform_admin, updated_at) VALUES (gen_random_uuid(), $1, $2, true, now())',
    [mobile, 'Amigo Staff'],
  );
  return login(ctx, mobile);
}

beforeAll(async () => {
  ctx = await createTestApp();
  root = await makeRoot();
  firstAdminMobile = nextMobile();
  const code = `PLT${Math.floor(Math.random() * 1e6)}`;
  const res = await post('/platform/societies', bearer(root), {
    name: 'Platform Test Society',
    code,
    city: 'Pune',
    admin_mobile: firstAdminMobile,
    admin_name: 'First Admin',
  }).expect(201);
  societyId = res.body.data.id;
});
afterAll(() => ctx.app.close());

describe('platform console', () => {
  it('is closed to everyone who is not Amigo staff', async () => {
    const admin = await login(ctx, firstAdminMobile);
    for (const path of [
      '/platform/overview',
      `/platform/societies/${societyId}`,
      '/platform/admins',
    ]) {
      await get(path, bearer(admin)).expect(403);
    }
    await post(`/platform/societies/${societyId}/admins`, bearer(admin), {
      mobile: nextMobile(),
      name: 'Sneaky',
    }).expect(403);
    await post('/platform/admins', bearer(admin), { mobile: admin.mobile, name: 'Me' }).expect(403);
  });

  it('shows counts only, never complaint or booking content', async () => {
    const o = (await get('/platform/overview', bearer(root)).expect(200)).body.data;
    expect(o.societies_active).toBeGreaterThan(0);
    expect(o.platform_admins).toBeGreaterThan(0);
    const d = (await get(`/platform/societies/${societyId}`, bearer(root)).expect(200)).body.data;
    expect(d.name).toBe('Platform Test Society');
    expect(d.counts.members_by_role.SOCIETY_ADMIN).toBe(1);
    expect(d.admins).toHaveLength(1);
    expect(d.admins[0]).toMatchObject({
      name: 'First Admin',
      mobile: firstAdminMobile,
      status: 'ACTIVE',
      can_handle_confidential: true,
    });
    expect(Object.keys(d)).not.toContain('complaints');
    await get('/platform/societies/00000000-0000-4000-8000-000000000000', bearer(root)).expect(404);
  });

  it('edits society details and validates them', async () => {
    await patch(`/platform/societies/${societyId}/details`, bearer(root), {
      name: 'Platform Test Residency',
      pincode: '411001',
      timezone: 'Asia/Kolkata',
    }).expect(200);
    await patch(`/platform/societies/${societyId}/details`, bearer(root), {
      pincode: '12',
    }).expect(400);
    await patch(`/platform/societies/${societyId}/details`, bearer(root), {
      timezone: 'Mars/Base',
    }).expect(400);
    await patch(`/platform/societies/${societyId}/details`, bearer(root), {
      code: 'NEWCODE',
    }).expect(400); // the code is fixed: it is printed on invitations
    const d = (await get(`/platform/societies/${societyId}`, bearer(root)).expect(200)).body.data;
    expect(d).toMatchObject({ name: 'Platform Test Residency', pincode: '411001', city: 'Pune' });
  });

  it('adds a second admin who can sign in to the office app', async () => {
    const mobile = nextMobile();
    const res = await post(`/platform/societies/${societyId}/admins`, bearer(root), {
      mobile,
      name: 'Second Admin',
    }).expect(201);
    expect(res.body.data.status).toBe('ACTIVE');
    const second = await login(ctx, mobile);
    await get('/admin/dashboard', inSociety(second, societyId)).expect(200);
    // Not a private-case handler until the society authorises them.
    const access = await get('/neighbour-complaints/access', inSociety(second, societyId)).expect(
      200,
    );
    expect(access.body.data.is_handler).toBe(false);
    // The same person cannot be added twice, and bad numbers are refused.
    await post(`/platform/societies/${societyId}/admins`, bearer(root), {
      mobile,
      name: 'Again',
    }).expect(409);
    await post(`/platform/societies/${societyId}/admins`, bearer(root), {
      mobile: '12345',
      name: 'Bad Number',
    }).expect(400);
  });

  it('an existing member of the society (resident, staff or provider) cannot be made an admin here', async () => {
    const guard = await login(ctx, nextMobile());
    await ownerSql(
      `INSERT INTO memberships (id, society_id, user_id, role, status, updated_at)
       VALUES (gen_random_uuid(), $1, $2, 'SECURITY', 'ACTIVE', now())`,
      [societyId, guard.userId],
    );
    const r = await post(`/platform/societies/${societyId}/admins`, bearer(root), {
      mobile: guard.mobile,
      name: 'Promote Me',
    }).expect(409);
    expect(r.body.error.code).toBe('ALREADY_A_MEMBER');
  });

  it('suspends and restores an admin, ending their sessions, but never the last admin or handler', async () => {
    const d = (await get(`/platform/societies/${societyId}`, bearer(root)).expect(200)).body.data;
    const first = d.admins.find((a: { mobile: string }) => a.mobile === firstAdminMobile);
    const second = d.admins.find((a: { mobile: string }) => a.mobile !== firstAdminMobile);

    // The first admin is the only case handler: they cannot be suspended.
    const r = await patch(
      `/platform/societies/${societyId}/admins/${first.membership_id}`,
      bearer(root),
      { status: 'SUSPENDED' },
    ).expect(409);
    expect(r.body.error.code).toBe('LAST_HANDLER');

    // The second can, and their sign-in stops working at once.
    const secondSession = await login(ctx, second.mobile);
    await patch(`/platform/societies/${societyId}/admins/${second.membership_id}`, bearer(root), {
      status: 'SUSPENDED',
    }).expect(200);
    await get('/admin/dashboard', inSociety(secondSession, societyId)).expect(404);
    await ctx
      .http()
      .post(api('/auth/token/refresh'))
      .send({ refresh_token: secondSession.refresh })
      .expect(401);

    // Now the first is the last active admin as well.
    const last = await patch(
      `/platform/societies/${societyId}/admins/${first.membership_id}`,
      bearer(root),
      { status: 'SUSPENDED' },
    ).expect(409);
    expect(['LAST_ADMIN', 'LAST_HANDLER']).toContain(last.body.error.code);

    await patch(`/platform/societies/${societyId}/admins/${second.membership_id}`, bearer(root), {
      status: 'ACTIVE',
    }).expect(200);
    const back = await login(ctx, second.mobile);
    await get('/admin/dashboard', inSociety(back, societyId)).expect(200);

    await patch(`/platform/societies/${societyId}/admins/${second.membership_id}`, bearer(root), {
      status: 'REJECTED',
    }).expect(400);
    await patch(
      `/platform/societies/${societyId}/admins/00000000-0000-4000-8000-000000000000`,
      bearer(root),
      { status: 'SUSPENDED' },
    ).expect(404);
  });

  it('manages Amigo staff, but nobody can remove their own access', async () => {
    const mobile = nextMobile();
    await post('/platform/admins', bearer(root), { mobile, name: 'New Staff' }).expect(201);
    const staff = await login(ctx, mobile);
    await get('/platform/overview', bearer(staff)).expect(200);

    const list = (await get('/platform/admins', bearer(root)).expect(200)).body.data as {
      id: string;
      mobile: string;
      is_me: boolean;
    }[];
    const me = list.find((a) => a.is_me)!;
    const them = list.find((a) => a.mobile === mobile)!;
    expect(me.mobile).toBe(root.mobile);

    await del(`/platform/admins/${me.id}`, bearer(root)).expect(403);
    await del(`/platform/admins/${them.id}`, bearer(root)).expect(200);
    await get('/platform/overview', bearer(staff)).expect(403);
    await del(`/platform/admins/${them.id}`, bearer(root)).expect(404);

    const audit = await ownerSql<{ action: string }>(
      "SELECT action FROM audit_logs WHERE entity_id = $1 AND action LIKE 'PLATFORM_ADMIN_%' ORDER BY id",
      [them.id],
    );
    expect(audit.map((a) => a.action)).toEqual([
      'PLATFORM_ADMIN_GRANTED',
      'PLATFORM_ADMIN_REVOKED',
    ]);
  });
});
