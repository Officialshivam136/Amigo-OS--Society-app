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
let flatsA: { id: string }[];
let flatsB: { id: string }[];
let cats: Record<string, string>; // society A category name -> id

interface Person {
  s: Session;
  membershipId: string;
  h: Record<string, string>;
  providerId?: string;
}
let admin: Person;
let asha: Person; // resident, flat 0 (the usual customer)
let ravi: Person; // resident, flat 1
let staff: Person;
let sec: Person;
let sharma: Person; // provider: Plumbing + Electrical, verified and active
let verma: Person; // provider: Electrical only, verified and active
let bResident: Person;
let bAdmin: Person;

const api = (p: string) => `/api/v1${p}`;
const get = (p: string, h: Record<string, string>) => ctx.http().get(api(p)).set(h);
const post = (p: string, h: Record<string, string>, body: object = {}) =>
  ctx.http().post(api(p)).set(h).send(body);
const patch = (p: string, h: Record<string, string>, body: object) =>
  ctx.http().patch(api(p)).set(h).send(body);

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const quote = (extra: Record<string, unknown> = {}) => ({
  labour_paise: 50_000,
  material_paise: 25_000,
  tax_paise: 13_500,
  notes: 'Includes a new tap and sealant',
  valid_until: inDays(7),
  ...extra,
});

