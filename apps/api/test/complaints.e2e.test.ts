import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
let B: { id: string };
let adminA: Session;
let adminB: Session;
let flats: { id: string; flat_number: string }[];
let categoryId: string;

interface Person {
  s: Session;
  membershipId: string;
  h: Record<string, string>;
}
let asha: Person; // resident, flat 0
let ravi: Person; // resident, flat 1 (same society, different flat)
let staff1: Person;
let staff2: Person;
let bResident: Person; // in society B
let categoryB: string;

const api = (p: string) => `/api/v1${p}`;
const get = (p: string, h: Record<string, string>) => ctx.http().get(api(p)).set(h);
const post = (p: string, h: Record<string, string>, body: object = {}) =>
  ctx.http().post(api(p)).set(h).send(body);
const patch = (p: string, h: Record<string, string>, body: object) =>
  ctx.http().patch(api(p)).set(h).send(body);
const ids = (res: { body: { data: { id: string }[] } }) => res.body.data.map((x) => x.id);

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 2),
]);
const MP4 = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from('ftypmp42'),
  Buffer.alloc(64, 3),
]);

async function join(
  societyId: string,
  admin: Session,
  role: 'RESIDENT' | 'MAINTENANCE_STAFF',
  flatId: string | null,
  name: string,
): Promise<Person> {
  const inv = await post('/admin/invitations', inSociety(admin, societyId), {
    role,
    max_uses: 5,
    expires_in_days: 7,
  }).expect(201);
  const s = await login(ctx, nextMobile());
  const res = await post(`/societies/${societyId}/memberships`, bearer(s), {
    code: inv.body.data.code,
    ...(flatId ? { flat_id: flatId, relationship: 'TENANT' } : {}),
    name,
  }).expect(201);
  const membershipId = res.body.data.id as string;
  if (res.body.data.status !== 'ACTIVE') {
    await patch(`/memberships/${membershipId}`, inSociety(admin, societyId), {
      status: 'ACTIVE',
    }).expect(200);
  }
  return { s, membershipId, h: inSociety(s, societyId) };
}

const newComplaint = (
  p: Person,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) =>
  ctx
    .http()
    .post(api('/complaints'))
    .set({ ...p.h, ...headers })
    .send({
      category_id: categoryId,
      title: 'Water leaking in bathroom',
      description: 'Ceiling is dripping since morning',
      location_type: 'INSIDE_FLAT',
      priority: 'NORMAL',
      ...extra,
    });

async function upload(p: Person, bytes: Buffer, contentType: string, name = 'photo.jpg') {
  const pre = await post('/uploads/presign', p.h, {
    file_name: name,
    content_type: contentType,
    size_bytes: bytes.length,
  }).expect(201);
  const url = new URL(pre.body.data.upload_url);
  await ctx.http().put(url.pathname).set('Content-Type', contentType).send(bytes).expect(200);
  return pre.body.data.attachment_id as string;
}

async function toAssigned(c: string, assignee: Person) {
  await patch(`/complaints/${c}/status`, inSociety(adminA, A.id), {
    status: 'UNDER_REVIEW',
  }).expect(200);
  await patch(`/complaints/${c}/assign`, inSociety(adminA, A.id), {
    assignee_membership_id: assignee.membershipId,
  }).expect(200);
}
async function toResolved(c: string, staff: Person) {
  await toAssigned(c, staff);
  await patch(`/complaints/${c}/status`, staff.h, { status: 'IN_PROGRESS' }).expect(200);
  await patch(`/complaints/${c}/status`, staff.h, { status: 'RESOLVED' }).expect(200);
}

beforeAll(async () => {
  ctx = await createTestApp();
  const a = await createSociety(ctx, 'CMPA', nextMobile(), 'Admin A');
  const b = await createSociety(ctx, 'CMPB', nextMobile(), 'Admin B');
  A = a;
  B = b;
  const mob = async (id: string) =>
    (await ownerSql<{ mobile: string }>('SELECT mobile FROM users WHERE id = $1', [id]))[0].mobile;
  adminA = await login(ctx, await mob(a.admin_user_id));
  adminB = await login(ctx, await mob(b.admin_user_id));

  for (const [admin, soc, code] of [
    [adminA, A.id, 'T1'],
    [adminB, B.id, 'T9'],
  ] as const) {
    const bld = await post('/admin/buildings', inSociety(admin, soc), {
      name: 'Tower',
      code,
    }).expect(201);
    await post(`/admin/buildings/${bld.body.data.id}/flats/generate`, inSociety(admin, soc), {
      from_floor: 1,
      to_floor: 2,
      flats_per_floor: 2,
    }).expect(200);
  }
  flats = (await get('/admin/flats?limit=100', inSociety(adminA, A.id)).expect(200)).body.data;
  const flatsB = (await get('/admin/flats?limit=100', inSociety(adminB, B.id)).expect(200)).body
    .data;

  asha = await join(A.id, adminA, 'RESIDENT', flats[0].id, 'Asha Verma');
  ravi = await join(A.id, adminA, 'RESIDENT', flats[1].id, 'Ravi Kumar');
  staff1 = await join(A.id, adminA, 'MAINTENANCE_STAFF', null, 'Sunil Fixit');
  staff2 = await join(A.id, adminA, 'MAINTENANCE_STAFF', null, 'Mohan Fixit');
  bResident = await join(B.id, adminB, 'RESIDENT', flatsB[0].id, 'Bela Other');

  categoryId = (await get('/complaint-categories', asha.h).expect(200)).body.data[0].id;
  categoryB = (await get('/complaint-categories', bResident.h).expect(200)).body.data[0].id;
});
afterAll(() => ctx.app.close());
// Per-user creation/upload limits are tested on their own; keep them from interfering with other tests.
beforeEach(() =>
  ownerSql(
    "DELETE FROM rate_limit_events WHERE bucket IN ('complaint_create:user', 'upload_presign:user')",
  ),
);

