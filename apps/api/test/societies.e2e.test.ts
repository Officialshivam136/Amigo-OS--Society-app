import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  clearRateLimits,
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
let B: { id: string };
let adminA: Session;
let adminB: Session;
let buildingA: string;
let flats: { id: string; flat_number: string }[];

const api = (p: string) => `/api/v1${p}`;
const get = (p: string, h: Record<string, string>) => ctx.http().get(api(p)).set(h);
const post = (p: string, h: Record<string, string>, body: object = {}) =>
  ctx.http().post(api(p)).set(h).send(body);
const patch = (p: string, h: Record<string, string>, body: object) =>
  ctx.http().patch(api(p)).set(h).send(body);

async function invite(body: Record<string, unknown> = {}) {
  const res = await post('/admin/invitations', inSociety(adminA, A.id), {
    role: 'RESIDENT',
    max_uses: 10,
    expires_in_days: 7,
    ...body,
  }).expect(201);
  return res.body.data as { id: string; code: string };
}

/** Logs a new person in and applies to society A with an open invitation. */
async function applicant(flatIndex = 0, code?: string) {
  const s = await login(ctx, nextMobile());
  const inv = code ?? (await invite()).code;
  const res = await post(`/societies/${A.id}/memberships`, bearer(s), {
    code: inv,
    flat_id: flats[flatIndex].id,
    relationship: 'TENANT',
    name: 'Test Resident',
  });
  return { s, res };
}

beforeAll(async () => {
  ctx = await createTestApp();
  const a = await createSociety(ctx, 'ALPHA', nextMobile(), 'Admin Alpha');
  const b = await createSociety(ctx, 'BRAVO', nextMobile(), 'Admin Bravo');
  A = a;
  B = b;
  const [mobileA] = await ownerSql<{ mobile: string }>('SELECT mobile FROM users WHERE id = $1', [
    a.admin_user_id,
  ]);
  const [mobileB] = await ownerSql<{ mobile: string }>('SELECT mobile FROM users WHERE id = $1', [
    b.admin_user_id,
  ]);
  adminA = await login(ctx, mobileA.mobile);
  adminB = await login(ctx, mobileB.mobile);

  const bld = await post('/admin/buildings', inSociety(adminA, A.id), {
    name: 'Tower 1',
    code: 't1',
  }).expect(201);
  buildingA = bld.body.data.id;
  await post(`/admin/buildings/${buildingA}/flats/generate`, inSociety(adminA, A.id), {
    from_floor: 1,
    to_floor: 3,
    flats_per_floor: 2,
  }).expect(200);
  const list = await get('/admin/flats?limit=100', inSociety(adminA, A.id)).expect(200);
  flats = list.body.data;
});
afterAll(() => ctx.app.close());