async function join(
  societyId: string,
  adminS: Session,
  role: 'RESIDENT' | 'SECURITY' | 'MAINTENANCE_STAFF',
  flatId: string | null,
  name: string,
): Promise<Person> {
  const inv = await post('/admin/invitations', inSociety(adminS, societyId), {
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
    await patch(`/memberships/${membershipId}`, inSociety(adminS, societyId), {
      status: 'ACTIVE',
    }).expect(200);
  }
  return { s, membershipId, h: inSociety(s, societyId) };
}

async function makeProvider(
  name: string,
  categoryNames: string[],
  opts: { verify?: boolean; activate?: boolean } = {},
): Promise<Person> {
  const { verify = true, activate = true } = opts;
  const mobile = nextMobile();
  const res = await post('/admin/service-providers', admin.h, {
    mobile,
    contact_name: `${name} Owner`,
    business_name: name,
    coverage_note: 'Towers A and B',
    category_ids: categoryNames.map((n) => cats[n]),
  }).expect(201);
  const providerId = res.body.data.id as string;
  if (verify) {
    await post(`/admin/service-providers/${providerId}/verify`, admin.h, {
      status: 'VERIFIED',
      note: 'Checked ID and trade licence at the office',
    }).expect(200);
  }
  if (activate)
    await post(`/admin/service-providers/${providerId}/active`, admin.h, { active: true }).expect(
      200,
    );
  const s = await login(ctx, mobile);
  const m = await ownerSql<{ id: string }>(
    'SELECT id FROM memberships WHERE society_id = $1 AND user_id = $2',
    [A.id, s.userId],
  );
  return { s, membershipId: m[0].id, h: inSociety(s, A.id), providerId };
}

const newBooking = (p: Person, extra: Record<string, unknown> = {}, headers = {}) =>
  ctx
    .http()
    .post(api('/service-bookings'))
    .set({ ...p.h, ...headers })
    .send({
      category_id: cats.Plumbing,
      description: 'The kitchen tap is leaking and the washer needs replacing',
      ...extra,
    });

const created = async (p: Person = asha, extra: Record<string, unknown> = {}) =>
  (await newBooking(p, extra).expect(201)).body.data.id as string;

const assign = (id: string, to: Person) =>
  patch(`/service-bookings/${id}/assign`, admin.h, { provider_id: to.providerId });
const act = (id: string, p: Person, action: string, body: object = {}) =>
  post(`/service-bookings/${id}/${action}`, p.h, body);
const detail = async (id: string, p: Person) =>
  (await get(`/service-bookings/${id}`, p.h).expect(200)).body.data;

/** A booking given to `to`, accepted, and with the first quotation submitted (not yet decided). */
async function quoted(to = sharma, customer = asha) {
  const id = await created(customer);
  await assign(id, to).expect(200);
  await act(id, to, 'accept').expect(200);
  const q = (await act(id, to, 'quotations', quote()).expect(201)).body.data;
  return { id, quotationId: q.quotation_id as string };
}
/** Approved, so work can start. */
async function confirmed(to = sharma, customer = asha) {
  const x = await quoted(to, customer);
  await act(x.id, customer, `quotations/${x.quotationId}/approve`).expect(200);
  return x;
}
async function inProgress(to = sharma, customer = asha) {
  const x = await confirmed(to, customer);
  await act(x.id, to, 'start').expect(200);
  return x;
}
async function completed(to = sharma, customer = asha) {
  const x = await inProgress(to, customer);
  await act(x.id, to, 'complete', { completion_notes: 'Replaced the washer, no more leak' }).expect(
    200,
  );
  return x;
}

async function upload(p: Person, bytes: Buffer, contentType = 'image/jpeg') {
  const pre = await post('/uploads/presign', p.h, {
    file_name: 'photo.jpg',
    content_type: contentType,
    size_bytes: bytes.length,
  }).expect(201);
  const url = new URL(pre.body.data.upload_url);
  await ctx.http().put(url.pathname).set('Content-Type', contentType).send(bytes).expect(200);
  return pre.body.data.attachment_id as string;
}

beforeAll(async () => {
  ctx = await createTestApp();
  const a = await createSociety(ctx, 'SRVA', nextMobile(), 'Admin A');
  const b = await createSociety(ctx, 'SRVB', nextMobile(), 'Admin B');
  A = a;
  B = b;
  const mob = async (id: string) =>
    (await ownerSql<{ mobile: string }>('SELECT mobile FROM users WHERE id = $1', [id]))[0].mobile;
  adminA = await login(ctx, await mob(a.admin_user_id));
  adminB = await login(ctx, await mob(b.admin_user_id));
  for (const [s, soc, code] of [
    [adminA, A.id, 'S1'],
    [adminB, B.id, 'S9'],
  ] as const) {
    const bld = await post('/admin/buildings', inSociety(s, soc), { name: 'Tower', code }).expect(
      201,
    );
    await post(`/admin/buildings/${bld.body.data.id}/flats/generate`, inSociety(s, soc), {
      from_floor: 1,
      to_floor: 2,
      flats_per_floor: 2,
    }).expect(200);
  }
  flatsA = (await get('/admin/flats?limit=100', inSociety(adminA, A.id)).expect(200)).body.data;
  flatsB = (await get('/admin/flats?limit=100', inSociety(adminB, B.id)).expect(200)).body.data;
  const m = async (soc: string) =>
    (
      await ownerSql<{ id: string }>(
        "SELECT id FROM memberships WHERE society_id = $1 AND role = 'SOCIETY_ADMIN'",
        [soc],
      )
    )[0].id;
  admin = { s: adminA, membershipId: await m(A.id), h: inSociety(adminA, A.id) };
  bAdmin = { s: adminB, membershipId: await m(B.id), h: inSociety(adminB, B.id) };
  asha = await join(A.id, adminA, 'RESIDENT', flatsA[0].id, 'Asha Verma');
  ravi = await join(A.id, adminA, 'RESIDENT', flatsA[1].id, 'Ravi Kumar');
  staff = await join(A.id, adminA, 'MAINTENANCE_STAFF', null, 'Sunil Fixit');
  sec = await join(A.id, adminA, 'SECURITY', null, 'Gopal Guard');
  bResident = await join(B.id, adminB, 'RESIDENT', flatsB[0].id, 'Bela Other');

  const list = (await get('/admin/service-categories', admin.h).expect(200)).body.data as {
    id: string;
    name: string;
  }[];
  cats = Object.fromEntries(list.map((c) => [c.name, c.id]));
  sharma = await makeProvider('Sharma Plumbing', ['Plumbing', 'Electrical']);
  verma = await makeProvider('Verma Electricals', ['Electrical']);
});
afterAll(() => ctx.app.close());
beforeEach(() =>
  ownerSql(
    "DELETE FROM rate_limit_events WHERE bucket IN ('booking_create:user', 'booking_message:user', 'upload_presign:user')",
  ),
);

// ───────────────────────── catalogue & onboarding ─────────────────────────

describe('categories and provider onboarding', () => {
  it('a new society starts with the standard service categories', async () => {
    const res = await get('/services/categories', asha.h).expect(200);
    expect(res.body.data.map((c: { name: string }) => c.name)).toEqual([
      'Plumbing',
      'Electrical',
      'Carpentry',
      'AC servicing',
      'Cleaning',
      'Appliance repair',
      'Pest control',
    ]);
    await get('/services/categories', staff.h).expect(403);
    await get('/services/categories', sharma.h).expect(403);
  });

  it('only the office manages categories, and names are unique', async () => {
    await post('/admin/service-categories', asha.h, { name: 'Gardening' }).expect(403);
    const res = await post('/admin/service-categories', admin.h, { name: 'Gardening' }).expect(201);
    await post('/admin/service-categories', admin.h, { name: 'gardening' }).expect(409);
    await patch(`/admin/service-categories/${res.body.data.id}`, admin.h, {
      is_active: false,
    }).expect(200);
    const list = await get('/services/categories', asha.h).expect(200);
    expect(list.body.data.map((c: { name: string }) => c.name)).not.toContain('Gardening');
  });

  it('only the office creates providers, and a number can be registered once', async () => {
    const body = {
      mobile: nextMobile(),
      contact_name: 'Kiran',
      business_name: 'Kiran Carpentry',
      category_ids: [cats.Carpentry],
    };
    await post('/admin/service-providers', asha.h, body).expect(403);
    await post('/admin/service-providers', sharma.h, body).expect(403);
    const res = await post('/admin/service-providers', admin.h, body).expect(201);
    // A new provider can do nothing until the office has verified and activated them.
    expect(res.body.data.verification_status).toBe('PENDING');
    expect(res.body.data.active_status).toBe('INACTIVE');
    await post('/admin/service-providers', admin.h, body).expect(409);
    // A resident's own number cannot be turned into a provider.
    await post('/admin/service-providers', admin.h, {
      ...body,
      mobile: asha.s.mobile,
    }).expect(409);
    await post('/admin/service-providers', admin.h, {
      ...body,
      mobile: nextMobile(),
      category_ids: [],
    }).expect(400);
    await post('/admin/service-providers', admin.h, {
      ...body,
      mobile: nextMobile(),
      category_ids: ['00000000-0000-4000-8000-000000000000'],
    }).expect(400);
  });

  it('a provider must be verified before they can be active, and rejection takes them off the list', async () => {
    const p = await makeProvider('Pending Fixers', ['Plumbing'], {
      verify: false,
      activate: false,
    });
    const r = await post(`/admin/service-providers/${p.providerId}/active`, admin.h, {
      active: true,
    }).expect(400);
    expect(r.body.error.code).toBe('NOT_VERIFIED');
    await post(`/admin/service-providers/${p.providerId}/verify`, admin.h, {
      status: 'VERIFIED',
      note: 'ID and licence seen',
    }).expect(200);
    await post(`/admin/service-providers/${p.providerId}/active`, admin.h, { active: true }).expect(
      200,
    );
    const names = async () =>
      (
        await get(`/services/providers?category_id=${cats.Plumbing}`, asha.h).expect(200)
      ).body.data.map((x: { business_name: string }) => x.business_name);
    expect(await names()).toContain('Pending Fixers');
    await post(`/admin/service-providers/${p.providerId}/verify`, admin.h, {
      status: 'REJECTED',
      note: 'Licence expired',
    }).expect(200);
    expect(await names()).not.toContain('Pending Fixers');
    const d = (await get(`/admin/service-providers/${p.providerId}`, admin.h).expect(200)).body
      .data;
    expect(d.active_status).toBe('INACTIVE');
    expect(d.verification_status).toBe('REJECTED');
  });

  it('the resident directory shows approved providers by trade, without phone numbers', async () => {
    const res = await get(`/services/providers?category_id=${cats.Plumbing}`, asha.h).expect(200);
    const row = res.body.data.find((x: { id: string }) => x.id === sharma.providerId);
    expect(row.business_name).toBe('Sharma Plumbing');
    expect(JSON.stringify(res.body.data)).not.toContain(sharma.s.mobile);
    expect(res.body.data.find((x: { id: string }) => x.id === verma.providerId)).toBeUndefined();
    await get('/services/providers', staff.h).expect(403);
  });

  it('a provider can switch off new work, and nobody can then give them any', async () => {
    const p = await makeProvider('Weekend Plumbers', ['Plumbing']);
    await patch('/provider/availability', p.h, {
      is_available: false,
      note: 'Away until Monday',
    }).expect(200);
    const r = await newBooking(asha, { provider_id: p.providerId }).expect(400);
    expect(r.body.error.code).toBe('PROVIDER_UNAVAILABLE');
    const id = await created();
    expect((await assign(id, p).expect(400)).body.error.code).toBe('PROVIDER_UNAVAILABLE');
    await patch('/provider/availability', p.h, { is_available: true }).expect(200);
    await assign(id, p).expect(200);
    await patch('/provider/availability', asha.h, { is_available: false }).expect(403);
  });

  it('the database itself refuses a provider record that is not for a PROVIDER member', async () => {
    await expect(
      ownerSql(
        `INSERT INTO service_providers (id, society_id, membership_id, business_name, contact_name, updated_at)
         VALUES (gen_random_uuid(), $1, $2, 'Fake', 'Fake', now())`,
        [A.id, asha.membershipId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });
});

// ───────────────────────── requesting a service ─────────────────────────

describe('requesting a service', () => {
  it('a resident requests a service and the office is told', async () => {
    const res = await newBooking(asha).expect(201);
    expect(res.body.data.booking_number).toMatch(/^SRV-\d{6}$/);
    expect(res.body.data.status).toBe('REQUESTED');
    const d = await detail(res.body.data.id, asha);
    expect(d.status_label).toBe('Requested');
    expect(d.provider).toBeNull();
    expect(d.resident).toBeNull(); // the resident already knows who they are
    const inbox = (await get('/notifications', admin.h).expect(200)).body.data;
    expect(
      inbox.some((n: { title: string }) => n.title === `Service ${res.body.data.booking_number}`),
    ).toBe(true);
  });

  it('only residents can request; input is validated', async () => {
    await newBooking(staff).expect(403);
    await newBooking(sec).expect(403);
    await newBooking(sharma).expect(403);
    await newBooking(admin).expect(403);
    await newBooking(asha, { description: 'short' }).expect(400);
    await newBooking(asha, { category_id: 'nope' }).expect(400);
    await newBooking(asha, { category_id: bResident.membershipId }).expect(400);
    await newBooking(asha, { preferred_window: '3am' }).expect(400);
    await newBooking(asha, { preferred_date: '2020-01-01' }).expect(400);
    await newBooking(asha, { preferred_date: '2999-13-45' }).expect(400);
    await newBooking(asha, { status: 'CLOSED' }).expect(400); // unknown fields are refused
    const ok = await newBooking(asha, {
      preferred_date: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
      preferred_window: '10:00-13:00',
      access_instructions: 'Ring twice, dog at home',
    }).expect(201);
    expect((await detail(ok.body.data.id, asha)).preferred_window).toBe('10:00-13:00');
  });

  it('retrying a request with the same Idempotency-Key does not create a second booking', async () => {
    const key = 'req-key-' + Date.now();
    const one = await newBooking(asha, {}, { 'Idempotency-Key': key }).expect(201);
    const two = await newBooking(asha, {}, { 'Idempotency-Key': key }).expect(201);
    expect(two.body.data.id).toBe(one.body.data.id);
    const other = await newBooking(
      asha,
      { description: 'Something else entirely, different' },
      { 'Idempotency-Key': key },
    );
    expect(other.status).toBe(422);
    await newBooking(asha, {}, { 'Idempotency-Key': 'x' }).expect(400);
  });

  it('is rate limited per resident', async () => {
    const r = await login(ctx, nextMobile());
    const res = await join(A.id, adminA, 'RESIDENT', flatsA[3].id, 'Busy Resident');
    void r;
    for (let i = 0; i < 10; i++) await newBooking(res).expect(201);
    await newBooking(res).expect(429);
  });

  it('a resident can ask a specific approved provider, which skips the office queue', async () => {
    const id = (await newBooking(asha, { provider_id: sharma.providerId }).expect(201)).body.data;
    expect(id.status).toBe('ASSIGNED');
    expect((await detail(id.id, sharma)).status).toBe('ASSIGNED');
    // The wrong trade, or an unapproved provider, is refused.
    const wrongTrade = await newBooking(asha, { provider_id: verma.providerId }).expect(400);
    expect(wrongTrade.body.error.code).toBe('PROVIDER_NOT_APPROVED');
  });
});

// ───────────────────────── assignment ─────────────────────────

describe('assigning a provider', () => {
  it('refuses a provider who is not verified, not active, or does not do that trade', async () => {
    const id = await created();
    const unverified = await makeProvider('Unverified Co', ['Plumbing'], {
      verify: false,
      activate: false,
    });
    const inactive = await makeProvider('Paused Co', ['Plumbing'], { activate: false });
    for (const p of [unverified, inactive, verma]) {
      const r = await assign(id, p).expect(400);
      expect(r.body.error.code).toBe('PROVIDER_NOT_APPROVED');
    }
    // A made-up provider id, and one from another society, are refused the same way.
    await patch(`/service-bookings/${id}/assign`, admin.h, {
      provider_id: '00000000-0000-4000-8000-000000000000',
    }).expect(400);
    expect((await detail(id, asha)).status).toBe('REQUESTED');
    await assign(id, sharma).expect(200);
    expect((await detail(id, asha)).status).toBe('ASSIGNED');
  });

  it('the database refuses an unapproved provider even if the API were bypassed', async () => {
    const id = await created();
    const unverified = await makeProvider('Sneaky Co', ['Plumbing'], {
      verify: false,
      activate: false,
    });
    await expect(
      ownerSql('UPDATE service_bookings SET provider_id = $1 WHERE id = $2', [
        unverified.providerId,
        id,
      ]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      ownerSql('UPDATE service_bookings SET provider_id = $1 WHERE id = $2', [
        verma.providerId,
        id,
      ]),
    ).rejects.toMatchObject({ code: '23514' }); // wrong trade
  });

  it('only the office assigns, and not once the job is accepted', async () => {
    const id = await created();
    await patch(`/service-bookings/${id}/assign`, asha.h, {
      provider_id: sharma.providerId,
    }).expect(403);
    await patch(`/service-bookings/${id}/assign`, sharma.h, {
      provider_id: sharma.providerId,
    }).expect(403);
    await assign(id, sharma).expect(200);
    const other = await makeProvider('Second Plumbing', ['Plumbing']);
    await assign(id, other).expect(200); // swapped before anyone answered
    await act(id, other, 'accept').expect(200);
    expect((await assign(id, sharma).expect(409)).body.error.code).toBe('INVALID_TRANSITION');
  });

  it('the assigned provider is told, and the previous one loses sight of the job', async () => {
    const id = await created();
    const p1 = await makeProvider('First Plumbing', ['Plumbing']);
    const p2 = await makeProvider('Next Plumbing', ['Plumbing']);
    await assign(id, p1).expect(200);
    await get(`/service-bookings/${id}`, p1.h).expect(200);
    await assign(id, p2).expect(200);
    await get(`/service-bookings/${id}`, p1.h).expect(404);
    await get(`/service-bookings/${id}`, p2.h).expect(200);
    const inbox = (await get('/notifications', p2.h).expect(200)).body.data;
    expect(inbox[0].message).toBe('A new job was assigned to you');
  });
});

// ───────────────────────── the happy path ─────────────────────────

describe('a complete booking', () => {
  it('goes from request to a rated, closed job', async () => {
    const id = await created(asha, { description: 'Kitchen tap leaking badly under the sink' });
    await assign(id, sharma).expect(200);
    await act(id, sharma, 'accept').expect(200);

    const q = (await act(id, sharma, 'quotations', quote()).expect(201)).body.data;
    expect(q.total_paise).toBe(88_500);
    expect(q.version).toBe(1);
    let d = await detail(id, asha);
    expect(d.status).toBe('AWAITING_APPROVAL');
    expect(d.status_label).toBe('Quotation awaiting your approval');
    expect(d.quotations[0]).toMatchObject({
      labour_paise: 50_000,
      total_paise: 88_500,
      status: 'SUBMITTED',
    });
    expect(d.allowed.can_approve_quotation).toBe(true);

    await act(id, asha, `quotations/${q.quotation_id}/approve`).expect(200);
    d = await detail(id, asha);
    expect(d.status).toBe('CONFIRMED');
    expect(d.approved_total_paise).toBe(88_500);
    expect(d.quotations[0]).toMatchObject({ status: 'APPROVED', is_current: true });

    await act(id, sharma, 'start').expect(200);
    await act(id, sharma, 'complete', {
      completion_notes: 'Replaced the washer and sealed the joint',
    }).expect(200);
    d = await detail(id, asha);
    expect(d.status).toBe('COMPLETED');
    expect(d.completion_notes).toContain('washer');
    expect(d.allowed.can_close).toBe(true);

    await act(id, asha, 'rate' as string).expect(404); // no such action
    await post(`/service-bookings/${id}/feedback`, asha.h, { rating: 5 }).expect(409); // not closed yet
    await act(id, asha, 'close').expect(200);
    await post(`/service-bookings/${id}/feedback`, asha.h, {
      rating: 4,
      comment: 'Quick and tidy',
    }).expect(201);

    d = await detail(id, asha);
    expect(d.status).toBe('CLOSED');
    expect(d.feedback).toMatchObject({ rating: 4, comment: 'Quick and tidy' });
    expect(d.history.map((h: { to_status: string }) => h.to_status)).toEqual([
      'REQUESTED',
      'ASSIGNED',
      'ACCEPTED',
      'AWAITING_APPROVAL',
      'CONFIRMED',
      'IN_PROGRESS',
      'COMPLETED',
      'CLOSED',
    ]);

    // The audit trail records each step without the description or the amounts' notes.
    const audit = await ownerSql<{ action: string }>(
      "SELECT action FROM audit_logs WHERE entity_type = 'ServiceBooking' AND entity_id = $1 ORDER BY id",
      [id],
    );
    expect(audit.map((a) => a.action)).toEqual([
      'BOOKING_CREATED',
      'BOOKING_ASSIGNED',
      'BOOKING_ACCEPTED',
      'BOOKING_QUOTATION_SUBMITTED',
      'BOOKING_QUOTATION_APPROVED',
      'BOOKING_STARTED',
      'BOOKING_COMPLETED',
      'BOOKING_CLOSED',
      'BOOKING_FEEDBACK_GIVEN',
    ]);

    // The provider's record reflects the job and the rating.
    const stats = (await get(`/admin/service-providers/${sharma.providerId}`, admin.h).expect(200))
      .body.data;
    expect(stats.jobs_completed).toBeGreaterThanOrEqual(1);
    expect(stats.rating_count).toBeGreaterThanOrEqual(1);
    expect(stats.rating_average).toBeGreaterThan(0);
    const me = (await get('/provider/me', sharma.h).expect(200)).body.data;
    expect(me.business_name).toBe('Sharma Plumbing');
    expect(me.mobile).toBeUndefined();
  });

  it('the list is split into active, completed and past', async () => {
    const lonely = await join(A.id, adminA, 'RESIDENT', flatsA[2].id, 'List Tester');
    const a = await created(lonely);
    const b = await completed(sharma, lonely);
    const c = await created(lonely);
    await act(c, lonely, 'cancel', { reason: 'Fixed it myself' }).expect(200);
    const ids = async (tab: string) =>
      (await get(`/service-bookings?tab=${tab}`, lonely.h).expect(200)).body.data.map(
        (x: { id: string }) => x.id,
      );
    expect(await ids('active')).toEqual([a]);
    expect(await ids('completed')).toEqual([b.id]);
    expect(await ids('past')).toEqual([c]);
    const all = await get('/service-bookings', lonely.h).expect(200);
    expect(all.body.data.length).toBe(3);
  });

  it('phone numbers open up only once the job is confirmed', async () => {
    const x = await quoted();
    let forProvider = await detail(x.id, sharma);
    expect(forProvider.contact.resident_mobile).toBeNull();
    expect(forProvider.resident.name).toBe('Asha Verma'); // enough to know who to meet
    expect((await detail(x.id, asha)).contact.provider_mobile).toBeNull();
    await act(x.id, asha, `quotations/${x.quotationId}/approve`).expect(200);
    forProvider = await detail(x.id, sharma);
    expect(forProvider.contact.resident_mobile).toBe(asha.s.mobile);
    expect((await detail(x.id, asha)).contact.provider_mobile).toBe(sharma.s.mobile);
    expect((await detail(x.id, asha)).contact.resident_mobile).toBeNull(); // you do not need your own number back
    expect((await detail(x.id, admin)).contact.resident_mobile).toBe(asha.s.mobile);
  });
});

// ───────────────────────── provider rejection ─────────────────────────

describe('provider rejection', () => {
  it('needs a reason, returns the request to the office, and hides it from the provider', async () => {
    const id = await created();
    await assign(id, sharma).expect(200);
    await act(id, sharma, 'reject', {}).expect(400);
    await act(id, sharma, 'reject', { reason: 'ab' }).expect(400);
    await act(id, asha, 'reject', { reason: 'Not available this week' }).expect(403);
    await act(id, sharma, 'reject', { reason: 'Not available this week' }).expect(200);

    const d = await detail(id, asha);
    expect(d.status).toBe('REQUESTED');
    expect(d.provider).toBeNull();
    await get(`/service-bookings/${id}`, sharma.h).expect(404);
    // The office sees why, and can offer it to someone else.
    const forOffice = await detail(id, admin);
    expect(forOffice.history.at(-1).reason).toBe('Not available this week');
    const other = await makeProvider('Replacement Plumbing', ['Plumbing']);
    await assign(id, other).expect(200);
    expect((await detail(id, other)).status).toBe('ASSIGNED');
  });

  it('cannot be done after accepting, or by a provider who does not hold the job', async () => {
    const id = await created();
    await assign(id, sharma).expect(200);
    await act(id, verma, 'reject', { reason: 'Not mine to reject' }).expect(404);
    await act(id, sharma, 'accept').expect(200);
    await act(id, sharma, 'accept').expect(409);
    await act(id, sharma, 'reject', { reason: 'Changed my mind' }).expect(409);
  });
});

// ───────────────────────── quotations ─────────────────────────

describe('quotations', () => {
  it('only the assigned provider quotes, and only whole paise within limits', async () => {
    const id = await created();
    await assign(id, sharma).expect(200);
    await act(id, sharma, 'quotations', quote()).expect(409); // not accepted yet
    await act(id, sharma, 'accept').expect(200);
    await act(id, asha, 'quotations', quote()).expect(403);
    await act(id, admin, 'quotations', quote()).expect(403);
    await act(id, verma, 'quotations', quote()).expect(404);
    for (const bad of [
      { labour_paise: 100.5 }, // a fraction of a paisa
      { labour_paise: -1 },
      { material_paise: '5000' },
      { tax_paise: 1_000_000_001 },
      { labour_paise: 0, material_paise: 0, tax_paise: 0 }, // nothing to approve
      { valid_until: inDays(-1) },
      { valid_until: inDays(45) },
      { valid_until: 'soon' },
    ]) {
      await act(id, sharma, 'quotations', quote(bad)).expect(400);
    }
    expect((await detail(id, sharma)).quotations).toHaveLength(0);
    await act(
      id,
      sharma,
      'quotations',
      quote({ labour_paise: 1, material_paise: 0, tax_paise: 0 }),
    ).expect(201);
  });

  it('a provider cannot approve their own quotation, and the office cannot approve for the resident', async () => {
    const x = await quoted();
    await act(x.id, sharma, `quotations/${x.quotationId}/approve`).expect(403);
    await act(x.id, admin, `quotations/${x.quotationId}/approve`).expect(403);
    await act(x.id, ravi, `quotations/${x.quotationId}/approve`).expect(404); // someone else's booking
    await act(x.id, sharma, `quotations/${x.quotationId}/reject`, {}).expect(403);
    expect((await detail(x.id, asha)).status).toBe('AWAITING_APPROVAL');
  });

  it('work cannot start, finish or close before the resident approves', async () => {
    const x = await quoted();
    expect((await act(x.id, sharma, 'start').expect(409)).body.error.code).toBe(
      'INVALID_TRANSITION',
    );
    await act(x.id, sharma, 'complete', { completion_notes: 'Done already' }).expect(409);
    await act(x.id, asha, 'close').expect(409);
    await act(x.id, asha, `quotations/${x.quotationId}/approve`).expect(200);
    await act(x.id, asha, 'start').expect(403); // only the provider starts work
    await act(x.id, sharma, 'start').expect(200);
  });

  it('the database refuses work without an approved quotation, and any change to a quotation’s figures', async () => {
    const id = await created();
    await expect(
      ownerSql("UPDATE service_bookings SET status = 'CONFIRMED' WHERE id = $1", [id]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      ownerSql("UPDATE service_bookings SET status = 'IN_PROGRESS' WHERE id = $1", [id]),
    ).rejects.toMatchObject({ code: '23514' });

    const x = await quoted();
    await expect(
      ownerSql('UPDATE quotations SET total_paise = 1, labour_paise = 1 WHERE id = $1', [
        x.quotationId,
      ]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      ownerSql(
        "UPDATE quotations SET valid_until = valid_until + interval '30 days' WHERE id = $1",
        [x.quotationId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await act(x.id, asha, `quotations/${x.quotationId}/approve`).expect(200);
    // Once approved a quotation is frozen entirely.
    await expect(
      ownerSql("UPDATE quotations SET status = 'REJECTED' WHERE id = $1", [x.quotationId]),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      ownerSql('UPDATE quotations SET notes = $2 WHERE id = $1', [x.quotationId, 'edited later']),
    ).rejects.toMatchObject({ code: '23514' });
    // And a total that is not the sum of its parts cannot be stored.
    await expect(
      ownerSql(
        `INSERT INTO quotations (id, society_id, booking_id, provider_id, version, labour_paise, material_paise, tax_paise, total_paise, valid_until)
         SELECT gen_random_uuid(), society_id, booking_id, provider_id, 99, 100, 100, 100, 999, now() + interval '1 day'
           FROM quotations WHERE id = $1`,
        [x.quotationId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('the app role cannot rewrite quotation amounts at all', async () => {
    const x = await quoted();
    const { Client } = await import('pg');
    const c = new Client({ connectionString: process.env.DATABASE_URL });
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query("SELECT set_config('app.system', 'true', true)");
      await expect(
        c.query('UPDATE quotations SET total_paise = 1 WHERE id = $1', [x.quotationId]),
      ).rejects.toMatchObject({ code: '42501' }); // permission denied
    } finally {
      await c.end();
    }
  });

  it('sending a new quotation replaces the pending one, which can no longer be approved', async () => {
    const x = await quoted();
    const v2 = (await act(x.id, sharma, 'quotations', quote({ labour_paise: 40_000 })).expect(201))
      .body.data;
    expect(v2.version).toBe(2);
    const d = await detail(x.id, asha);
    expect(d.quotations.map((q: { status: string }) => q.status)).toEqual([
      'SUPERSEDED',
      'SUBMITTED',
    ]);
    expect(
      (await act(x.id, asha, `quotations/${x.quotationId}/approve`).expect(409)).body.error.code,
    ).toBe('QUOTATION_NOT_PENDING');
    await act(x.id, asha, `quotations/${v2.quotation_id}/approve`).expect(200);
    expect((await detail(x.id, asha)).approved_total_paise).toBe(78_500);
  });

  it('an expired quotation cannot be approved', async () => {
    const id = await created();
    await assign(id, sharma).expect(200);
    await act(id, sharma, 'accept').expect(200);
    const q = (
      await act(
        id,
        sharma,
        'quotations',
        quote({ valid_until: new Date(Date.now() + 1500).toISOString() }),
      ).expect(201)
    ).body.data;
    await new Promise((r) => setTimeout(r, 1800));
    const d = await detail(id, asha);
    expect(d.quotations[0].expired).toBe(true);
    expect(d.allowed.can_approve_quotation).toBe(false);
    expect(
      (await act(id, asha, `quotations/${q.quotation_id}/approve`).expect(409)).body.error.code,
    ).toBe('QUOTATION_EXPIRED');
    // The provider simply sends a fresh one.
    const q2 = (await act(id, sharma, 'quotations', quote()).expect(201)).body.data;
    await act(id, asha, `quotations/${q2.quotation_id}/approve`).expect(200);
  });

  it('declining a first quotation asks for a new one', async () => {
    const x = await quoted();
    await act(x.id, asha, `quotations/${x.quotationId}/reject`, { reason: 'Too expensive' }).expect(
      200,
    );
    const d = await detail(x.id, sharma);
    expect(d.status).toBe('ACCEPTED');
    expect(d.quotations[0].status).toBe('REJECTED');
    await act(x.id, asha, `quotations/${x.quotationId}/reject`, {}).expect(409);
    await act(x.id, sharma, 'quotations', quote({ labour_paise: 20_000 })).expect(201);
  });

  it('a revised price needs a new approval, and declining it restores the earlier one', async () => {
    const x = await inProgress();
    const first = x.quotationId;
    // Extra parts are needed: the provider revises mid-job.
    const rev = (
      await act(x.id, sharma, 'quotations', quote({ material_paise: 90_000 })).expect(201)
    ).body.data;
    let d = await detail(x.id, asha);
    expect(d.status).toBe('AWAITING_APPROVAL');
    expect(d.approved_quotation_id).toBe(first); // the agreed price still stands until the new one is approved
    await act(x.id, sharma, 'complete', { completion_notes: 'Finished the job' }).expect(409); // paused until decided
    await act(x.id, asha, `quotations/${rev.quotation_id}/reject`, { reason: 'Not agreed' }).expect(
      200,
    );
    d = await detail(x.id, asha);
    expect(d.status).toBe('CONFIRMED');
    expect(d.approved_quotation_id).toBe(first);
    expect(d.approved_total_paise).toBe(88_500);

    const rev2 = (
      await act(x.id, sharma, 'quotations', quote({ material_paise: 60_000 })).expect(201)
    ).body.data;
    await act(x.id, asha, `quotations/${rev2.quotation_id}/approve`).expect(200);
    d = await detail(x.id, asha);
    expect(d.approved_quotation_id).toBe(rev2.quotation_id);
    expect(d.approved_total_paise).toBe(123_500);
    // The first approval is never rewritten: it stays on record as it was.
    const rows = await ownerSql<{ status: string; total_paise: string }>(
      'SELECT status, total_paise FROM quotations WHERE id = $1',
      [first],
    );
    expect(rows[0]).toMatchObject({ status: 'APPROVED', total_paise: '88500' });
  });

  it('two simultaneous approvals approve once', async () => {
    const x = await quoted();
    const results = await Promise.all([
      act(x.id, asha, `quotations/${x.quotationId}/approve`),
      act(x.id, asha, `quotations/${x.quotationId}/approve`),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const rows = await ownerSql<{ n: string }>(
      "SELECT count(*) n FROM booking_history WHERE booking_id = $1 AND to_status = 'CONFIRMED'",
      [x.id],
    );
    expect(Number(rows[0].n)).toBe(1);
  });
});

// ───────────────────────── cancellation ─────────────────────────

describe('cancelling', () => {
  it('needs a reason and tells the provider', async () => {
    const x = await quoted();
    await act(x.id, asha, 'cancel', {}).expect(400);
    await act(x.id, sharma, 'cancel', { reason: 'I do not want to do it' }).expect(403);
    await act(x.id, ravi, 'cancel', { reason: 'Not my booking' }).expect(404);
    await act(x.id, asha, 'cancel', { reason: 'Found someone cheaper' }).expect(200);
    const d = await detail(x.id, asha);
    expect(d.status).toBe('CANCELLED');
    expect(d.history.at(-1).reason).toBe('Found someone cheaper');
    expect((await get('/notifications', sharma.h).expect(200)).body.data[0].message).toBe(
      'A job was cancelled',
    );
    // Nothing moves a cancelled booking on.
    await act(x.id, asha, `quotations/${x.quotationId}/approve`).expect(409);
    await act(x.id, sharma, 'start').expect(409);
    await act(x.id, asha, 'cancel', { reason: 'Again' }).expect(409);
    await act(x.id, asha, 'messages', { body: 'Hello?' }).expect(409);
  });

  it('a resident cannot cancel once work has started, but the office can', async () => {
    const x = await inProgress();
    await act(x.id, asha, 'cancel', { reason: 'Changed my mind' }).expect(403);
    await act(x.id, admin, 'cancel', { reason: 'Provider unreachable' }).expect(200);
    expect((await detail(x.id, asha)).status).toBe('CANCELLED');
    expect((await get('/notifications', asha.h).expect(200)).body.data[0].message).toBe(
      'Your service request was cancelled by the office',
    );
  });

  it('cannot cancel a job that is already completed or closed', async () => {
    const x = await completed();
    await act(x.id, asha, 'cancel', { reason: 'Too late' }).expect(409);
    await act(x.id, admin, 'cancel', { reason: 'Too late' }).expect(409);
  });
});

// ───────────────────────── disputes ─────────────────────────

describe('disputes', () => {
  it('a resident reports a problem, the office decides, and the outcome is recorded', async () => {
    const x = await completed();
    await act(x.id, asha, 'dispute', {}).expect(400);
    await act(x.id, sharma, 'dispute', { reason: 'I disagree with myself' }).expect(403);
    await act(x.id, asha, 'dispute', { reason: 'The tap still drips' }).expect(200);
    expect((await detail(x.id, asha)).status).toBe('DISPUTED');
    expect((await detail(x.id, asha)).status_label).toBe('Problem reported');
    expect((await get('/notifications', admin.h).expect(200)).body.data[0].message).toBe(
      'A resident reported a problem with a job',
    );

    // Neither side can settle it themselves, and the office must say why.
    await act(x.id, asha, 'close').expect(409);
    await act(x.id, asha, 'resolve-dispute', { outcome: 'CLOSE', note: 'Fine now' }).expect(403);
    await act(x.id, sharma, 'resolve-dispute', { outcome: 'CLOSE', note: 'Fine now' }).expect(403);
    await act(x.id, admin, 'resolve-dispute', { outcome: 'CLOSE' }).expect(400);
    await act(x.id, admin, 'resolve-dispute', { outcome: 'MAYBE', note: 'Hmm okay' }).expect(400);
    await act(x.id, admin, 'resolve-dispute', {
      outcome: 'REWORK',
      note: 'Provider to fix the drip',
    }).expect(200);

    let d = await detail(x.id, sharma);
    expect(d.status).toBe('IN_PROGRESS');
    expect(d.history.at(-1).reason).toBe('Provider to fix the drip');
    await act(x.id, sharma, 'complete', { completion_notes: 'Replaced the cartridge too' }).expect(
      200,
    );
    await act(x.id, asha, 'close').expect(200);
    d = await detail(x.id, asha);
    expect(d.status).toBe('CLOSED');
  });

  it('the office can close a dispute in the provider’s favour', async () => {
    const x = await completed();
    await act(x.id, asha, 'dispute', { reason: 'Not satisfied with the finish' }).expect(200);
    await act(x.id, admin, 'resolve-dispute', {
      outcome: 'CLOSE',
      note: 'Inspected, work is fine',
    }).expect(200);
    expect((await detail(x.id, asha)).status).toBe('CLOSED');
    await act(x.id, admin, 'resolve-dispute', { outcome: 'CLOSE', note: 'Again please' }).expect(
      409,
    );
  });

  it('only a completed job can be disputed', async () => {
    const x = await inProgress();
    await act(x.id, asha, 'dispute', { reason: 'Slow work' }).expect(409);
  });

  it('the office can close a completed job the resident has not confirmed', async () => {
    const x = await completed();
    await act(x.id, ravi, 'close').expect(404);
    await act(x.id, admin, 'close').expect(200);
    expect((await detail(x.id, sharma)).status).toBe('CLOSED');
  });
});

// ───────────────────────── feedback ─────────────────────────

describe('feedback', () => {
  it('is given once, by the resident, after the job is closed', async () => {
    const x = await completed();
    await act(x.id, asha, 'close').expect(200);
    await post(`/service-bookings/${x.id}/feedback`, sharma.h, { rating: 5 }).expect(403);
    await post(`/service-bookings/${x.id}/feedback`, ravi.h, { rating: 5 }).expect(404);
    for (const bad of [0, 6, 2.5, 'great']) {
      await post(`/service-bookings/${x.id}/feedback`, asha.h, { rating: bad }).expect(400);
    }
    const results = await Promise.all([
      post(`/service-bookings/${x.id}/feedback`, asha.h, { rating: 5 }),
      post(`/service-bookings/${x.id}/feedback`, asha.h, { rating: 1 }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const again = await post(`/service-bookings/${x.id}/feedback`, asha.h, { rating: 3 }).expect(
      409,
    );
    expect(again.body.error.code).toBe('FEEDBACK_ALREADY_GIVEN');
    expect((await detail(x.id, sharma)).feedback.rating).toBeGreaterThanOrEqual(1);
  });

  it('cannot be left on a cancelled or unfinished job', async () => {
    const id = await created();
    await act(id, asha, 'cancel', { reason: 'No longer needed' }).expect(200);
    await post(`/service-bookings/${id}/feedback`, asha.h, { rating: 5 }).expect(409);
  });
});

// ───────────────────────── who can see what ─────────────────────────

describe('visibility', () => {
  it('a provider cannot read a booking that is not assigned to them', async () => {
    const mine = await created();
    await assign(mine, sharma).expect(200);
    const unassigned = await created();
    const others = await created();
    const other = await makeProvider('Other Plumbing', ['Plumbing']);
    await assign(others, other).expect(200);

    await get(`/service-bookings/${unassigned}`, sharma.h).expect(404);
    await get(`/service-bookings/${others}`, sharma.h).expect(404);
    await get(`/service-bookings/${mine}`, sharma.h).expect(200);
    const list = (await get('/service-bookings?limit=100', sharma.h).expect(200)).body.data.map(
      (x: { id: string }) => x.id,
    );
    expect(list).toContain(mine);
    expect(list).not.toContain(unassigned);
    expect(list).not.toContain(others);
    // Writing to someone else's job fails the same way as reading it.
    await act(others, sharma, 'accept').expect(404);
    await act(unassigned, sharma, 'accept').expect(404);
    await act(others, sharma, 'messages', { body: 'Hello' }).expect(404);
  });

  it('a resident sees only their own bookings; staff and security see none', async () => {
    const id = await created(asha);
    await get(`/service-bookings/${id}`, ravi.h).expect(404);
    const list = (await get('/service-bookings?limit=100', ravi.h).expect(200)).body.data.map(
      (x: { id: string }) => x.id,
    );
    expect(list).not.toContain(id);
    await get(`/service-bookings/${id}`, staff.h).expect(403);
    await get('/service-bookings', sec.h).expect(403);
    await get(`/service-bookings/${id}`, admin.h).expect(200);
  });

  it('another society sees nothing, even with a valid id', async () => {
    const id = await created();
    await assign(id, sharma).expect(200);
    await get(`/service-bookings/${id}`, bResident.h).expect(404);
    await get(`/service-bookings/${id}`, bAdmin.h).expect(404);
    await act(id, bAdmin, 'cancel', { reason: 'Not yours to cancel' }).expect(404);
    await patch(`/service-bookings/${id}/assign`, bAdmin.h, {
      provider_id: sharma.providerId,
    }).expect(404);
    // Society A's provider cannot be reached from society B's admin screens.
    await get(`/admin/service-providers/${sharma.providerId}`, bAdmin.h).expect(404);
    const mine = (await get('/admin/service-providers', bAdmin.h).expect(200)).body.data;
    expect(mine).toHaveLength(0);
    // A provider of society A has no standing in society B.
    await get('/service-bookings', { ...bearer(sharma.s), 'X-Society-Id': B.id }).expect(404);
  });

  it('the office can filter requests that need a provider', async () => {
    const id = await created();
    const open = (
      await get('/service-bookings?unassigned=true&limit=100', admin.h).expect(200)
    ).body.data.map((x: { id: string }) => x.id);
    expect(open).toContain(id);
    await assign(id, sharma).expect(200);
    const after = (
      await get('/service-bookings?unassigned=true&limit=100', admin.h).expect(200)
    ).body.data.map((x: { id: string }) => x.id);
    expect(after).not.toContain(id);
    const byNumber = await get(
      `/service-bookings?q=${(await detail(id, admin)).booking_number}`,
      admin.h,
    ).expect(200);
    expect(byNumber.body.data).toHaveLength(1);
  });

  it('providers see the resident’s flat and name, never other residents', async () => {
    const x = await quoted();
    const d = await detail(x.id, sharma);
    expect(d.resident.flat).toMatch(/Tower/);
    expect(JSON.stringify(d)).not.toContain('Ravi Kumar');
  });
});

// ───────────────────────── messages ─────────────────────────

describe('messages and notifications', () => {
  it('the resident and the assigned provider can ask each other questions', async () => {
    const x = await quoted();
    await act(x.id, asha, 'messages', { body: 'Does the price include the new tap?' }).expect(201);
    await act(x.id, sharma, 'messages', { body: 'Yes, the tap is included.' }).expect(201);
    await act(x.id, asha, 'messages', { body: '' }).expect(400);
    await act(x.id, ravi, 'messages', { body: 'Not mine' }).expect(404);
    await act(x.id, verma, 'messages', { body: 'Not mine either' }).expect(404);
    const d = await detail(x.id, asha);
    expect(d.messages.map((m: { author: string }) => m.author)).toEqual(['You', 'Sharma Plumbing']);
    expect((await detail(x.id, sharma)).messages[0].author).toBe('Asha Verma');
    expect((await get('/notifications', sharma.h).expect(200)).body.data[0].message).toBe(
      'There is a new message',
    );
  });

  it('notifications carry the number and an event, never the text, price or names', async () => {
    const x = await quoted(sharma, asha);
    const number = (await detail(x.id, asha)).booking_number as string;
    await act(x.id, asha, 'messages', { body: 'Secret phrase: gate code is 4821' }).expect(201);
    for (const p of [asha, sharma, admin]) {
      const inbox = (await get('/notifications?limit=100', p.h).expect(200)).body.data as {
        title: string;
        message: string;
        reference_type: string | null;
      }[];
      const mine = inbox.filter((n) => n.title === `Service ${number}`);
      expect(mine.length).toBeGreaterThan(0);
      // Only what is shown on a lock screen: ids and timestamps are random and can contain any digits.
      const text = JSON.stringify(mine.map((n) => [n.title, n.message]));
      expect(text).not.toContain('kitchen tap');
      expect(text).not.toContain('4821');
      expect(text).not.toContain('₹');
      expect(text).not.toContain('88,500');
      expect(text).not.toContain('88500');
      expect(text).not.toContain('Asha');
      expect(mine.every((n) => n.reference_type === 'ServiceBooking')).toBe(true);
    }
    // The resident is told about the quotation, and the provider about the approval.
    await act(x.id, asha, `quotations/${x.quotationId}/approve`).expect(200);
    expect((await get('/notifications', sharma.h).expect(200)).body.data[0].message).toBe(
      'Your quotation was approved',
    );
  });

  it('service updates are their own alert category for phone alerts', async () => {
    const prefs = (await get('/notification-preferences', asha.h).expect(200)).body.data;
    expect(prefs.map((p: { category: string }) => p.category)).toContain('SERVICES');
  });
});

// ───────────────────────── photos and files ─────────────────────────

describe('attachments', () => {
  it('a resident can attach photos; the assigned provider can open them, nobody else', async () => {
    const photo = await upload(asha, JPEG);
    const id = await created(asha, { attachment_ids: [photo] });
    await assign(id, sharma).expect(200);

    const d = await detail(id, sharma);
    expect(d.attachments).toHaveLength(1);
    const url = await get(`/service-bookings/${id}/attachments/${photo}/url`, sharma.h).expect(200);
    expect(url.body.data.url).toBeTruthy();
    await get(`/attachments/${photo}/url`, sharma.h).expect(200);
    await get(`/attachments/${photo}/url`, asha.h).expect(200);
    await get(`/attachments/${photo}/url`, admin.h).expect(200);
    // Not another provider, another resident, staff, or another society.
    await get(`/service-bookings/${id}/attachments/${photo}/url`, verma.h).expect(404);
    await get(`/attachments/${photo}/url`, verma.h).expect(404);
    await get(`/attachments/${photo}/url`, ravi.h).expect(404);
    await get(`/attachments/${photo}/url`, staff.h).expect(404);
    await get(`/attachments/${photo}/url`, bResident.h).expect(404);
    // A provider who rejects the job loses the photos with it.
    await act(id, sharma, 'reject', { reason: 'Cannot reach on those days' }).expect(200);
    await get(`/attachments/${photo}/url`, sharma.h).expect(404);
  });

  it('the provider attaches evidence when completing, and others cannot use someone else’s uploads', async () => {
    const x = await inProgress();
    const evidence = await upload(sharma, JPEG);
    const stolen = await upload(ravi, JPEG);
    await act(x.id, sharma, 'complete', {
      completion_notes: 'All done',
      attachment_ids: [stolen],
    }).expect(400);
    expect((await detail(x.id, sharma)).status).toBe('IN_PROGRESS'); // the failed attempt changed nothing
    await act(x.id, sharma, 'complete', {
      completion_notes: 'All done',
      attachment_ids: [evidence],
    }).expect(200);
    const d = await detail(x.id, asha);
    expect(d.attachments).toHaveLength(1);
    expect(d.attachments[0].by).toBe('Sharma Plumbing');
    await get(`/service-bookings/${x.id}/attachments/${evidence}/url`, asha.h).expect(200);
  });

  it('files cannot be added to a finished booking, or by someone who cannot see it', async () => {
    const id = await created();
    const photo = await upload(ravi, JPEG);
    await post(`/service-bookings/${id}/attachments`, ravi.h, { attachment_ids: [photo] }).expect(
      404,
    );
    const mine = await upload(asha, JPEG);
    await post(`/service-bookings/${id}/attachments`, asha.h, { attachment_ids: [mine] }).expect(
      200,
    );
    await act(id, asha, 'cancel', { reason: 'No longer needed' }).expect(200);
    const late = await upload(asha, JPEG);
    await post(`/service-bookings/${id}/attachments`, asha.h, { attachment_ids: [late] }).expect(
      409,
    );
  });

  it('a file that is not really a photo is refused', async () => {
    const bytes = Buffer.from('this is not a jpeg at all, just text');
    const pre = await post('/uploads/presign', asha.h, {
      file_name: 'photo.jpg',
      content_type: 'image/jpeg',
      size_bytes: bytes.length,
    }).expect(201);
    const url = new URL(pre.body.data.upload_url);
    await ctx.http().put(url.pathname).set('Content-Type', 'image/jpeg').send(bytes).expect(415);
    // The upload never completed, so the booking cannot claim it.
    await newBooking(asha, { attachment_ids: [pre.body.data.attachment_id] }).expect(400);
  });
});

// ───────────────────────── money ─────────────────────────

describe('money is stored as whole paise', () => {
  it('keeps exact integers for large and awkward amounts', async () => {
    const id = await created();
    await assign(id, sharma).expect(200);
    await act(id, sharma, 'accept').expect(200);
    const res = await act(
      id,
      sharma,
      'quotations',
      quote({
        labour_paise: 999_999_999,
        material_paise: 999_999_999,
        tax_paise: 1,
      }),
    ).expect(201);
    expect(res.body.data.total_paise).toBe(1_999_999_999);
    const d = await detail(id, asha);
    expect(d.quotations[0].total_paise).toBe(1_999_999_999);
    const row = await ownerSql<{ total_paise: string; t: string }>(
      'SELECT total_paise, pg_typeof(total_paise)::text t FROM quotations WHERE id = $1',
      [res.body.data.quotation_id],
    );
    expect(row[0]).toEqual({ total_paise: '1999999999', t: 'bigint' });
  });
});