describe('creating a complaint', () => {
  it('creates CMP numbers sequentially, in SUBMITTED, with an SLA due date and history', async () => {
    const r1 = await newComplaint(asha).expect(201);
    const r2 = await newComplaint(ravi, { priority: 'HIGH' }).expect(201);
    const n1 = Number(r1.body.data.complaint_number.slice(4));
    expect(r1.body.data.complaint_number).toMatch(/^CMP-\d{6}$/);
    expect(Number(r2.body.data.complaint_number.slice(4))).toBe(n1 + 1);
    expect(r1.body.data.status).toBe('SUBMITTED');
    const created = new Date(r1.body.data.created_at).getTime();
    expect(new Date(r1.body.data.due_at).getTime() - created).toBe(72 * 3600_000);
    expect(
      new Date(r2.body.data.due_at).getTime() - new Date(r2.body.data.created_at).getTime(),
    ).toBe(24 * 3600_000);

    const detail = await get(`/complaints/${r1.body.data.id}`, asha.h).expect(200);
    expect(detail.body.data.history).toHaveLength(1);
    expect(detail.body.data.history[0]).toMatchObject({
      from_status: null,
      to_status: 'SUBMITTED',
    });
  });

  it('shows the emergency notice for URGENT complaints', async () => {
    const r = await newComplaint(asha, { priority: 'URGENT', title: 'Gas smell' }).expect(201);
    expect(r.body.data.emergency_notice).toMatch(/emergency/i);
  });

  it('numbers stay unique under concurrent submissions', async () => {
    const rs = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        newComplaint(i % 2 ? asha : ravi, { title: `Concurrent ${i}` }),
      ),
    );
    expect(rs.map((r) => r.status)).toEqual([201, 201, 201, 201, 201, 201]);
    expect(new Set(rs.map((r) => r.body.data.complaint_number)).size).toBe(6);
  });

  it("validates input and rejects unknown fields and other societies' categories", async () => {
    await newComplaint(asha, { title: 'x' }).expect(400);
    await newComplaint(asha, { priority: 'BLOCKER' }).expect(400);
    await newComplaint(asha, { status: 'CLOSED' }).expect(400);
    const cross = await newComplaint(asha, { category_id: categoryB }).expect(400);
    expect(cross.body.error.code).toBe('INVALID_REFERENCE');
  });

  it('staff cannot create complaints', async () => {
    await newComplaint(staff1).expect(403);
  });

  it('Idempotency-Key: a retry returns the same complaint and creates nothing new', async () => {
    const key = 'retry-key-0001';
    const first = await newComplaint(
      asha,
      { title: 'Idempotent one' },
      { 'Idempotency-Key': key },
    ).expect(201);
    const second = await newComplaint(
      asha,
      { title: 'Idempotent one' },
      { 'Idempotency-Key': key },
    ).expect(201);
    expect(second.body.data.id).toBe(first.body.data.id);
    const [{ n }] = await ownerSql<{ n: string }>(
      "SELECT count(*) n FROM complaints WHERE title = 'Idempotent one'",
    );
    expect(Number(n)).toBe(1);
    const reused = await newComplaint(
      asha,
      { title: 'Different body' },
      { 'Idempotency-Key': key },
    ).expect(422);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    await newComplaint(asha, {}, { 'Idempotency-Key': 'x' }).expect(400);
  });

  it('notifies admins with the number only, never the complaint text', async () => {
    const r = await newComplaint(asha, {
      title: 'SECRETWORD private matter',
      description: 'SECRETWORD details here',
    }).expect(201);
    const rows = await ownerSql<{ message: string; title: string; user_id: string }>(
      "SELECT message, title, user_id FROM notifications WHERE reference_id = $1 AND type = 'COMPLAINT_CREATED'",
      [r.body.data.id],
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const n of rows) expect(`${n.title} ${n.message}`).not.toMatch(/SECRETWORD/);
    expect(rows.every((n) => n.user_id !== asha.s.userId)).toBe(true);
    const mine = await get('/notifications/unread-count', inSociety(adminA, A.id)).expect(200);
    expect(mine.body.data.count).toBeGreaterThan(0);
  });
});