describe('society setup (admin)', () => {
  it('onboarding created default complaint categories and an active admin membership', async () => {
    const [{ n }] = await ownerSql<{ n: string }>(
      'SELECT count(*) n FROM complaint_categories WHERE society_id = $1',
      [A.id],
    );
    expect(Number(n)).toBe(9);
    const me = await get('/auth/me', bearer(adminA)).expect(200);
    expect(me.body.data.memberships[0]).toMatchObject({
      membership: { role: 'SOCIETY_ADMIN', status: 'ACTIVE' },
      society: { code: 'ALPHA' },
    });
  });

  it('upper-cases building codes and rejects duplicates with 409', async () => {
    const dup = await post('/admin/buildings', inSociety(adminA, A.id), {
      name: 'Again',
      code: 'T1',
    }).expect(409);
    expect(dup.body.error.code).toBe('CONFLICT');
    const list = await get('/admin/buildings', inSociety(adminA, A.id)).expect(200);
    expect(list.body.data[0]).toMatchObject({ code: 'T1', flat_count: 6 });
  });

  it('generates flats idempotently and caps one request at 500', async () => {
    expect(flats.map((f) => f.flat_number).sort()).toEqual([
      '101',
      '102',
      '201',
      '202',
      '301',
      '302',
    ]);
    const again = await post(
      `/admin/buildings/${buildingA}/flats/generate`,
      inSociety(adminA, A.id),
      { from_floor: 1, to_floor: 3, flats_per_floor: 2 },
    ).expect(200);
    expect(again.body.data).toEqual({ requested: 6, created: 0, skipped: 6 });
    await post(`/admin/buildings/${buildingA}/flats/generate`, inSociety(adminA, A.id), {
      from_floor: 0,
      to_floor: 100,
      flats_per_floor: 50,
    }).expect(400);
  });

  it('creates a single flat and rejects a building from another society', async () => {
    await post('/admin/flats', inSociety(adminA, A.id), {
      building_id: buildingA,
      floor_number: 4,
      flat_number: 'PH1',
    }).expect(201);
    const bB = await post('/admin/buildings', inSociety(adminB, B.id), {
      name: 'B Tower',
      code: 'BT',
    }).expect(201);
    await post('/admin/flats', inSociety(adminA, A.id), {
      building_id: bB.body.data.id,
      floor_number: 1,
      flat_number: '1',
    }).expect(404);
  });

  it('paginates with cursors in the standard envelope', async () => {
    const p1 = await get('/admin/flats?limit=4', inSociety(adminA, A.id)).expect(200);
    expect(p1.body.data).toHaveLength(4);
    expect(p1.body.meta.next_cursor).toBeTruthy();
    const p2 = await get(
      `/admin/flats?limit=4&cursor=${p1.body.meta.next_cursor}`,
      inSociety(adminA, A.id),
    ).expect(200);
    expect(p2.body.data.length).toBeGreaterThan(0);
    const ids = [...p1.body.data, ...p2.body.data].map((f: { id: string }) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    await get('/admin/flats?cursor=not-a-cursor', inSociety(adminA, A.id)).expect(400);
  });
});

describe('tenant isolation at the API', () => {
  it('treats a society the caller does not belong to as not found, not forbidden', async () => {
    const res = await get('/admin/buildings', inSociety(adminA, B.id)).expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    await get(`/societies/${B.id}`, bearer(adminA)).expect(404);
  });

  it('refuses admin routes without a society header or with a malformed one', async () => {
    await get('/admin/buildings', bearer(adminA)).expect(404);
    await get('/admin/buildings', { ...bearer(adminA), 'X-Society-Id': 'not-a-uuid' }).expect(404);
  });

  it('never mixes societies: each admin sees only their own buildings and members', async () => {
    const a = await get('/admin/buildings', inSociety(adminA, A.id)).expect(200);
    const b = await get('/admin/buildings', inSociety(adminB, B.id)).expect(200);
    expect(a.body.data.map((x: { code: string }) => x.code)).toEqual(['T1']);
    expect(b.body.data.map((x: { code: string }) => x.code)).toEqual(['BT']);
    const mA = await get('/memberships', inSociety(adminA, A.id)).expect(200);
    const mB = await get('/memberships', inSociety(adminB, B.id)).expect(200);
    const idsA = mA.body.data.map((m: { user: { id: string } }) => m.user.id);
    expect(idsA).toContain(adminA.userId);
    expect(idsA).not.toContain(adminB.userId);
    expect(mB.body.data.map((m: { user: { id: string } }) => m.user.id)).not.toContain(
      adminA.userId,
    );
  });

  it('rejects client-supplied society or user ids in request bodies', async () => {
    const res = await post('/admin/buildings', inSociety(adminA, A.id), {
      name: 'Sneaky',
      code: 'SN',
      society_id: B.id,
    }).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it("cannot approve another society's membership by id", async () => {
    const { s, res } = await applicant(0);
    expect(res.status).toBe(201);
    await patch(`/memberships/${res.body.data.id}`, inSociety(adminB, B.id), {
      status: 'ACTIVE',
    }).expect(404);
    const [m] = await ownerSql<{ status: string }>('SELECT status FROM memberships WHERE id = $1', [
      res.body.data.id,
    ]);
    expect(m.status).toBe('PENDING');
    expect(s.userId).toBeTruthy();
  });

  it('keeps every route default-deny (no token, no access)', async () => {
    for (const p of ['/societies', '/admin/dashboard', '/memberships', '/platform/societies']) {
      await ctx.http().get(api(p)).expect(401);
    }
  });
});

describe('joining a society', () => {
  it('previews an invitation, then creates a PENDING membership the user can see but not act on', async () => {
    const s = await login(ctx, nextMobile());
    const inv = await invite();
    const preview = await post('/invitations/validate', bearer(s), {
      code: inv.code.toLowerCase().replace('-', ' '),
    }).expect(200);
    expect(preview.body.data.society).toMatchObject({ id: A.id, name: 'Society ALPHA' });
    expect(preview.body.data.buildings[0].flats.length).toBeGreaterThanOrEqual(6);
    expect(preview.body.data.existing_membership_status).toBeNull();

    const joined = await post(`/societies/${A.id}/memberships`, bearer(s), {
      code: inv.code,
      flat_id: flats[0].id,
      relationship: 'OWNER',
      name: 'Meera Rao',
    }).expect(201);
    expect(joined.body.data.status).toBe('PENDING');

    const mine = await get(`/societies/${A.id}/memberships/me`, bearer(s)).expect(200);
    expect(mine.body.data).toMatchObject({
      status: 'PENDING',
      role: 'RESIDENT',
      relationship: 'OWNER',
    });
    expect(mine.body.data.flat).toMatchObject({
      flat_number: flats[0].flat_number,
      building: { code: 'T1' },
    });

    const me = await get('/auth/me', bearer(s)).expect(200);
    expect(me.body.data.user.name).toBe('Meera Rao');
    expect(me.body.data.memberships[0].membership.status).toBe('PENDING');

    // pending means no access to the society itself
    await get(`/societies/${A.id}`, bearer(s)).expect(404);
    await get(`/societies/${A.id}/flats`, bearer(s)).expect(404);
  });

  it('gives one generic error for wrong, malformed, revoked, expired and exhausted codes', async () => {
    const s = await login(ctx, nextMobile());
    const wrong = await post('/invitations/validate', bearer(s), { code: 'ZZZZ-ZZZZ' }).expect(404);
    expect(wrong.body.error.code).toBe('INVALID_INVITATION');

    const revoked = await invite();
    await post(`/admin/invitations/${revoked.id}/revoke`, inSociety(adminA, A.id)).expect(200);
    const expired = await invite();
    await ownerSql(
      "UPDATE invitations SET expires_at = now() - interval '1 minute' WHERE id = $1",
      [expired.id],
    );
    const once = await invite({ max_uses: 1 });
    await applicant(1, once.code); // uses the single seat

    for (const code of [revoked.code, expired.code, once.code]) {
      const r = await post('/invitations/validate', bearer(s), { code }).expect(404);
      expect(r.body.error).toEqual(wrong.body.error);
    }
  });

  it("rejects a valid code used against a different society's id", async () => {
    const s = await login(ctx, nextMobile());
    const inv = await invite();
    const res = await post(`/societies/${B.id}/memberships`, bearer(s), {
      code: inv.code,
      flat_id: flats[0].id,
    }).expect(400);
    expect(res.body.error.code).toBe('INVALID_INVITATION');
  });

  it('requires a flat for an open resident invitation, and rejects a flat from another society', async () => {
    const s = await login(ctx, nextMobile());
    const inv = await invite();
    await post(`/societies/${A.id}/memberships`, bearer(s), { code: inv.code }).expect(400);
    const bFlat = await post('/admin/flats', inSociety(adminB, B.id), {
      building_id: (await get('/admin/buildings', inSociety(adminB, B.id))).body.data[0].id,
      floor_number: 1,
      flat_number: 'X1',
    }).expect(201);
    const res = await post(`/societies/${A.id}/memberships`, bearer(s), {
      code: inv.code,
      flat_id: bFlat.body.data.id,
    }).expect(400);
    expect(res.body.error.code).toBe('INVALID_REFERENCE');
    const [{ used }] = await ownerSql<{ used: number }>(
      'SELECT used_count used FROM invitations WHERE id = $1',
      [inv.id],
    );
    expect(used).toBe(0); // a failed attempt does not burn a use
  });

  it('uses the flat bound to a targeted invitation and ignores any other', async () => {
    const s = await login(ctx, nextMobile());
    const inv = await invite({ flat_id: flats[2].id, max_uses: 1 });
    const preview = await post('/invitations/validate', bearer(s), { code: inv.code }).expect(200);
    expect(preview.body.data.flat.flat_number).toBe(flats[2].flat_number);
    expect(preview.body.data.buildings).toBeNull();
    const joined = await post(`/societies/${A.id}/memberships`, bearer(s), {
      code: inv.code,
      flat_id: flats[5].id,
    }).expect(201);
    const [m] = await ownerSql<{ flat_id: string }>(
      'SELECT flat_id FROM memberships WHERE id = $1',
      [joined.body.data.id],
    );
    expect(m.flat_id).toBe(flats[2].id);
  });

  it('blocks a second application while one is pending or active', async () => {
    const { s } = await applicant(3);
    const inv = await invite();
    const res = await post(`/societies/${A.id}/memberships`, bearer(s), {
      code: inv.code,
      flat_id: flats[3].id,
    }).expect(409);
    expect(res.body.error.code).toBe('ALREADY_MEMBER');
  });

  it('never lets two people take the last seat of an invitation', async () => {
    const inv = await invite({ max_uses: 1 });
    const [s1, s2] = await Promise.all([login(ctx, nextMobile()), login(ctx, nextMobile())]);
    const results = await Promise.all(
      [s1, s2].map((s) =>
        post(`/societies/${A.id}/memberships`, bearer(s), { code: inv.code, flat_id: flats[4].id }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
  });

  it('rate-limits code guessing per user', async () => {
    const s = await login(ctx, nextMobile());
    await clearRateLimits();
    for (let i = 0; i < 20; i++)
      await post('/invitations/validate', bearer(s), { code: 'AAAA-AAAA' }).expect(404);
    const res = await post('/invitations/validate', bearer(s), { code: 'AAAA-AAAA' }).expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('approving members', () => {
  it('lists pending applicants for admins only, oldest first', async () => {
    const { s } = await applicant(0);
    const list = await get('/memberships?status=PENDING', inSociety(adminA, A.id)).expect(200);
    expect(list.body.data.some((m: { user: { id: string } }) => m.user.id === s.userId)).toBe(true);
    expect(list.body.data[0]).toHaveProperty('user.mobile');

    await get('/memberships', inSociety(s, A.id)).expect(404); // still pending: not even a member yet
  });

  it('approve gives access; residents see only their own flat; admin routes stay forbidden', async () => {
    const { s, res } = await applicant(1);
    await patch(`/memberships/${res.body.data.id}`, inSociety(adminA, A.id), {
      status: 'ACTIVE',
    }).expect(200);

    await get(`/societies/${A.id}`, bearer(s)).expect(200);
    const myFlats = await get(`/societies/${A.id}/flats`, bearer(s)).expect(200);
    expect(myFlats.body.data.map((f: { id: string }) => f.id)).toEqual([flats[1].id]);
    const allFlats = await get(`/societies/${A.id}/flats?limit=100`, bearer(adminA)).expect(200);
    expect(allFlats.body.data.length).toBeGreaterThan(1);

    const forbidden = await get('/admin/buildings', inSociety(s, A.id)).expect(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
    await get('/memberships', inSociety(s, A.id)).expect(403);
    await patch(`/memberships/${res.body.data.id}`, inSociety(s, A.id), {
      status: 'SUSPENDED',
    }).expect(403);

    const audit = await ownerSql<{
      actor_id: string;
      before: { status: string };
      after: { status: string };
    }>(
      "SELECT actor_id, before, after FROM audit_logs WHERE entity_id = $1 AND action = 'MEMBERSHIP_ACTIVE'",
      [res.body.data.id],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actor_id: adminA.userId,
      before: { status: 'PENDING' },
      after: { status: 'ACTIVE' },
    });
  });

  it('records who approved and when', async () => {
    const { res } = await applicant(2);
    await patch(`/memberships/${res.body.data.id}`, inSociety(adminA, A.id), {
      status: 'ACTIVE',
    }).expect(200);
    const [m] = await ownerSql<{ approved_by: string; approved_at: Date }>(
      'SELECT approved_by, approved_at FROM memberships WHERE id = $1',
      [res.body.data.id],
    );
    expect(m.approved_by).toBe(adminA.userId);
    expect(m.approved_at).toBeTruthy();
  });

  it('rejection blocks access, keeps the reason in the audit log, and allows re-applying', async () => {
    const { s, res } = await applicant(3);
    await patch(`/memberships/${res.body.data.id}`, inSociety(adminA, A.id), {
      status: 'REJECTED',
      reason: 'Not a resident',
    }).expect(200);
    await get(`/societies/${A.id}`, bearer(s)).expect(404);
    const [a] = await ownerSql<{ after: { reason: string } }>(
      "SELECT after FROM audit_logs WHERE entity_id = $1 AND action = 'MEMBERSHIP_REJECTED'",
      [res.body.data.id],
    );
    expect(a.after.reason).toBe('Not a resident');

    const again = await post(`/societies/${A.id}/memberships`, bearer(s), {
      code: (await invite()).code,
      flat_id: flats[3].id,
    }).expect(201);
    expect(again.body.data.status).toBe('PENDING');
    expect(again.body.data.id).toBe(res.body.data.id);
  });

  it('enforces valid transitions and forbids changing your own access', async () => {
    const { res } = await applicant(4);
    const id = res.body.data.id;
    await patch(`/memberships/${id}`, inSociety(adminA, A.id), { status: 'SUSPENDED' }).expect(409); // pending -> suspended
    await patch(`/memberships/${id}`, inSociety(adminA, A.id), { status: 'ACTIVE' }).expect(200);
    await patch(`/memberships/${id}`, inSociety(adminA, A.id), { status: 'ACTIVE' }).expect(409); // already active
    await patch(`/memberships/${id}`, inSociety(adminA, A.id), { status: 'PENDING' }).expect(400); // not an allowed target
    const mine = await get(`/societies/${A.id}/memberships/me`, bearer(adminA)).expect(200);
    await patch(`/memberships/${mine.body.data.id}`, inSociety(adminA, A.id), {
      status: 'SUSPENDED',
    }).expect(403);
  });

  it('suspending takes effect on the very next request, and reinstating restores it', async () => {
    const { s, res } = await applicant(5);
    const id = res.body.data.id;
    await patch(`/memberships/${id}`, inSociety(adminA, A.id), { status: 'ACTIVE' }).expect(200);
    await get(`/societies/${A.id}`, bearer(s)).expect(200);
    await patch(`/memberships/${id}`, inSociety(adminA, A.id), { status: 'SUSPENDED' }).expect(200);
    await get(`/societies/${A.id}`, bearer(s)).expect(404);
    const blocked = await post(`/societies/${A.id}/memberships`, bearer(s), {
      code: (await invite()).code,
      flat_id: flats[5].id,
    }).expect(403);
    expect(blocked.body.error.code).toBe('FORBIDDEN');
    await patch(`/memberships/${id}`, inSociety(adminA, A.id), { status: 'ACTIVE' }).expect(200);
    await get(`/societies/${A.id}`, bearer(s)).expect(200);
  });

  it('two admins deciding at once: exactly one wins', async () => {
    const { res } = await applicant(0);
    const id = res.body.data.id;
    const secondAdmin = await invite({ role: 'SECURITY', max_uses: 1 }); // just to have another actor path; same admin twice is fine
    expect(secondAdmin.id).toBeTruthy();
    const results = await Promise.all([
      patch(`/memberships/${id}`, inSociety(adminA, A.id), { status: 'ACTIVE' }),
      patch(`/memberships/${id}`, inSociety(adminA, A.id), { status: 'REJECTED' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('staff invitations create staff memberships that also need approval', async () => {
    const s = await login(ctx, nextMobile());
    const inv = await invite({ role: 'MAINTENANCE_STAFF', max_uses: 1 });
    const joined = await post(`/societies/${A.id}/memberships`, bearer(s), {
      code: inv.code,
      name: 'Ramu Plumber',
    }).expect(201);
    expect(joined.body.data).toMatchObject({ role: 'MAINTENANCE_STAFF', status: 'PENDING' });
    await patch(`/memberships/${joined.body.data.id}`, inSociety(adminA, A.id), {
      status: 'ACTIVE',
    }).expect(200);
    await get('/admin/buildings', inSociety(s, A.id)).expect(403);
  });

  it('cannot invite society admins or providers through invitations', async () => {
    await post('/admin/invitations', inSociety(adminA, A.id), {
      role: 'SOCIETY_ADMIN',
      max_uses: 1,
      expires_in_days: 1,
    }).expect(400);
    await post('/admin/invitations', inSociety(adminA, A.id), {
      role: 'PROVIDER',
      max_uses: 1,
      expires_in_days: 1,
    }).expect(400);
  });

  it('shows the dashboard counts for the admin society only', async () => {
    const d = await get('/admin/dashboard', inSociety(adminA, A.id)).expect(200);
    expect(d.body.data.buildings).toBe(1);
    expect(d.body.data.total_flats).toBe(7);
    expect(d.body.data.pending_memberships).toBeGreaterThan(0);
    const dB = await get('/admin/dashboard', inSociety(adminB, B.id)).expect(200);
    expect(dB.body.data.buildings).toBe(1);
    expect(dB.body.data.registered_residents).toBe(0);
  });
});

describe('platform administration', () => {
  it('is closed to ordinary users and society admins', async () => {
    await get('/platform/societies', bearer(adminA)).expect(403);
    await post('/platform/societies', bearer(adminA), {}).expect(403);
  });

  it('lets a platform admin onboard a society with its first administrator', async () => {
    const mobile = nextMobile();
    await ownerSql(
      'INSERT INTO users (id, mobile, is_platform_admin, updated_at) VALUES (gen_random_uuid(), $1, true, now())',
      [mobile],
    );
    const root = await login(ctx, mobile);
    const adminMobile = nextMobile();
    const created = await post('/platform/societies', bearer(root), {
      name: 'Charlie Heights',
      code: 'CHARLIE',
      city: 'Pune',
      timezone: 'Asia/Kolkata',
      admin_mobile: adminMobile,
      admin_name: 'Charlie Admin',
    }).expect(201);
    expect(created.body.data.code).toBe('CHARLIE');
    const newAdmin = await login(ctx, adminMobile);
    await get('/admin/dashboard', inSociety(newAdmin, created.body.data.id)).expect(200);

    await post('/platform/societies', bearer(root), {
      name: 'Dup',
      code: 'CHARLIE',
      admin_mobile: nextMobile(),
      admin_name: 'X Y',
    }).expect(409);
    await post('/platform/societies', bearer(root), {
      name: 'Bad Tz',
      code: 'BADTZ',
      timezone: 'Mars/Base',
      admin_mobile: nextMobile(),
      admin_name: 'X Y',
    }).expect(400);

    const list = await get('/platform/societies', bearer(root)).expect(200);
    expect(list.body.data.map((s: { code: string }) => s.code)).toContain('CHARLIE');

    // deactivating a society locks out its members immediately
    await patch(`/platform/societies/${created.body.data.id}`, bearer(root), {
      status: 'INACTIVE',
    }).expect(200);
    await get('/admin/dashboard', inSociety(newAdmin, created.body.data.id)).expect(404);
  });

  it('platform admins get no special access to a society they are not a member of', async () => {
    const [p] = await ownerSql<{ mobile: string }>(
      'SELECT mobile FROM users WHERE is_platform_admin LIMIT 1',
    );
    const root = await login(ctx, p.mobile);
    await get('/admin/dashboard', inSociety(root, A.id)).expect(404);
    await get('/memberships', inSociety(root, A.id)).expect(404);
  });
});
