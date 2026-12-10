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
let adminA: Session; // authorised handler (the society's first admin)
let adminB: Session;
let flatsA: { id: string; flat_number: string }[];
let flatsB: { id: string }[];

interface Person {
  s: Session;
  membershipId: string;
  h: Record<string, string>;
}
let h1: Person; // handler 1 (first admin)
let h2: Person; // second admin, NOT a handler to start with
let h3: Person; // third admin, made a handler in the test
let asha: Person; // resident, flat 0 (usual reporter)
let ravi: Person; // resident, flat 1 (usual subject of complaints)
let meena: Person; // resident, flat 2
let sec: Person;
let staff: Person;
let bResident: Person;
let bAdmin: Person;

const api = (p: string) => `/api/v1${p}`;
const get = (p: string, h: Record<string, string>) => ctx.http().get(api(p)).set(h);
const post = (p: string, h: Record<string, string>, body: object = {}) =>
  ctx.http().post(api(p)).set(h).send(body);
const patch = (p: string, h: Record<string, string>, body: object) =>
  ctx.http().patch(api(p)).set(h).send(body);

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);

async function join(
  societyId: string,
  admin: Session,
  role: 'RESIDENT' | 'SECURITY' | 'MAINTENANCE_STAFF',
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

/** There is no API to invite a second admin yet, so arrange one directly in the database. */
async function addAdmin(societyId: string, name: string): Promise<Person> {
  const s = await login(ctx, nextMobile());
  await ownerSql('UPDATE users SET name = $1 WHERE id = $2', [name, s.userId]);
  const rows = await ownerSql<{ id: string }>(
    `INSERT INTO memberships (id, society_id, user_id, role, status, updated_at)
     VALUES (gen_random_uuid(), $1, $2, 'SOCIETY_ADMIN', 'ACTIVE', now()) RETURNING id`,
    [societyId, s.userId],
  );
  return { s, membershipId: rows[0].id, h: inSociety(s, societyId) };
}

const newCase = (p: Person, extra: Record<string, unknown> = {}, headers = {}) =>
  ctx
    .http()
    .post(api('/neighbour-complaints'))
    .set({ ...p.h, ...headers })
    .send({
      category: 'NOISE',
      description: 'Loud music every night after midnight from the flat above',
      ...extra,
    });

async function upload(p: Person, bytes: Buffer, contentType = 'image/jpeg') {
  const pre = await post('/uploads/presign', p.h, {
    file_name: 'evidence.jpg',
    content_type: contentType,
    size_bytes: bytes.length,
  }).expect(201);
  const url = new URL(pre.body.data.upload_url);
  await ctx.http().put(url.pathname).set('Content-Type', contentType).send(bytes).expect(200);
  return pre.body.data.attachment_id as string;
}

/** A case taken to UNDER_REVIEW and assigned to `to`. */
async function assigned(reporter: Person, to: Person, extra: Record<string, unknown> = {}) {
  const id = (await newCase(reporter, extra).expect(201)).body.data.id as string;
  await patch(`/neighbour-complaints/${id}/status`, h1.h, { status: 'UNDER_REVIEW' }).expect(200);
  await patch(`/neighbour-complaints/${id}/assign`, to.h, {
    assignee_membership_id: to.membershipId,
  }).expect(200);
  return id;
}

beforeAll(async () => {
  ctx = await createTestApp();
  const a = await createSociety(ctx, 'NBRA', nextMobile(), 'Admin A');
  const b = await createSociety(ctx, 'NBRB', nextMobile(), 'Admin B');
  A = a;
  B = b;
  const mob = async (id: string) =>
    (await ownerSql<{ mobile: string }>('SELECT mobile FROM users WHERE id = $1', [id]))[0].mobile;
  adminA = await login(ctx, await mob(a.admin_user_id));
  adminB = await login(ctx, await mob(b.admin_user_id));

  for (const [admin, soc, code] of [
    [adminA, A.id, 'N1'],
    [adminB, B.id, 'N9'],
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
  flatsA = (await get('/admin/flats?limit=100', inSociety(adminA, A.id)).expect(200)).body.data;
  flatsB = (await get('/admin/flats?limit=100', inSociety(adminB, B.id)).expect(200)).body.data;

  const m1 = (
    await ownerSql<{ id: string }>(
      "SELECT id FROM memberships WHERE society_id = $1 AND role = 'SOCIETY_ADMIN'",
      [A.id],
    )
  )[0].id;
  h1 = { s: adminA, membershipId: m1, h: inSociety(adminA, A.id) };
  h2 = await addAdmin(A.id, 'Second Admin');
  h3 = await addAdmin(A.id, 'Third Admin');
  asha = await join(A.id, adminA, 'RESIDENT', flatsA[0].id, 'Asha Verma');
  ravi = await join(A.id, adminA, 'RESIDENT', flatsA[1].id, 'Ravi Kumar');
  meena = await join(A.id, adminA, 'RESIDENT', flatsA[2].id, 'Meena Shah');
  sec = await join(A.id, adminA, 'SECURITY', null, 'Gopal Guard');
  staff = await join(A.id, adminA, 'MAINTENANCE_STAFF', null, 'Sunil Fixit');
  bResident = await join(B.id, adminB, 'RESIDENT', flatsB[0].id, 'Bela Other');
  const mb = (
    await ownerSql<{ id: string }>(
      "SELECT id FROM memberships WHERE society_id = $1 AND role = 'SOCIETY_ADMIN'",
      [B.id],
    )
  )[0].id;
  bAdmin = { s: adminB, membershipId: mb, h: inSociety(adminB, B.id) };
});
afterAll(() => ctx.app.close());
beforeEach(() =>
  ownerSql(
    "DELETE FROM rate_limit_events WHERE bucket IN ('neighbour_create:user', 'upload_presign:user')",
  ),
);

// ───────────────────────── who can be a handler ─────────────────────────

describe('who counts as an authorised handler', () => {
  it('the first admin of a society is a handler; other admins are not until added', async () => {
    expect((await get('/neighbour-complaints/access', h1.h).expect(200)).body.data).toEqual({
      is_handler: true,
      can_submit: false,
    });
    expect((await get('/neighbour-complaints/access', h2.h).expect(200)).body.data).toEqual({
      is_handler: false,
      can_submit: false,
    });
    expect((await get('/neighbour-complaints/access', asha.h).expect(200)).body.data).toEqual({
      is_handler: false,
      can_submit: true,
    });
    await get('/neighbour-complaints/access', sec.h).expect(403);
    await get('/neighbour-complaints/access', staff.h).expect(403);
  });

  it('a non-handler admin cannot see the list, a case, or manage handlers', async () => {
    const id = (await newCase(asha).expect(201)).body.data.id;
    const list = await get('/neighbour-complaints', h2.h).expect(403);
    expect(list.body.error.code).toBe('FORBIDDEN');
    await get(`/neighbour-complaints/${id}`, h2.h).expect(404);
    await get(`/neighbour-complaints/${id}/history`, h2.h).expect(404);
    await get(`/neighbour-complaints/${id}/access-log`, h2.h).expect(404);
    await patch(`/neighbour-complaints/${id}/status`, h2.h, { status: 'UNDER_REVIEW' }).expect(404);
    await patch(`/neighbour-complaints/${id}/assign`, h2.h, {
      assignee_membership_id: h1.membershipId,
    }).expect(404);
    await post(`/neighbour-complaints/${id}/comments`, h2.h, { body: 'hello' }).expect(404);
    await get('/admin/neighbour-handlers', h2.h).expect(403);
    await patch(`/admin/neighbour-handlers/${h2.membershipId}`, h2.h, { enabled: true }).expect(
      403,
    ); // cannot promote self
  });

  it('only handlers manage handlers; the last handler cannot be removed; flat is never required', async () => {
    const list = await get('/admin/neighbour-handlers', h1.h).expect(200);
    expect(
      list.body.data.find((x: { membership_id: string }) => x.membership_id === h1.membershipId)
        .is_handler,
    ).toBe(true);
    expect(
      list.body.data.find((x: { membership_id: string }) => x.membership_id === h2.membershipId)
        .is_handler,
    ).toBe(false);

    const last = await patch(`/admin/neighbour-handlers/${h1.membershipId}`, h1.h, {
      enabled: false,
    }).expect(409);
    expect(last.body.error.code).toBe('LAST_HANDLER');
    await patch(`/admin/neighbour-handlers/${asha.membershipId}`, h1.h, { enabled: true }).expect(
      404,
    ); // not an admin
    await patch(`/admin/neighbour-handlers/${bAdmin.membershipId}`, h1.h, { enabled: true }).expect(
      404,
    ); // other society

    await patch(`/admin/neighbour-handlers/${h3.membershipId}`, h1.h, { enabled: true }).expect(
      200,
    );
    expect((await get('/neighbour-complaints/access', h3.h).expect(200)).body.data.is_handler).toBe(
      true,
    );
    const audit = await ownerSql<{ action: string }>(
      "SELECT action FROM audit_logs WHERE society_id = $1 AND action LIKE 'NEIGHBOUR_HANDLER%'",
      [A.id],
    );
    expect(audit.map((r) => r.action)).toContain('NEIGHBOUR_HANDLER_ADDED');
  });

  it('the database refuses a handler who is not an admin, and a mediator who is not a handler', async () => {
    await expect(
      ownerSql('UPDATE memberships SET can_handle_confidential = true WHERE id = $1', [
        asha.membershipId,
      ]),
    ).rejects.toThrow();
    const id = (await newCase(asha).expect(201)).body.data.id;
    await expect(
      ownerSql('UPDATE neighbour_cases SET assignee_membership_id = $1 WHERE id = $2', [
        h2.membershipId,
        id,
      ]),
    ).rejects.toThrow(/authorised case handler/);
    await expect(
      ownerSql('UPDATE neighbour_cases SET reporter_membership_id = $1 WHERE id = $2', [
        h1.membershipId,
        id,
      ]),
    ).rejects.toThrow(/resident/);
  });
});

// ───────────────────────── submitting ─────────────────────────

describe('raising a case', () => {
  it('creates NBR numbers sequentially, confidential by default, in SUBMITTED, with history', async () => {
    const r1 = await newCase(asha).expect(201);
    const r2 = await newCase(ravi, { category: 'GARBAGE' }).expect(201);
    expect(r1.body.data.case_number).toMatch(/^NBR-\d{6}$/);
    expect(Number(r2.body.data.case_number.slice(4))).toBe(
      Number(r1.body.data.case_number.slice(4)) + 1,
    );
    expect(r1.body.data).toMatchObject({ status: 'SUBMITTED', confidentiality: 'CONFIDENTIAL' });
    const d = await get(`/neighbour-complaints/${r1.body.data.id}`, asha.h).expect(200);
    expect(d.body.data.history).toHaveLength(1);
  });

  it('numbers stay unique under concurrent submissions', async () => {
    const who = [asha, ravi, meena];
    const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => newCase(who[i % 3])));
    expect(rs.map((r) => r.status)).toEqual([201, 201, 201, 201, 201, 201]);
    expect(new Set(rs.map((r) => r.body.data.case_number)).size).toBe(6);
  });

  it('validates input, and only residents can raise cases', async () => {
    await newCase(asha, { category: 'LOUD_PARTY' }).expect(400);
    await newCase(asha, { description: 'too short' }).expect(400);
    await newCase(asha, { confidentiality: 'PUBLIC' }).expect(400);
    await newCase(asha, { status: 'CLOSED' }).expect(400);
    await newCase(asha, { assignee_membership_id: h1.membershipId }).expect(400);
    for (const p of [h1, h2, sec, staff]) await newCase(p).expect(403);
  });

  it('checks the flat: must exist in this society and must not be the reporter’s own', async () => {
    const other = await newCase(asha, { subject_flat_id: flatsB[0].id }).expect(400);
    expect(other.body.error.code).toBe('INVALID_REFERENCE');
    await newCase(asha, { subject_flat_id: flatsA[0].id }).expect(400); // her own flat
    await newCase(asha, { subject_flat_id: flatsA[1].id }).expect(201);
  });

  it('offers flat choices as labels only', async () => {
    const r = await get(
      `/neighbour-complaints/flat-options?q=${flatsA[1].flat_number}`,
      asha.h,
    ).expect(200);
    expect(r.body.data.some((f: { id: string }) => f.id === flatsA[1].id)).toBe(true);
    expect(Object.keys(r.body.data[0]).sort()).toEqual(['id', 'label']);
    await get('/neighbour-complaints/flat-options?q=1', h1.h).expect(403);
    await get('/neighbour-complaints/flat-options', asha.h).expect(400);
  });

  it('is idempotent with an Idempotency-Key', async () => {
    const key = `nbr-${Math.random().toString(36).slice(2, 12)}`;
    const a = await newCase(asha, {}, { 'Idempotency-Key': key }).expect(201);
    const b = await newCase(asha, {}, { 'Idempotency-Key': key }).expect(201);
    expect(b.body.data.id).toBe(a.body.data.id);
    const c = await newCase(asha, { category: 'PET' }, { 'Idempotency-Key': key }).expect(422);
    expect(c.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('rate limits how many cases one person can raise in a day', async () => {
    const who = await join(A.id, adminA, 'RESIDENT', flatsA[3].id, 'Frequent Fran');
    for (let i = 0; i < 5; i++) await newCase(who).expect(201);
    await newCase(who).expect(429);
  });
});

// ───────────────────────── nobody else can see it ─────────────────────────

describe('privacy: who can see a case, and what they can infer', () => {
  let secret: string; // case raised by Asha about Ravi's flat, with a distinctive word in it
  let secretNumber: string;
  const WORD = 'zephyrquartz';
  beforeAll(async () => {
    const r = await newCase(asha, {
      description: `Ravi's flat plays loud music, ${WORD}, every single night`,
      subject_flat_id: flatsA[1].id,
      location_note: 'Floor above the lift',
    }).expect(201);
    secret = r.body.data.id;
    secretNumber = r.body.data.case_number;
  });

  it('the reporter can read it; nobody else in the society can, and they cannot tell it exists', async () => {
    await get(`/neighbour-complaints/${secret}`, asha.h).expect(200);
    for (const p of [ravi, meena]) {
      await get(`/neighbour-complaints/${secret}`, p.h).expect(404);
      await get(`/neighbour-complaints/${secret}/history`, p.h).expect(404);
      await post(`/neighbour-complaints/${secret}/comments`, p.h, { body: 'let me in' }).expect(
        404,
      );
      await patch(`/neighbour-complaints/${secret}/status`, p.h, { status: 'CLOSED' }).expect(404);
      await post(`/neighbour-complaints/${secret}/attachments`, p.h, { attachment_ids: [] }).expect(
        404,
      );
    }
    // an id that never existed gives exactly the same answer as one that is hidden
    const hidden = await get(`/neighbour-complaints/${secret}`, ravi.h).expect(404);
    const never = await get(
      '/neighbour-complaints/019a0000-0000-7000-8000-000000000000',
      ravi.h,
    ).expect(404);
    expect(hidden.body.error).toEqual(never.body.error);
  });

  it('security, maintenance staff and other societies are shut out', async () => {
    for (const p of [sec, staff]) {
      await get('/neighbour-complaints', p.h).expect(403);
      await get(`/neighbour-complaints/${secret}`, p.h).expect(403);
    }
    await get(`/neighbour-complaints/${secret}`, bResident.h).expect(404);
    await get(`/neighbour-complaints/${secret}`, bAdmin.h).expect(404);
    await get('/neighbour-complaints', { ...bearer(bResident.s), 'X-Society-Id': A.id }).expect(
      404,
    );
    await get('/neighbour-complaints', { ...bearer(bAdmin.s), 'X-Society-Id': A.id }).expect(404);
  });

  it('the subject flat’s resident sees nothing, in lists, searches or notifications', async () => {
    const list = await get('/neighbour-complaints?limit=100', ravi.h).expect(200);
    expect(JSON.stringify(list.body)).not.toContain(secretNumber);
    const search = await get(`/neighbour-complaints?q=${secretNumber}`, ravi.h).expect(200);
    expect(search.body.data).toHaveLength(0);
    const inbox = await get('/notifications?limit=100', ravi.h).expect(200);
    expect(JSON.stringify(inbox.body)).not.toMatch(/NeighbourCase|private case|Case NBR/i);
  });

  it('lists carry no case text, and search matches case numbers only', async () => {
    for (const p of [asha, h1]) {
      const l = await get('/neighbour-complaints?limit=100', p.h).expect(200);
      const item = l.body.data.find((x: { id: string }) => x.id === secret);
      expect(item).toBeTruthy();
      expect(Object.keys(item).sort()).toEqual(
        [
          'assignee',
          'case_number',
          'category',
          'category_label',
          'confidentiality',
          'created_at',
          'id',
          'status',
        ].sort(),
      );
      expect(JSON.stringify(l.body)).not.toContain(WORD);
      const byWord = await get(`/neighbour-complaints?q=${WORD}`, p.h).expect(200);
      expect(byWord.body.data).toHaveLength(0);
      const byNumber = await get(`/neighbour-complaints?q=${secretNumber}`, p.h).expect(200);
      expect(byNumber.body.data.map((x: { id: string }) => x.id)).toEqual([secret]);
    }
  });

  it('a handler sees the reporter’s name and flat but never the mobile; the reporter sees no handler names', async () => {
    const forHandler = await get(`/neighbour-complaints/${secret}`, h1.h).expect(200);
    expect(forHandler.body.data.reporter).toEqual({
      name: 'Asha Verma',
      flat: expect.stringContaining(flatsA[0].flat_number),
    });
    expect(forHandler.body.data.subject_flat).toContain(flatsA[1].flat_number);
    expect(JSON.stringify(forHandler.body)).not.toContain(asha.s.mobile);
    const forReporter = await get(`/neighbour-complaints/${secret}`, asha.h).expect(200);
    expect(forReporter.body.data.reporter).toBeNull();
  });

  it('an anonymous case hides the reporter from everybody, handlers included', async () => {
    const id = (await newCase(asha, { confidentiality: 'ANONYMOUS' }).expect(201)).body.data.id;
    const d = await get(`/neighbour-complaints/${id}`, h1.h).expect(200);
    expect(d.body.data.reporter).toBeNull();
    expect(d.body.data.confidentiality).toBe('ANONYMOUS');
    expect(JSON.stringify(d.body)).not.toMatch(/Asha|Verma/);
    // the handler can still talk to them, and the access log does not name them either
    await post(`/neighbour-complaints/${id}/comments`, h1.h, {
      body: 'Can you tell us more?',
    }).expect(201);
    await post(`/neighbour-complaints/${id}/comments`, asha.h, {
      body: 'It happens at 1am',
    }).expect(201);
    const after = await get(`/neighbour-complaints/${id}`, h1.h).expect(200);
    expect(after.body.data.comments.map((c: { author: string }) => c.author)).toEqual([
      'You',
      'Reporter',
    ]);
    const log = await get(`/neighbour-complaints/${id}/access-log`, h1.h).expect(200);
    expect(JSON.stringify(log.body)).not.toMatch(/Asha|Verma/);
  });

  it('an authorised handler who lives in the subject flat cannot see or be given the case', async () => {
    const hm = await addAdmin(A.id, 'Neighbour Handler');
    await patch(`/admin/neighbour-handlers/${hm.membershipId}`, h1.h, { enabled: true }).expect(
      200,
    );
    await ownerSql('UPDATE memberships SET flat_id = $1 WHERE id = $2', [
      flatsA[1].id,
      hm.membershipId,
    ]);
    await get(`/neighbour-complaints/${secret}`, hm.h).expect(404);
    const list = await get('/neighbour-complaints?limit=100', hm.h).expect(200);
    expect(list.body.data.map((x: { id: string }) => x.id)).not.toContain(secret);
    await patch(`/neighbour-complaints/${secret}/status`, h1.h, { status: 'UNDER_REVIEW' }).expect(
      200,
    );
    const conflict = await patch(`/neighbour-complaints/${secret}/assign`, h1.h, {
      assignee_membership_id: hm.membershipId,
    }).expect(400);
    expect(conflict.body.error.code).toBe('CONFLICT_OF_INTEREST');
    // and is not even notified of new cases about their own flat
    const fresh = (await newCase(asha, { subject_flat_id: flatsA[1].id }).expect(201)).body.data.id;
    const inbox = await get('/notifications?limit=100', hm.h).expect(200);
    expect(inbox.body.data.some((n: { reference_id: string }) => n.reference_id === fresh)).toBe(
      false,
    );
  });
});

// ───────────────────────── the case workflow ─────────────────────────

describe('handling a case', () => {
  it('runs received → review → assign → mediation → information → resolution → closed', async () => {
    const id = (await newCase(asha).expect(201)).body.data.id;
    // intake: every handler sees it in the queue
    const queue = await get('/neighbour-complaints?unassigned=true&limit=100', h1.h).expect(200);
    expect(queue.body.data.map((x: { id: string }) => x.id)).toContain(id);

    await patch(`/neighbour-complaints/${id}/status`, asha.h, { status: 'UNDER_REVIEW' }).expect(
      403,
    );
    await patch(`/neighbour-complaints/${id}/status`, h1.h, { status: 'UNDER_REVIEW' }).expect(200);
    await patch(`/neighbour-complaints/${id}/status`, h1.h, { status: 'ASSIGNED' }).expect(400); // dedicated endpoint
    await patch(`/neighbour-complaints/${id}/assign`, h1.h, {
      assignee_membership_id: h2.membershipId,
    }).expect(400); // not a handler
    await patch(`/neighbour-complaints/${id}/assign`, asha.h, {
      assignee_membership_id: h1.membershipId,
    }).expect(403);
    await patch(`/neighbour-complaints/${id}/assign`, h1.h, {
      assignee_membership_id: h1.membershipId,
    }).expect(200);

    // now only the mediator sees it: the other handler no longer does
    await get(`/neighbour-complaints/${id}`, h3.h).expect(404);
    const mine = await get('/neighbour-complaints?mine=true&limit=100', h1.h).expect(200);
    expect(mine.body.data.map((x: { id: string }) => x.id)).toContain(id);

    await patch(`/neighbour-complaints/${id}/status`, asha.h, { status: 'IN_MEDIATION' }).expect(
      403,
    );
    await patch(`/neighbour-complaints/${id}/status`, h1.h, { status: 'IN_MEDIATION' }).expect(200);
    await patch(`/neighbour-complaints/${id}/status`, h1.h, { status: 'AWAITING_INFO' }).expect(
      200,
    );
    await post(`/neighbour-complaints/${id}/comments`, h1.h, {
      body: 'What time does it usually start?',
    }).expect(201);
    await post(`/neighbour-complaints/${id}/comments`, h1.h, {
      body: 'INTERNAL-PLAN: visit Thursday',
      visibility: 'ADMIN_INTERNAL',
    }).expect(201);

    // the reporter answering puts it back in progress by itself
    await post(`/neighbour-complaints/${id}/comments`, asha.h, { body: 'Around midnight' }).expect(
      201,
    );
    expect((await get(`/neighbour-complaints/${id}`, asha.h).expect(200)).body.data.status).toBe(
      'IN_MEDIATION',
    );

    const noOutcome = await post(`/neighbour-complaints/${id}/resolve`, h1.h, {}).expect(400);
    expect(noOutcome.body.error.code).toBe('VALIDATION_ERROR');
    await post(`/neighbour-complaints/${id}/resolve`, asha.h, {
      resolution: 'we agreed quiet hours',
    }).expect(403);
    await post(`/neighbour-complaints/${id}/resolve`, h1.h, {
      resolution: 'Both households agreed quiet hours after 10pm',
    }).expect(200);

    const resolved = await get(`/neighbour-complaints/${id}`, asha.h).expect(200);
    expect(resolved.body.data.resolution).toBe('Both households agreed quiet hours after 10pm');
    expect(JSON.stringify(resolved.body)).not.toContain('INTERNAL-PLAN');
    expect(resolved.body.data.comments.map((c: { body: string }) => c.body)).toEqual([
      'What time does it usually start?',
      'Around midnight',
    ]);
    expect(resolved.body.data.allowed.transitions.map((x: { to: string }) => x.to).sort()).toEqual([
      'CLOSED',
      'IN_MEDIATION',
    ]);

    await patch(`/neighbour-complaints/${id}/status`, asha.h, { status: 'CLOSED' }).expect(200);
    const final = await get(`/neighbour-complaints/${id}`, h1.h).expect(200);
    expect(final.body.data.history.map((h: { to_status: string }) => h.to_status)).toEqual([
      'SUBMITTED',
      'UNDER_REVIEW',
      'ASSIGNED',
      'IN_MEDIATION',
      'AWAITING_INFO',
      'IN_MEDIATION',
      'RESOLVED',
      'CLOSED',
    ]);
    expect(final.body.data.comments).toHaveLength(3);
    await post(`/neighbour-complaints/${id}/comments`, asha.h, { body: 'one more thing' }).expect(
      409,
    );
    // the general audit log records the steps without any case content
    const audit = await ownerSql<{ action: string; after: unknown }>(
      'SELECT action, after FROM audit_logs WHERE entity_id = $1',
      [id],
    );
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining([
        'NEIGHBOUR_CASE_CREATED',
        'NEIGHBOUR_CASE_ASSIGNED',
        'NEIGHBOUR_CASE_RESOLVED',
      ]),
    );
    expect(JSON.stringify(audit)).not.toMatch(/quiet hours|music|midnight/);
  });

  it('the reporter can send a resolved case back, which clears the outcome', async () => {
    const id = await assigned(asha, h1);
    await patch(`/neighbour-complaints/${id}/status`, h1.h, { status: 'IN_MEDIATION' }).expect(200);
    await post(`/neighbour-complaints/${id}/resolve`, h1.h, {
      resolution: 'Spoke to them, resolved',
    }).expect(200);
    await patch(`/neighbour-complaints/${id}/status`, asha.h, { status: 'IN_MEDIATION' }).expect(
      400,
    ); // reason needed
    await patch(`/neighbour-complaints/${id}/status`, asha.h, {
      status: 'IN_MEDIATION',
      reason: 'Still happening',
    }).expect(200);
    const d = await get(`/neighbour-complaints/${id}`, asha.h).expect(200);
    expect(d.body.data.resolution).toBeNull();
    expect(d.body.data.status).toBe('IN_MEDIATION');
  });

  it('a handler can reject new cases with a reason, which ends them', async () => {
    const id = (await newCase(asha).expect(201)).body.data.id;
    await patch(`/neighbour-complaints/${id}/status`, h1.h, { status: 'REJECTED' }).expect(400);
    await patch(`/neighbour-complaints/${id}/status`, h1.h, {
      status: 'REJECTED',
      reason: 'Not a neighbour matter',
    }).expect(200);
    await patch(`/neighbour-complaints/${id}/status`, h1.h, { status: 'UNDER_REVIEW' }).expect(409);
    const d = await get(`/neighbour-complaints/${id}`, asha.h).expect(200);
    expect(d.body.data.status).toBe('REJECTED');
  });

  it('cannot skip steps', async () => {
    const id = (await newCase(asha).expect(201)).body.data.id;
    await patch(`/neighbour-complaints/${id}/status`, h1.h, { status: 'IN_MEDIATION' }).expect(409);
    await post(`/neighbour-complaints/${id}/resolve`, h1.h, {
      resolution: 'Resolved already',
    }).expect(409);
    await patch(`/neighbour-complaints/${id}/assign`, h1.h, {
      assignee_membership_id: h1.membershipId,
    }).expect(409); // not reviewed
  });

  it('the mediator can hand the case to another handler, who then alone can see it', async () => {
    const id = await assigned(asha, h1);
    await patch(`/neighbour-complaints/${id}/assign`, h3.h, {
      assignee_membership_id: h3.membershipId,
    }).expect(404); // not theirs
    await patch(`/neighbour-complaints/${id}/assign`, h1.h, {
      assignee_membership_id: h3.membershipId,
    }).expect(200);
    await get(`/neighbour-complaints/${id}`, h1.h).expect(404);
    await get(`/neighbour-complaints/${id}`, h3.h).expect(200);
    const inbox = await get('/notifications?limit=100', h3.h).expect(200);
    expect(
      inbox.body.data.some(
        (n: { type: string; reference_id: string }) =>
          n.type === 'NEIGHBOUR_ASSIGNED' && n.reference_id === id,
      ),
    ).toBe(true);
  });

  it('a handler with open cases cannot be removed until they hand them over', async () => {
    const hx = await addAdmin(A.id, 'Busy Handler');
    await patch(`/admin/neighbour-handlers/${hx.membershipId}`, h1.h, { enabled: true }).expect(
      200,
    );
    const id = (await newCase(asha).expect(201)).body.data.id;
    await patch(`/neighbour-complaints/${id}/status`, h1.h, { status: 'UNDER_REVIEW' }).expect(200);
    await patch(`/neighbour-complaints/${id}/assign`, h1.h, {
      assignee_membership_id: hx.membershipId,
    }).expect(200);
    const busy = await patch(`/admin/neighbour-handlers/${hx.membershipId}`, h1.h, {
      enabled: false,
    }).expect(409);
    expect(busy.body.error.code).toBe('HAS_OPEN_CASES');
    await patch(`/neighbour-complaints/${id}/assign`, hx.h, {
      assignee_membership_id: h1.membershipId,
    }).expect(200);
    await patch(`/admin/neighbour-handlers/${hx.membershipId}`, h1.h, { enabled: false }).expect(
      200,
    );
    await get('/neighbour-complaints', hx.h).expect(403);
  });

  it('two simultaneous assigns leave one clean outcome', async () => {
    const id = (await newCase(asha).expect(201)).body.data.id;
    await patch(`/neighbour-complaints/${id}/status`, h1.h, { status: 'UNDER_REVIEW' }).expect(200);
    const rs = await Promise.all([
      patch(`/neighbour-complaints/${id}/assign`, h1.h, {
        assignee_membership_id: h1.membershipId,
      }),
      patch(`/neighbour-complaints/${id}/assign`, h3.h, {
        assignee_membership_id: h3.membershipId,
      }),
    ]);
    const codes = rs.map((r) => r.status);
    expect(codes.every((c) => c === 200 || c === 409 || c === 404)).toBe(true);
    expect(codes).toContain(200);
    const owner = await ownerSql<{ n: string }>(
      "SELECT count(*)::text AS n FROM neighbour_case_history WHERE case_id = $1 AND to_status = 'ASSIGNED'",
      [id],
    );
    expect(Number(owner[0].n)).toBe(codes.filter((c) => c === 200).length);
  });
});

// ───────────────────────── files ─────────────────────────

describe('evidence on a case', () => {
  it('is served only through the case, to the reporter and authorised handlers, and every download is logged', async () => {
    const photo = await upload(asha, JPEG);
    const id = (await newCase(asha, { attachment_ids: [photo] }).expect(201)).body.data.id;
    const d = await get(`/neighbour-complaints/${id}`, asha.h).expect(200);
    expect(d.body.data.attachments).toHaveLength(1);

    await get(`/neighbour-complaints/${id}/attachments/${photo}/url`, asha.h).expect(200);
    await get(`/neighbour-complaints/${id}/attachments/${photo}/url`, h1.h).expect(200);
    for (const p of [ravi, meena, h2, bResident, bAdmin]) {
      await get(`/neighbour-complaints/${id}/attachments/${photo}/url`, p.h).expect(404);
    }
    for (const p of [sec, staff]) {
      await get(`/neighbour-complaints/${id}/attachments/${photo}/url`, p.h).expect(403);
    }
    // the ordinary attachment endpoint never serves case files, to anyone
    for (const p of [asha, h1, ravi, sec]) {
      const r = await get(`/attachments/${photo}/url`, p.h);
      expect([403, 404]).toContain(r.status);
    }
    // a file cannot be pulled out through another case's URL
    const other = (await newCase(asha).expect(201)).body.data.id;
    await get(`/neighbour-complaints/${other}/attachments/${photo}/url`, asha.h).expect(404);

    const log = await get(`/neighbour-complaints/${id}/access-log`, h1.h).expect(200);
    expect(
      log.body.data.filter((e: { action: string }) => e.action === 'VIEW_ATTACHMENT').length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('cannot reuse someone else’s upload, or one already used elsewhere', async () => {
    const theirs = await upload(ravi, JPEG);
    await newCase(asha, { attachment_ids: [theirs] }).expect(400);
    const mine = await upload(asha, JPEG);
    await newCase(asha, { attachment_ids: [mine] }).expect(201);
    await newCase(asha, { attachment_ids: [mine] }).expect(400);
  });

  it('the mediator can add evidence; others cannot', async () => {
    const id = await assigned(asha, h1);
    const photo = await upload(h1, JPEG);
    await post(`/neighbour-complaints/${id}/attachments`, h1.h, { attachment_ids: [photo] }).expect(
      200,
    );
    const forReporter = await get(`/neighbour-complaints/${id}`, asha.h).expect(200);
    expect(forReporter.body.data.attachments).toHaveLength(1);
    const stray = await upload(h2, JPEG);
    await post(`/neighbour-complaints/${id}/attachments`, h2.h, { attachment_ids: [stray] }).expect(
      404,
    );
  });
});

// ───────────────────────── the audit trail ─────────────────────────

describe('access audit', () => {
  it('records every read and action on a case, with who and what but never content', async () => {
    const id = (
      await newCase(asha, { description: 'Distinctive-content-xyzzy about the neighbours' }).expect(
        201,
      )
    ).body.data.id;
    await get(`/neighbour-complaints/${id}`, asha.h).expect(200);
    await get(`/neighbour-complaints/${id}`, h1.h).expect(200);
    await get(`/neighbour-complaints/${id}`, h1.h).expect(200);
    await get(`/neighbour-complaints/${id}`, ravi.h).expect(404); // refused reads are not "access", and leave no trace of the case
    const log = await get(`/neighbour-complaints/${id}/access-log`, h1.h).expect(200);
    const views = log.body.data.filter((e: { action: string }) => e.action === 'VIEW_CASE');
    expect(views).toHaveLength(3);
    expect(views.map((v: { who: string }) => v.who).sort()).toEqual(['Reporter', 'You', 'You']);
    const raw = await ownerSql('SELECT * FROM confidential_access_log WHERE case_id = $1', [id]);
    expect(JSON.stringify(raw)).not.toContain('xyzzy');
    expect(raw.length).toBeGreaterThanOrEqual(4);
  });

  it('the reporter cannot read the access log; and the log cannot be altered through the app role', async () => {
    const id = (await newCase(asha).expect(201)).body.data.id;
    await get(`/neighbour-complaints/${id}/access-log`, asha.h).expect(403);
    const url = process.env.DATABASE_URL;
    expect(url).toBeTruthy();
    const { Client } = await import('pg');
    const c = new Client({ connectionString: url });
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query("SELECT set_config('app.society_id', $1, true)", [A.id]);
      await expect(c.query('DELETE FROM confidential_access_log')).rejects.toThrow(
        /permission denied/,
      );
      await c.query('ROLLBACK');
      await c.query('BEGIN');
      await c.query("SELECT set_config('app.society_id', $1, true)", [A.id]);
      await expect(c.query("UPDATE confidential_access_log SET action = 'x'")).rejects.toThrow(
        /permission denied/,
      );
      await c.query('ROLLBACK');
    } finally {
      await c.end();
    }
  });
});

// ───────────────────────── notifications ─────────────────────────

describe('notifications never leak case content', () => {
  it('handlers and reporter get generic alerts; mediation notes and unrelated people get nothing', async () => {
    const id = (
      await newCase(asha, {
        category: 'PET',
        description: 'The dog in the flat above barks continuously all day long',
        subject_flat_id: flatsA[1].id,
      }).expect(201)
    ).body.data.id;
    await patch(`/neighbour-complaints/${id}/status`, h1.h, { status: 'UNDER_REVIEW' }).expect(200);
    await patch(`/neighbour-complaints/${id}/assign`, h1.h, {
      assignee_membership_id: h1.membershipId,
    }).expect(200);
    await post(`/neighbour-complaints/${id}/comments`, h1.h, {
      body: 'INTERNAL-ONLY note',
      visibility: 'ADMIN_INTERNAL',
    }).expect(201);
    await post(`/neighbour-complaints/${id}/comments`, h1.h, {
      body: 'Visible reply to the reporter',
    }).expect(201);

    const everyone = [asha, h1, h3, ravi, meena, h2, sec, staff];
    for (const p of everyone) {
      const inbox = await get('/notifications?limit=100', p.h).expect(200);
      const mine = inbox.body.data.filter((n: { reference_id: string }) => n.reference_id === id);
      const text = JSON.stringify(mine);
      expect(text).not.toMatch(/barks|dog|PET|Pet|noise|INTERNAL|Visible reply|Asha|Ravi|flat/i);
      for (const n of mine) {
        expect(n.reference_type).toBe('NeighbourCase');
        expect(n.title).toBe(
          `Case ${(await get(`/neighbour-complaints/${id}`, asha.h)).body.data.case_number}`,
        );
      }
    }
    const reporter = (await get('/notifications?limit=100', asha.h).expect(200)).body.data.filter(
      (n: { reference_id: string }) => n.reference_id === id,
    );
    expect(reporter.map((n: { type: string }) => n.type).sort()).toEqual([
      'NEIGHBOUR_COMMENT',
      'NEIGHBOUR_STATUS',
      'NEIGHBOUR_STATUS',
    ]);
    // the subject flat, the non-handler admin, security and staff are told nothing at all
    for (const p of [ravi, meena, h2, sec, staff]) {
      const inbox = await get('/notifications?limit=100', p.h).expect(200);
      expect(inbox.body.data.some((n: { reference_id: string }) => n.reference_id === id)).toBe(
        false,
      );
    }
  });

  it('private-case alerts have their own phone-alert category', async () => {
    const prefs = await get('/notification-preferences', asha.h).expect(200);
    expect(prefs.body.data.map((p: { category: string }) => p.category)).toContain('PRIVATE_CASES');
  });
});