describe('visibility and permissions', () => {
  let ashaC: string;
  let raviC: string;
  beforeAll(async () => {
    ashaC = (await newComplaint(asha, { title: 'Asha private' }).expect(201)).body.data.id;
    raviC = (await newComplaint(ravi, { title: 'Ravi private' }).expect(201)).body.data.id;
  });

  it('a resident lists only their own complaints, even though others exist in the society', async () => {
    const list = await get('/complaints?limit=100', asha.h).expect(200);
    const titles = list.body.data.map((c: { title: string }) => c.title);
    expect(titles).toContain('Asha private');
    expect(titles).not.toContain('Ravi private');
  });

  it("another resident (same society) gets 404 on someone else's complaint, for every action", async () => {
    await get(`/complaints/${ashaC}`, ravi.h).expect(404);
    await get(`/complaints/${ashaC}/history`, ravi.h).expect(404);
    await post(`/complaints/${ashaC}/comments`, ravi.h, { body: 'hi there' }).expect(404);
    await post(`/complaints/${ashaC}/confirm`, ravi.h).expect(404);
    await post(`/complaints/${ashaC}/reopen`, ravi.h, { reason: 'because' }).expect(404);
  });

  it('a resident from another society gets 404', async () => {
    await get(`/complaints/${ashaC}`, bResident.h).expect(404);
    await get(`/complaints/${ashaC}`, inSociety(bResident.s, A.id)).expect(404);
    const list = await get('/complaints?limit=100', bResident.h).expect(200);
    expect(list.body.data).toHaveLength(0);
  });

  it('residents cannot use admin or staff actions', async () => {
    await patch(`/complaints/${ashaC}/assign`, asha.h, {
      assignee_membership_id: staff1.membershipId,
    }).expect(403);
    await patch(`/complaints/${ashaC}/status`, asha.h, { status: 'RESOLVED' }).expect(403);
    await patch(`/complaints/${ashaC}/priority`, asha.h, { priority: 'URGENT' }).expect(403);
    await get('/admin/audit-logs', asha.h).expect(403);
    await get('/admin/complaint-stats', asha.h).expect(403);
    await patch('/admin/complaint-settings', asha.h, { reopen_window_days: 30 }).expect(403);
    await post('/admin/complaint-categories', asha.h, { name: 'Sneaky' }).expect(403);
  });

  it('admin sees every complaint in the society, and none from another society', async () => {
    const all = ids(await get('/complaints?limit=100', inSociety(adminA, A.id)).expect(200));
    expect(all).toEqual(expect.arrayContaining([ashaC, raviC]));
    await get(`/complaints/${ashaC}`, inSociety(adminB, B.id)).expect(404);
  });

  it('staff see only complaints assigned to them, and cannot take over others', async () => {
    expect((await get('/complaints', staff1.h).expect(200)).body.data).toHaveLength(0);
    await get(`/complaints/${ashaC}`, staff1.h).expect(404);
    await toAssigned(ashaC, staff1);
    expect(ids(await get('/complaints', staff1.h).expect(200))).toEqual([ashaC]);
    await get(`/complaints/${ashaC}`, staff2.h).expect(404);
    await patch(`/complaints/${ashaC}/status`, staff2.h, { status: 'IN_PROGRESS' }).expect(404);
    await patch(`/complaints/${ashaC}/assign`, staff1.h, {
      assignee_membership_id: staff1.membershipId,
    }).expect(403);
  });

  it('staff see name and flat but not mobile; residents never see staff mobile', async () => {
    const asStaff = await get(`/complaints/${ashaC}`, staff1.h).expect(200);
    expect(asStaff.body.data.resident.name).toBe('Asha Verma');
    expect(asStaff.body.data.resident.flat).toMatch(/Tower/);
    expect(JSON.stringify(asStaff.body.data)).not.toContain(asha.s.mobile);
    const asAdmin = await get(`/complaints/${ashaC}`, inSociety(adminA, A.id)).expect(200);
    expect(asAdmin.body.data.resident.mobile).toBe(asha.s.mobile);
    const asResident = await get(`/complaints/${ashaC}`, asha.h).expect(200);
    expect(JSON.stringify(asResident.body.data)).not.toContain(staff1.s.mobile);
    expect(asResident.body.data.assignee.name).toBe('Sunil');
  });

  it('unauthenticated requests get 401', async () => {
    await ctx.http().get(api('/complaints')).expect(401);
    await ctx
      .http()
      .get(api(`/complaints/${ashaC}`))
      .set('X-Society-Id', A.id)
      .expect(401);
  });
});

describe('lifecycle', () => {
  it('runs the vertical slice: submit -> review -> assign -> work -> resolve -> confirm -> rate', async () => {
    const c = (await newComplaint(asha, { title: 'Full journey' }).expect(201)).body.data.id;
    await toResolved(c, staff1);

    let d = (await get(`/complaints/${c}`, asha.h).expect(200)).body.data;
    expect(d.status).toBe('RESOLVED');
    expect(d.allowed).toMatchObject({
      can_confirm: true,
      can_reopen: true,
      can_give_feedback: false,
    });

    await post(`/complaints/${c}/feedback`, asha.h, { rating: 5 }).expect(409);
    await post(`/complaints/${c}/confirm`, asha.h).expect(200);
    d = (await get(`/complaints/${c}`, asha.h).expect(200)).body.data;
    expect(d.status).toBe('CLOSED');
    expect(d.closed_at).toBeTruthy();
    expect(d.history.map((h: { to_status: string }) => h.to_status)).toEqual([
      'SUBMITTED',
      'UNDER_REVIEW',
      'ASSIGNED',
      'IN_PROGRESS',
      'RESOLVED',
      'CLOSED',
    ]);

    await post(`/complaints/${c}/feedback`, asha.h, { rating: 4, comment: 'Quick fix' }).expect(
      201,
    );
    await post(`/complaints/${c}/feedback`, asha.h, { rating: 1 }).expect(409);
    await post(`/complaints/${c}/feedback`, asha.h, { rating: 9 }).expect(400);
    expect((await get(`/complaints/${c}`, asha.h)).body.data.feedback).toMatchObject({
      rating: 4,
      comment: 'Quick fix',
    });

    await post(`/complaints/${c}/comments`, asha.h, { body: 'more words' }).expect(409);
    await patch(`/complaints/${c}/status`, inSociety(adminA, A.id), {
      status: 'IN_PROGRESS',
    }).expect(409);
    await post(`/complaints/${c}/reopen`, asha.h, { reason: 'It is back' }).expect(409);
  });

  it('rejects invalid transitions and the dedicated-endpoint statuses', async () => {
    const c = (await newComplaint(asha).expect(201)).body.data.id;
    const admin = inSociety(adminA, A.id);
    const bad = await patch(`/complaints/${c}/status`, admin, { status: 'RESOLVED' }).expect(409);
    expect(bad.body.error.code).toBe('INVALID_TRANSITION');
    const closed = await patch(`/complaints/${c}/status`, admin, { status: 'CLOSED' }).expect(400);
    expect(closed.body.error.code).toBe('USE_DEDICATED_ENDPOINT');
    await patch(`/complaints/${c}/status`, admin, { status: 'ASSIGNED' }).expect(400);
    await patch(`/complaints/${c}/assign`, admin, {
      assignee_membership_id: staff1.membershipId,
    }).expect(409);
  });

  it('assignment only accepts active staff/admin of this society', async () => {
    const c = (await newComplaint(asha).expect(201)).body.data.id;
    const admin = inSociety(adminA, A.id);
    await patch(`/complaints/${c}/status`, admin, { status: 'UNDER_REVIEW' }).expect(200);
    await patch(`/complaints/${c}/assign`, admin, {
      assignee_membership_id: ravi.membershipId,
    }).expect(400);
    await patch(`/complaints/${c}/assign`, admin, {
      assignee_membership_id: bResident.membershipId,
    }).expect(400);
    await patch(`/complaints/${c}/assign`, admin, {
      assignee_membership_id: staff1.membershipId,
    }).expect(200);
    await patch(`/complaints/${c}/assign`, admin, {
      assignee_membership_id: staff2.membershipId,
    }).expect(200);
    await get(`/complaints/${c}`, staff1.h).expect(404);
    await get(`/complaints/${c}`, staff2.h).expect(200);
  });

  it('ON_HOLD and REJECTED require a reason', async () => {
    const c = (await newComplaint(asha).expect(201)).body.data.id;
    const admin = inSociety(adminA, A.id);
    await toAssigned(c, staff1);
    await patch(`/complaints/${c}/status`, staff1.h, { status: 'IN_PROGRESS' }).expect(200);
    const noReason = await patch(`/complaints/${c}/status`, staff1.h, { status: 'ON_HOLD' }).expect(
      400,
    );
    expect(noReason.body.error.code).toBe('REASON_REQUIRED');
    await patch(`/complaints/${c}/status`, staff1.h, {
      status: 'ON_HOLD',
      reason: 'Waiting for a part',
    }).expect(200);
    const d = (await get(`/complaints/${c}`, asha.h)).body.data;
    expect(d.history.at(-1)).toMatchObject({ to_status: 'ON_HOLD', reason: 'Waiting for a part' });

    const c2 = (await newComplaint(asha).expect(201)).body.data.id;
    await patch(`/complaints/${c2}/status`, admin, { status: 'UNDER_REVIEW' }).expect(200);
    await patch(`/complaints/${c2}/status`, admin, { status: 'REJECTED' }).expect(400);
    await patch(`/complaints/${c2}/status`, admin, {
      status: 'REJECTED',
      reason: 'Not a society matter',
    }).expect(200);
  });

  it('concurrent conflicting transitions: exactly one wins, history has no duplicate', async () => {
    const c = (await newComplaint(asha).expect(201)).body.data.id;
    const admin = inSociety(adminA, A.id);
    await patch(`/complaints/${c}/status`, admin, { status: 'UNDER_REVIEW' }).expect(200);
    const [x, y] = await Promise.all([
      patch(`/complaints/${c}/assign`, admin, { assignee_membership_id: staff1.membershipId }),
      patch(`/complaints/${c}/status`, admin, { status: 'REJECTED', reason: 'dup' }),
    ]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    const rows = await ownerSql(
      'SELECT 1 FROM complaint_status_history WHERE complaint_id = $1 AND from_status = $2',
      [c, 'UNDER_REVIEW'],
    );
    expect(rows).toHaveLength(1);
  });

  it('priority change recalculates the due date from creation, and is audited', async () => {
    const c = (await newComplaint(asha).expect(201)).body.data;
    const res = await patch(`/complaints/${c.id}/priority`, inSociety(adminA, A.id), {
      priority: 'URGENT',
    }).expect(200);
    expect(new Date(res.body.data.due_at).getTime() - new Date(c.created_at).getTime()).toBe(
      4 * 3600_000,
    );
    const audit = await ownerSql('SELECT 1 FROM audit_logs WHERE entity_id = $1 AND action = $2', [
      c.id,
      'COMPLAINT_PRIORITY_CHANGED',
    ]);
    expect(audit).toHaveLength(1);
  });
});

describe('reopen window and confirmation', () => {
  it('reopens within the window, with a reason; the assignee is told', async () => {
    const c = (await newComplaint(asha).expect(201)).body.data.id;
    await toResolved(c, staff1);
    await post(`/complaints/${c}/reopen`, asha.h, {}).expect(400);
    await post(`/complaints/${c}/reopen`, asha.h, { reason: 'Still leaking' }).expect(200);
    const d = (await get(`/complaints/${c}`, asha.h)).body.data;
    expect(d.status).toBe('REOPENED');
    expect(d.resolved_at).toBeNull();
    const notes = await ownerSql(
      'SELECT 1 FROM notifications WHERE reference_id = $1 AND user_id = $2 AND message LIKE $3',
      [c, staff1.s.userId, '%Reopened%'],
    );
    expect(notes.length).toBeGreaterThan(0);
  });

  it('refuses to reopen after the window has passed', async () => {
    const c = (await newComplaint(asha).expect(201)).body.data.id;
    await toResolved(c, staff1);
    await ownerSql("UPDATE complaints SET resolved_at = now() - interval '30 days' WHERE id = $1", [
      c,
    ]);
    const r = await post(`/complaints/${c}/reopen`, asha.h, { reason: 'Too late' }).expect(409);
    expect(r.body.error.code).toBe('REOPEN_WINDOW_CLOSED');
    expect((await get(`/complaints/${c}`, asha.h)).body.data.allowed.can_reopen).toBe(false);
    await post(`/complaints/${c}/confirm`, asha.h).expect(200);
  });

  it("neither admin nor staff can confirm on the resident's behalf", async () => {
    const c = (await newComplaint(asha).expect(201)).body.data.id;
    await toResolved(c, staff1);
    await post(`/complaints/${c}/confirm`, inSociety(adminA, A.id)).expect(403);
    await post(`/complaints/${c}/confirm`, staff1.h).expect(403);
  });
});

describe('comments', () => {
  it('internal notes are invisible to the resident, in every response', async () => {
    const c = (await newComplaint(asha).expect(201)).body.data.id;
    const admin = inSociety(adminA, A.id);
    await post(`/complaints/${c}/comments`, admin, {
      body: 'INTERNALONLY check with plumber',
      visibility: 'ADMIN_INTERNAL',
    }).expect(201);
    await post(`/complaints/${c}/comments`, admin, { body: 'We are on it' }).expect(201);
    await post(`/complaints/${c}/comments`, asha.h, { body: 'Thank you' }).expect(201);

    const asResident = await get(`/complaints/${c}`, asha.h).expect(200);
    expect(JSON.stringify(asResident.body)).not.toContain('INTERNALONLY');
    expect(asResident.body.data.comments.map((m: { body: string }) => m.body)).toEqual([
      'We are on it',
      'Thank you',
    ]);
    const asAdmin = await get(`/complaints/${c}`, admin).expect(200);
    expect(asAdmin.body.data.comments).toHaveLength(3);

    await post(`/complaints/${c}/comments`, asha.h, {
      body: 'x y z',
      visibility: 'ADMIN_INTERNAL',
    }).expect(403);
    const toResident = await ownerSql(
      'SELECT 1 FROM notifications WHERE reference_id = $1 AND user_id = $2 AND type = $3',
      [c, asha.s.userId, 'COMPLAINT_COMMENT'],
    );
    expect(toResident).toHaveLength(1); // only the visible admin comment notified them
  });

  it('hides staff identities from residents in the timeline', async () => {
    const c = (await newComplaint(asha).expect(201)).body.data.id;
    await toResolved(c, staff1);
    const d = (await get(`/complaints/${c}`, asha.h)).body.data;
    for (const h of d.history) expect(['You', 'Society office', 'System']).toContain(h.by);
    const a = (await get(`/complaints/${c}`, inSociety(adminA, A.id))).body.data;
    expect(a.history.some((h: { by: string }) => h.by.includes('Sunil'))).toBe(true);
  });
});

describe('attachments', () => {
  it('uploads via signed URL, attaches, and serves through short-lived links', async () => {
    const a1 = await upload(asha, JPEG, 'image/jpeg');
    const a2 = await upload(asha, PNG, 'image/png', 'shot.png');
    const c = await newComplaint(asha, { attachment_ids: [a1, a2] }).expect(201);
    const d = (await get(`/complaints/${c.body.data.id}`, asha.h)).body.data;
    expect(d.attachments).toHaveLength(2);
    expect(d.attachments[0]).toMatchObject({ kind: 'image', content_type: 'image/jpeg' });

    const link = (await get(`/attachments/${a1}/url`, asha.h).expect(200)).body.data;
    expect(link.expires_in).toBeLessThanOrEqual(300);
    const file = await ctx.http().get(new URL(link.url).pathname).expect(200);
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(file.body as Buffer, JPEG)).toBe(0);

    await get(`/attachments/${a1}/url`, ravi.h).expect(404);
    await get(`/attachments/${a1}/url`, bResident.h).expect(404);
    await ctx
      .http()
      .get(new URL(link.url).pathname + 'x')
      .expect(403);
  });

  it('staff can open attachments of their assigned complaint only', async () => {
    const a1 = await upload(asha, JPEG, 'image/jpeg');
    const c = (await newComplaint(asha, { attachment_ids: [a1] }).expect(201)).body.data.id;
    await get(`/attachments/${a1}/url`, staff1.h).expect(404);
    await toAssigned(c, staff1);
    await get(`/attachments/${a1}/url`, staff1.h).expect(200);
    await get(`/attachments/${a1}/url`, staff2.h).expect(404);
  });

  it('rejects disallowed types and sizes at presign', async () => {
    await post('/uploads/presign', asha.h, {
      file_name: 'x.exe',
      content_type: 'application/x-msdownload',
      size_bytes: 100,
    }).expect(400);
    await post('/uploads/presign', asha.h, {
      file_name: 'x.svg',
      content_type: 'image/svg+xml',
      size_bytes: 100,
    }).expect(400);
    const big = await post('/uploads/presign', asha.h, {
      file_name: 'x.jpg',
      content_type: 'image/jpeg',
      size_bytes: 11 * 1024 * 1024,
    }).expect(400);
    expect(big.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects a file whose real type differs from the declared one', async () => {
    const pre = await post('/uploads/presign', asha.h, {
      file_name: 'evil.jpg',
      content_type: 'image/jpeg',
      size_bytes: 25,
    }).expect(201);
    await ctx
      .http()
      .put(new URL(pre.body.data.upload_url).pathname)
      .set('Content-Type', 'image/jpeg')
      .send(Buffer.from('<script>alert(1)</script>'))
      .expect(415);
    const claim = await newComplaint(asha, {
      attachment_ids: [pre.body.data.attachment_id],
    }).expect(400);
    expect(claim.body.error.code).toBe('INVALID_ATTACHMENT');
  });

  it('rejects an oversize upload body even when the declared size was small', async () => {
    const pre = await post('/uploads/presign', asha.h, {
      file_name: 'a.jpg',
      content_type: 'image/jpeg',
      size_bytes: 10,
    }).expect(201);
    const huge = Buffer.concat([JPEG, Buffer.alloc(11 * 1024 * 1024, 7)]);
    // The server may answer 413 or cut the connection while the client is still sending; both mean refused.
    const status = await ctx
      .http()
      .put(new URL(pre.body.data.upload_url).pathname)
      .set('Content-Type', 'image/jpeg')
      .send(huge)
      .then(
        (r) => r.status,
        () => 'reset',
      );
    expect([413, 'reset']).toContain(status);
    const claim = await newComplaint(asha, {
      attachment_ids: [pre.body.data.attachment_id],
    }).expect(400);
    expect(claim.body.error.code).toBe('INVALID_ATTACHMENT');
  });

  it("refuses attachments never uploaded, someone else's, other-society, or reused", async () => {
    const pre = await post('/uploads/presign', asha.h, {
      file_name: 'a.jpg',
      content_type: 'image/jpeg',
      size_bytes: 10,
    }).expect(201);
    await newComplaint(asha, { attachment_ids: [pre.body.data.attachment_id] }).expect(400);

    const mine = await upload(asha, JPEG, 'image/jpeg');
    await newComplaint(ravi, { attachment_ids: [mine] }).expect(400);
    await newComplaint(bResident, { category_id: categoryB, attachment_ids: [mine] }).expect(400);
    await newComplaint(asha, { attachment_ids: [mine] }).expect(201);
    await newComplaint(asha, { attachment_ids: [mine] }).expect(400);
    await newComplaint(asha, { attachment_ids: ['00000000-0000-4000-8000-000000000000'] }).expect(
      400,
    );
  });

  it('enforces at most 1 video and 8 files per complaint', async () => {
    const v1 = await upload(asha, MP4, 'video/mp4', 'a.mp4');
    const v2 = await upload(asha, MP4, 'video/mp4', 'b.mp4');
    const r = await newComplaint(asha, { attachment_ids: [v1, v2] }).expect(400);
    expect(r.body.error.message).toMatch(/one video/i);
    await newComplaint(asha, { attachment_ids: [v1] }).expect(201);

    const imgs: string[] = [];
    for (let i = 0; i < 9; i++) imgs.push(await upload(asha, JPEG, 'image/jpeg'));
    await newComplaint(asha, { attachment_ids: imgs }).expect(400);
    const c = (await newComplaint(asha, { attachment_ids: imgs.slice(0, 8) }).expect(201)).body.data
      .id;
    await post(`/complaints/${c}/attachments`, asha.h, { attachment_ids: [imgs[8]] }).expect(400);
  });

  it('adds evidence to an existing complaint, but not to a closed one', async () => {
    const c = (await newComplaint(asha).expect(201)).body.data.id;
    const a = await upload(asha, JPEG, 'image/jpeg');
    await post(`/complaints/${c}/attachments`, asha.h, { attachment_ids: [a] }).expect(200);
    await toResolved(c, staff1);
    await post(`/complaints/${c}/confirm`, asha.h).expect(200);
    const late = await upload(asha, JPEG, 'image/jpeg');
    await post(`/complaints/${c}/attachments`, asha.h, { attachment_ids: [late] }).expect(409);
  });

  it('sanitises file names and keeps keys inside the society prefix', async () => {
    const pre = await post('/uploads/presign', asha.h, {
      file_name: '../../etc/passwd.jpg',
      content_type: 'image/jpeg',
      size_bytes: JPEG.length,
    }).expect(201);
    const [row] = await ownerSql<{ file_key: string; file_name: string }>(
      'SELECT file_key, file_name FROM attachments WHERE id = $1',
      [pre.body.data.attachment_id],
    );
    expect(row.file_key.startsWith(`${A.id}/`)).toBe(true);
    expect(row.file_key).not.toContain('..');
    expect(row.file_name).not.toMatch(/[\\/]/);
  });
});

describe('filters, search and pagination', () => {
  it('filters by tab, status, priority, text, overdue and unassigned', async () => {
    const c = (
      await newComplaint(ravi, { title: 'Findable lift noise', priority: 'HIGH' }).expect(201)
    ).body.data;
    expect(ids(await get('/complaints?tab=open&limit=100', ravi.h).expect(200))).toContain(c.id);
    expect(ids(await get('/complaints?tab=closed&limit=100', ravi.h).expect(200))).not.toContain(
      c.id,
    );
    expect(ids(await get('/complaints?q=findable&priority=HIGH', ravi.h).expect(200))).toEqual([
      c.id,
    ]);
    expect(
      (await get(`/complaints?q=${c.complaint_number}`, ravi.h).expect(200)).body.data,
    ).toHaveLength(1);
    expect(
      (await get('/complaints?priority=URGENT&q=findable', ravi.h).expect(200)).body.data,
    ).toHaveLength(0);
    await get('/complaints?status=NOPE', ravi.h).expect(400);

    const admin = inSociety(adminA, A.id);
    expect(ids(await get('/complaints?overdue=true&limit=100', admin).expect(200))).not.toContain(
      c.id,
    );
    await ownerSql("UPDATE complaints SET due_at = now() - interval '1 hour' WHERE id = $1", [
      c.id,
    ]);
    const after = (await get('/complaints?overdue=true&limit=100', admin).expect(200)).body.data;
    expect(after.find((x: { id: string }) => x.id === c.id)?.is_overdue).toBe(true);
    expect(ids(await get('/complaints?unassigned=true&limit=100', admin).expect(200))).toContain(
      c.id,
    );
  });

  it('pages newest first without gaps or repeats', async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 50; i++) {
      const res = await get(
        `/complaints?limit=5${cursor ? `&cursor=${cursor}` : ''}`,
        asha.h,
      ).expect(200);
      seen.push(...ids(res));
      cursor = res.body.meta.next_cursor ?? undefined;
      if (!cursor) break;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBeGreaterThan(10);
    expect([...seen].sort().reverse()).toEqual(seen);
    await get('/complaints?cursor=garbage', asha.h).expect(400);
  });
});

describe('admin: categories, settings, audit, stats', () => {
  it('manages categories; deactivated ones disappear from the resident form', async () => {
    const admin = inSociety(adminA, A.id);
    const c = (await post('/admin/complaint-categories', admin, { name: 'Rooftop' }).expect(201))
      .body.data;
    await post('/admin/complaint-categories', admin, { name: 'rooftop' }).expect(409);
    expect(ids(await get('/complaint-categories', asha.h))).toContain(c.id);
    await patch(`/admin/complaint-categories/${c.id}`, admin, { is_active: false }).expect(200);
    expect(ids(await get('/complaint-categories', asha.h))).not.toContain(c.id);
    expect(ids(await get('/admin/complaint-categories', admin))).toContain(c.id);
    await newComplaint(asha, { category_id: c.id }).expect(400);
    await patch(`/admin/complaint-categories/${categoryB}`, admin, { name: 'Hijack' }).expect(404);
  });

  it('SLA override and reopen window apply to new complaints; bad values are rejected', async () => {
    const admin = inSociety(adminB, B.id);
    await patch('/admin/complaint-settings', admin, {
      sla: { NORMAL: { responseMinutes: 10, resolutionMinutes: 5 } },
    }).expect(400);
    await patch('/admin/complaint-settings', admin, { reopen_window_days: 365 }).expect(400);
    const sla = {
      NORMAL: { responseMinutes: 60, resolutionMinutes: 120 },
      HIGH: { responseMinutes: 30, resolutionMinutes: 60 },
      URGENT: { responseMinutes: 10, resolutionMinutes: 30 },
    };
    const s = await patch('/admin/complaint-settings', admin, {
      sla,
      reopen_window_days: 2,
    }).expect(200);
    expect(s.body.data).toMatchObject({ reopen_window_days: 2, sla_is_default: false });
    const c = (await newComplaint(bResident, { category_id: categoryB }).expect(201)).body.data;
    expect(new Date(c.due_at).getTime() - new Date(c.created_at).getTime()).toBe(120 * 60_000);
  });

  it('audit log lists changes with actor names, only for the own society, admin only', async () => {
    const logs = await get('/admin/audit-logs?limit=100', inSociety(adminA, A.id)).expect(200);
    expect(logs.body.data.length).toBeGreaterThan(0);
    expect(logs.body.data.some((l: { action: string }) => l.action === 'COMPLAINT_CREATED')).toBe(
      true,
    );
    expect(logs.body.data.every((l: { actor: string }) => typeof l.actor === 'string')).toBe(true);
    const idsA = new Set(ids(logs));
    const logsB = await get('/admin/audit-logs?limit=100', inSociety(adminB, B.id)).expect(200);
    expect(ids(logsB).some((i) => idsA.has(i))).toBe(false);
    await get('/admin/audit-logs', staff1.h).expect(403);
    const [{ n }] = await ownerSql<{ n: string }>(
      "SELECT count(*) n FROM audit_logs WHERE after::text LIKE '%SECRETWORD%' OR after::text LIKE '%Ceiling is dripping%'",
    );
    expect(Number(n)).toBe(0);
  });

  it('KPI stats reflect the society', async () => {
    const s = (await get('/admin/complaint-stats', inSociety(adminA, A.id)).expect(200)).body.data;
    expect(s.open).toBeGreaterThan(0);
    expect(s.closed).toBeGreaterThan(0);
    expect(s.average_rating).toBeGreaterThan(0);
  });

  it('assignee list names staff without exposing mobiles', async () => {
    const res = await get('/admin/assignees', inSociety(adminA, A.id)).expect(200);
    const names = res.body.data.map((a: { name: string }) => a.name);
    expect(names).toEqual(expect.arrayContaining(['Sunil Fixit', 'Mohan Fixit']));
    expect(JSON.stringify(res.body)).not.toContain(staff1.s.mobile);
  });
});

describe('notifications', () => {
  it('delivers status updates to the resident once, and supports read / read-all', async () => {
    const c = (await newComplaint(ravi, { title: 'Notify me' }).expect(201)).body.data.id;
    await patch(`/complaints/${c}/status`, inSociety(adminA, A.id), {
      status: 'UNDER_REVIEW',
    }).expect(200);
    const all = (await get('/notifications?unread=true&limit=100', ravi.h).expect(200)).body.data;
    const list = all.filter((n: { reference_id: string }) => n.reference_id === c);
    expect(list).toHaveLength(1);
    expect(list[0].message).toBe('Status: Under review');
    const unread = (await get('/notifications/unread-count', ravi.h)).body.data.count;
    await patch(`/notifications/${list[0].id}/read`, ravi.h, {}).expect(200);
    expect((await get('/notifications/unread-count', ravi.h)).body.data.count).toBe(unread - 1);
    await patch(`/notifications/${list[0].id}/read`, asha.h, {}).expect(404);
    await post('/notifications/read-all', ravi.h).expect(200);
    expect((await get('/notifications/unread-count', ravi.h)).body.data.count).toBe(0);
  });

  it('never creates duplicate notifications for the same event', async () => {
    const dupes = await ownerSql(
      'SELECT user_id, dedupe_key, count(*) FROM notifications GROUP BY user_id, dedupe_key HAVING count(*) > 1',
    );
    expect(dupes).toHaveLength(0);
  });
});

describe('rate limiting', () => {
  it('limits complaint creation per user', async () => {
    const spam = await join(A.id, adminA, 'RESIDENT', flats[2].id, 'Spammer');
    let limited = 0;
    for (let i = 0; i < 32; i++) {
      const r = await newComplaint(spam, { title: `Spam ${i}` });
      if (r.status === 429) limited++;
    }
    expect(limited).toBeGreaterThanOrEqual(2);
  });
});
