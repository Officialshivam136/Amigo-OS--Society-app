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
let flatsA: { id: string; flat_number: string }[];
let flatsB: { id: string }[];
let buildingA: string;
let buildingB: string;

interface Person {
  s: Session;
  membershipId: string;
  h: Record<string, string>;
}
let asha: Person; // resident, flat 0
let ravi: Person; // resident, flat 1
let sec1: Person; // security
let sec2: Person;
let bResident: Person;
let bSecurity: Person;

const api = (p: string) => `/api/v1${p}`;
const get = (p: string, h: Record<string, string>) => ctx.http().get(api(p)).set(h);
const post = (p: string, h: Record<string, string>, body: object = {}) =>
  ctx.http().post(api(p)).set(h).send(body);
const patch = (p: string, h: Record<string, string>, body: object) =>
  ctx.http().patch(api(p)).set(h).send(body);
const adminH = () => inSociety(adminA, A.id);

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);

/** A unique, valid-looking plate. The test DB persists across runs, so plates must not repeat. */
let plateCounter = Math.floor(Math.random() * 5000);
const plate = () => `MH12TS${String(1000 + ++plateCounter).padStart(4, '0')}`;

async function join(
  societyId: string,
  admin: Session,
  role: 'RESIDENT' | 'SECURITY',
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

const newReport = (p: Person, extra: Record<string, unknown> = {}, headers = {}) =>
  ctx
    .http()
    .post(api('/parking-reports'))
    .set({ ...p.h, ...headers })
    .send({
      category: 'BLOCKED_PARKING',
      location: 'Near tower gate',
      description: 'A car is blocking my slot since morning',
      ...extra,
    });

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

const toAssigned = async (id: string, to: Person) => {
  await patch(`/parking-reports/${id}/status`, adminH(), { status: 'UNDER_REVIEW' }).expect(200);
  await patch(`/parking-reports/${id}/assign`, adminH(), {
    assignee_membership_id: to.membershipId,
  }).expect(200);
};
const toResolved = async (id: string, sec: Person) => {
  await toAssigned(id, sec);
  await patch(`/parking-reports/${id}/status`, sec.h, { status: 'IN_PROGRESS' }).expect(200);
  await patch(`/parking-reports/${id}/status`, sec.h, {
    status: 'RESOLVED',
    reason: 'Owner contacted, vehicle moved',
  }).expect(200);
};

beforeAll(async () => {
  ctx = await createTestApp();
  const a = await createSociety(ctx, 'PRKA', nextMobile(), 'Admin A');
  const b = await createSociety(ctx, 'PRKB', nextMobile(), 'Admin B');
  A = a;
  B = b;
  const mob = async (id: string) =>
    (await ownerSql<{ mobile: string }>('SELECT mobile FROM users WHERE id = $1', [id]))[0].mobile;
  adminA = await login(ctx, await mob(a.admin_user_id));
  adminB = await login(ctx, await mob(b.admin_user_id));

  const made: string[] = [];
  for (const [admin, soc, code] of [
    [adminA, A.id, 'P1'],
    [adminB, B.id, 'P9'],
  ] as const) {
    const bld = await post('/admin/buildings', inSociety(admin, soc), {
      name: 'Tower',
      code,
    }).expect(201);
    made.push(bld.body.data.id);
    await post(`/admin/buildings/${bld.body.data.id}/flats/generate`, inSociety(admin, soc), {
      from_floor: 1,
      to_floor: 2,
      flats_per_floor: 2,
    }).expect(200);
  }
  [buildingA, buildingB] = made;
  flatsA = (await get('/admin/flats?limit=100', adminH()).expect(200)).body.data;
  flatsB = (await get('/admin/flats?limit=100', inSociety(adminB, B.id)).expect(200)).body.data;

  asha = await join(A.id, adminA, 'RESIDENT', flatsA[0].id, 'Asha Verma');
  ravi = await join(A.id, adminA, 'RESIDENT', flatsA[1].id, 'Ravi Kumar');
  sec1 = await join(A.id, adminA, 'SECURITY', null, 'Gopal Guard');
  sec2 = await join(A.id, adminA, 'SECURITY', null, 'Hari Guard');
  bResident = await join(B.id, adminB, 'RESIDENT', flatsB[0].id, 'Bela Other');
  bSecurity = await join(B.id, adminB, 'SECURITY', null, 'Bhim Guard');
});
afterAll(() => ctx.app.close());
beforeEach(() =>
  ownerSql(
    "DELETE FROM rate_limit_events WHERE bucket IN ('parking_report:user', 'upload_presign:user')",
  ),
);

// ───────────────────────── vehicles ─────────────────────────

describe('vehicles', () => {
  it('registers a vehicle, normalising the plate, and lists only the owner’s own', async () => {
    const p = plate();
    const spaced = `${p.slice(0, 2)} ${p.slice(2, 4)}-${p.slice(4).toLowerCase()}`;
    const r = await post('/vehicles', asha.h, {
      registration_number: spaced,
      vehicle_type: 'CAR',
      make_model: 'Maruti Swift',
      colour: 'White',
    }).expect(201);
    expect(r.body.data.registration_number).toBe(p);
    expect(r.body.data.flat).toContain(flatsA[0].flat_number);
    expect(r.body.data.owner).toBeUndefined(); // residents do not need to see their own owner block

    const mine = await get('/vehicles', asha.h).expect(200);
    expect(mine.body.data.map((v: { id: string }) => v.id)).toContain(r.body.data.id);
    const theirs = await get('/vehicles', ravi.h).expect(200);
    expect(theirs.body.data.map((v: { id: string }) => v.id)).not.toContain(r.body.data.id);
  });

  it('rejects a duplicate registration, however it is typed (spec: duplicate vehicle registration)', async () => {
    const p = plate();
    await post('/vehicles', asha.h, { registration_number: p, vehicle_type: 'CAR' }).expect(201);
    const dup = await post('/vehicles', ravi.h, {
      registration_number: ` ${p.toLowerCase()} `,
      vehicle_type: 'CAR',
    }).expect(409);
    expect(dup.body.error.code).toBe('DUPLICATE_VEHICLE');
  });

  it('the same plate may exist in a different society', async () => {
    const p = plate();
    await post('/vehicles', asha.h, { registration_number: p, vehicle_type: 'CAR' }).expect(201);
    await post('/vehicles', bResident.h, { registration_number: p, vehicle_type: 'CAR' }).expect(
      201,
    );
  });

  it('rejects junk plates and unknown fields', async () => {
    for (const bad of ['', 'ab', 'ABCDEFG', '12345678', '!!!!1234']) {
      await post('/vehicles', asha.h, { registration_number: bad, vehicle_type: 'CAR' }).expect(
        400,
      );
    }
    await post('/vehicles', asha.h, {
      registration_number: plate(),
      vehicle_type: 'CAR',
      status: 'ACTIVE',
      assigned_slot_id: null,
    }).expect(400);
  });

  it('a deactivated vehicle’s plate can be registered again by someone else', async () => {
    const p = plate();
    const v = await post('/vehicles', asha.h, {
      registration_number: p,
      vehicle_type: 'CAR',
    }).expect(201);
    await patch(`/vehicles/${v.body.data.id}`, asha.h, { status: 'INACTIVE' }).expect(200);
    const again = await post('/vehicles', ravi.h, {
      registration_number: p,
      vehicle_type: 'TWO_WHEELER',
    }).expect(201);
    expect(again.body.data.flat).toContain(flatsA[1].flat_number);
  });

  it('limits how many vehicles one person can register', async () => {
    const who = await join(A.id, adminA, 'RESIDENT', flatsA[2].id, 'Many Cars');
    for (let i = 0; i < 10; i++) {
      await post('/vehicles', who.h, { registration_number: plate(), vehicle_type: 'CAR' }).expect(
        201,
      );
    }
    const over = await post('/vehicles', who.h, {
      registration_number: plate(),
      vehicle_type: 'CAR',
    }).expect(400);
    expect(over.body.error.code).toBe('LIMIT_REACHED');
  });

  it('a resident cannot edit someone else’s vehicle, or assign slots', async () => {
    const v = await post('/vehicles', asha.h, {
      registration_number: plate(),
      vehicle_type: 'CAR',
    }).expect(201);
    await patch(`/vehicles/${v.body.data.id}`, ravi.h, { colour: 'Red' }).expect(404);
    await patch(`/vehicles/${v.body.data.id}`, asha.h, { assigned_slot_id: null }).expect(403);
    const ok = await patch(`/vehicles/${v.body.data.id}`, asha.h, { colour: 'Blue' }).expect(200);
    expect(ok.body.data.colour).toBe('Blue');
  });

  it('security can look vehicles up, with owner name and flat but no mobile number', async () => {
    const p = plate();
    await post('/vehicles', asha.h, { registration_number: p, vehicle_type: 'CAR' }).expect(201);
    const found = await get(`/vehicles?q=${p.slice(-6)}`, sec1.h).expect(200);
    expect(found.body.data).toHaveLength(1);
    expect(found.body.data[0].owner.name).toBe('Asha Verma');
    expect(JSON.stringify(found.body)).not.toMatch(/\+91\d{10}/);
    await post('/vehicles', sec1.h, { registration_number: plate(), vehicle_type: 'CAR' }).expect(
      403,
    );
  });
});

// ───────────────────────── slots ─────────────────────────

describe('parking slots', () => {
  it('admin generates slots in bulk; running it twice creates nothing new', async () => {
    const prefix = `G${Math.floor(Math.random() * 900) + 100}-`;
    const r1 = await post('/admin/parking-slots/generate', adminH(), {
      building_id: buildingA,
      prefix,
      from: 1,
      to: 5,
    }).expect(200);
    expect(r1.body.data).toMatchObject({ requested: 5, created: 5, skipped: 0 });
    const r2 = await post('/admin/parking-slots/generate', adminH(), {
      building_id: buildingA,
      prefix,
      from: 1,
      to: 7,
    }).expect(200);
    expect(r2.body.data).toMatchObject({ requested: 7, created: 2, skipped: 5 });
    await post('/admin/parking-slots/generate', adminH(), {
      building_id: buildingA,
      from: 5,
      to: 2,
    }).expect(400);
    await post('/admin/parking-slots/generate', adminH(), {
      building_id: buildingA,
      from: 1,
      to: 600,
    }).expect(400);
  });

  it('rejects a duplicate slot, an unknown building, and another society’s building or flat', async () => {
    const n = `D${Math.floor(Math.random() * 90000)}`;
    await post('/admin/parking-slots', adminH(), { building_id: buildingA, slot_number: n }).expect(
      201,
    );
    const dup = await post('/admin/parking-slots', adminH(), {
      building_id: buildingA,
      slot_number: n.toLowerCase(),
    }).expect(409);
    expect(dup.body.error.code).toBe('CONFLICT');
    await post('/admin/parking-slots', adminH(), {
      building_id: buildingB,
      slot_number: 'X1',
    }).expect(400);
    await post('/admin/parking-slots', adminH(), {
      building_id: buildingA,
      slot_number: `${n}F`,
      assigned_flat_id: flatsB[0].id,
    }).expect(400);
  });

  it('only the admin manages slots; security may view them; residents see only their flat’s slots', async () => {
    await post('/admin/parking-slots', asha.h, {
      building_id: buildingA,
      slot_number: 'Z1',
    }).expect(403);
    await post('/admin/parking-slots', sec1.h, {
      building_id: buildingA,
      slot_number: 'Z1',
    }).expect(403);
    await get('/parking-slots', sec1.h).expect(200);
    await get('/parking-slots', asha.h).expect(403);
    await get('/parking-slots/my', sec1.h).expect(403);

    const n = `M${Math.floor(Math.random() * 90000)}`;
    const slot = await post('/admin/parking-slots', adminH(), {
      building_id: buildingA,
      slot_number: n,
      assigned_flat_id: flatsA[0].id,
    }).expect(201);
    const mine = await get('/parking-slots/my', asha.h).expect(200);
    expect(mine.body.data.map((s: { id: string }) => s.id)).toContain(slot.body.data.id);
    const others = await get('/parking-slots/my', ravi.h).expect(200);
    expect(others.body.data.map((s: { id: string }) => s.id)).not.toContain(slot.body.data.id);
  });

  it('assigns a vehicle to a slot allocated to its flat (spec: invalid slot / unauthorized assignment)', async () => {
    const slotOf = async (n: string, flat: string | null) =>
      (
        await post('/admin/parking-slots', adminH(), {
          building_id: buildingA,
          slot_number: n,
          ...(flat ? { assigned_flat_id: flat } : {}),
        }).expect(201)
      ).body.data;
    const base = `V${Math.floor(Math.random() * 90000)}`;
    const mineSlot = await slotOf(`${base}A`, flatsA[0].id);
    const otherSlot = await slotOf(`${base}B`, flatsA[1].id);
    const freeSlot = await slotOf(`${base}C`, null);
    const car = (
      await post('/vehicles', asha.h, { registration_number: plate(), vehicle_type: 'CAR' }).expect(
        201,
      )
    ).body.data;

    // a slot that does not exist
    const missing = await patch(`/vehicles/${car.id}`, adminH(), {
      assigned_slot_id: '019a0000-0000-7000-8000-000000000000',
    }).expect(400);
    expect(missing.body.error.code).toBe('INVALID_REFERENCE');
    // a slot that belongs to another flat, or to nobody
    const wrong = await patch(`/vehicles/${car.id}`, adminH(), {
      assigned_slot_id: otherSlot.id,
    }).expect(400);
    expect(wrong.body.error.code).toBe('SLOT_NOT_ALLOWED');
    await patch(`/vehicles/${car.id}`, adminH(), { assigned_slot_id: freeSlot.id }).expect(400);
    // the resident cannot do it, even for their own slot
    await patch(`/vehicles/${car.id}`, asha.h, { assigned_slot_id: mineSlot.id }).expect(403);
    // another society's admin cannot see the vehicle at all
    await patch(`/vehicles/${car.id}`, inSociety(adminB, B.id), {
      assigned_slot_id: mineSlot.id,
    }).expect(404);

    const ok = await patch(`/vehicles/${car.id}`, adminH(), {
      assigned_slot_id: mineSlot.id,
    }).expect(200);
    expect(ok.body.data.slot.label).toContain(`${base}A`);

    // a second vehicle cannot take the same slot
    const car2 = (
      await post('/vehicles', asha.h, {
        registration_number: plate(),
        vehicle_type: 'TWO_WHEELER',
      }).expect(201)
    ).body.data;
    const taken = await patch(`/vehicles/${car2.id}`, adminH(), {
      assigned_slot_id: mineSlot.id,
    }).expect(409);
    expect(taken.body.error.code).toBe('SLOT_TAKEN');

    // the slot cannot be reallocated or switched off while a vehicle uses it
    const busy = await patch(`/admin/parking-slots/${mineSlot.id}`, adminH(), {
      assigned_flat_id: flatsA[1].id,
    }).expect(409);
    expect(busy.body.error.code).toBe('SLOT_IN_USE');
    await patch(`/admin/parking-slots/${mineSlot.id}`, adminH(), { status: 'INACTIVE' }).expect(
      409,
    );

    // deactivating the vehicle frees the slot
    await patch(`/vehicles/${car.id}`, asha.h, { status: 'INACTIVE' }).expect(200);
    await patch(`/admin/parking-slots/${mineSlot.id}`, adminH(), {
      assigned_flat_id: flatsA[1].id,
    }).expect(200);
  });

  it('the database itself refuses a vehicle in a slot of another flat', async () => {
    const car = (
      await post('/vehicles', asha.h, { registration_number: plate(), vehicle_type: 'CAR' }).expect(
        201,
      )
    ).body.data;
    const n = `W${Math.floor(Math.random() * 90000)}`;
    const slot = (
      await post('/admin/parking-slots', adminH(), {
        building_id: buildingA,
        slot_number: n,
        assigned_flat_id: flatsA[1].id,
      }).expect(201)
    ).body.data;
    await expect(
      ownerSql('UPDATE vehicles SET assigned_slot_id = $1 WHERE id = $2', [slot.id, car.id]),
    ).rejects.toThrow();
  });
});

// ───────────────────────── reports ─────────────────────────

describe('creating a parking report', () => {
  it('creates PRK numbers sequentially, in SUBMITTED, with history', async () => {
    const r1 = await newReport(asha).expect(201);
    const r2 = await newReport(ravi, { category: 'WRONG_PARKING' }).expect(201);
    expect(r1.body.data.report_number).toMatch(/^PRK-\d{6}$/);
    expect(Number(r2.body.data.report_number.slice(4))).toBe(
      Number(r1.body.data.report_number.slice(4)) + 1,
    );
    expect(r1.body.data.status).toBe('SUBMITTED');
    const detail = await get(`/parking-reports/${r1.body.data.id}`, asha.h).expect(200);
    expect(detail.body.data.history).toHaveLength(1);
    expect(detail.body.data.history[0]).toMatchObject({
      from_status: null,
      to_status: 'SUBMITTED',
    });
  });

  it('numbers stay unique under concurrent submissions', async () => {
    const rs = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        newReport(i % 2 ? asha : ravi, { location: `Spot ${i}${i}${i}` }),
      ),
    );
    expect(rs.map((r) => r.status)).toEqual([201, 201, 201, 201, 201, 201]);
    expect(new Set(rs.map((r) => r.body.data.report_number)).size).toBe(6);
  });

  it('validates input and rejects unknown fields', async () => {
    await newReport(asha, { category: 'LOUD_MUSIC' }).expect(400);
    await newReport(asha, { location: 'x' }).expect(400);
    await newReport(asha, { description: '' }).expect(400);
    await newReport(asha, { status: 'CLOSED' }).expect(400);
    await newReport(asha, { vehicle_registration: '!!!!!!!!' }).expect(400);
    await newReport(sec1).expect(403);
  });

  it('an unregistered plate is stored as typed; a registered one is matched, but only staff see the match', async () => {
    const p = plate();
    await post('/vehicles', ravi.h, { registration_number: p, vehicle_type: 'CAR' }).expect(201);
    const reg = await newReport(asha, {
      vehicle_registration: p.toLowerCase().replace(/(..)(..)(..)(....)/, '$1 $2 $3 $4'),
    }).expect(201);
    const unk = await newReport(asha, { vehicle_registration: plate() }).expect(201);

    const forAdmin = await get(`/parking-reports/${reg.body.data.id}`, adminH()).expect(200);
    expect(forAdmin.body.data.vehicle_registration).toBe(p);
    expect(forAdmin.body.data.vehicle_details).toMatchObject({
      registration_number: p,
      owner_name: 'Ravi Kumar',
    });
    expect(forAdmin.body.data.reporter).toMatchObject({ name: 'Asha Verma' });

    const forReporter = await get(`/parking-reports/${reg.body.data.id}`, asha.h).expect(200);
    expect(forReporter.body.data.vehicle_registration).toBe(p);
    expect(forReporter.body.data.vehicle_details).toBeNull();
    expect(JSON.stringify(forReporter.body)).not.toContain('Ravi');

    const unknown = await get(`/parking-reports/${unk.body.data.id}`, adminH()).expect(200);
    expect(unknown.body.data.vehicle_details).toBeNull();
  });

  it('is idempotent with an Idempotency-Key', async () => {
    const key = `park-${Math.random().toString(36).slice(2, 12)}`;
    const a = await newReport(asha, {}, { 'Idempotency-Key': key }).expect(201);
    const b = await newReport(asha, {}, { 'Idempotency-Key': key }).expect(201);
    expect(b.body.data.id).toBe(a.body.data.id);
    const c = await newReport(
      asha,
      { location: 'Another place' },
      { 'Idempotency-Key': key },
    ).expect(422);
    expect(c.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    await newReport(asha, {}, { 'Idempotency-Key': 'short' }).expect(400);
  });

  it('rate limits how many reports one person can file in an hour', async () => {
    const who = await join(A.id, adminA, 'RESIDENT', flatsA[3].id, 'Spammy Sam');
    for (let i = 0; i < 20; i++) await newReport(who).expect(201);
    await newReport(who).expect(429);
  });

  it('attaches photos at submission, and rejects someone else’s upload', async () => {
    const mine = await upload(asha, JPEG);
    const theirs = await upload(ravi, JPEG);
    await newReport(asha, { attachment_ids: [theirs] }).expect(400);
    const r = await newReport(asha, { attachment_ids: [mine] }).expect(201);
    const d = await get(`/parking-reports/${r.body.data.id}`, asha.h).expect(200);
    expect(d.body.data.attachments).toHaveLength(1);
    const url = await get(`/attachments/${mine}/url`, asha.h).expect(200);
    expect(url.body.data.url).toBeTruthy();
  });

  it('admin is notified of a new report', async () => {
    const r = await newReport(asha).expect(201);
    const inbox = await get('/notifications?limit=50', adminH()).expect(200);
    expect(
      inbox.body.data.some(
        (n: { type: string; reference_id: string }) =>
          n.type === 'PARKING_CREATED' && n.reference_id === r.body.data.id,
      ),
    ).toBe(true);
  });
});

describe('who can see a parking report', () => {
  let report: string;
  beforeAll(async () => {
    report = (await newReport(asha, { location: 'Visibility check' })).body.data.id;
  });

  it('the reporter and the admin can; another resident cannot; other society cannot', async () => {
    await get(`/parking-reports/${report}`, asha.h).expect(200);
    await get(`/parking-reports/${report}`, adminH()).expect(200);
    await get(`/parking-reports/${report}`, ravi.h).expect(404);
    await get(`/parking-reports/${report}`, bResident.h).expect(404);
    await get(`/parking-reports/${report}`, inSociety(adminB, B.id)).expect(404);
    await get(`/parking-reports/${report}/history`, ravi.h).expect(404);
    const l = await get('/parking-reports?limit=100', ravi.h).expect(200);
    expect(l.body.data.map((x: { id: string }) => x.id)).not.toContain(report);
  });

  it('a security guard sees only reports assigned to them', async () => {
    const before = await get('/parking-reports', sec1.h).expect(200);
    expect(before.body.data.map((x: { id: string }) => x.id)).not.toContain(report);
    await get(`/parking-reports/${report}`, sec1.h).expect(404);
    await toAssigned(report, sec1);
    const after = await get('/parking-reports', sec1.h).expect(200);
    expect(after.body.data.map((x: { id: string }) => x.id)).toContain(report);
    const d = await get(`/parking-reports/${report}`, sec1.h).expect(200);
    expect(d.body.data.reporter.name).toBeUndefined(); // flat only
    expect(d.body.data.reporter.mobile).toBeUndefined();
    expect(d.body.data.reporter.flat).toContain(flatsA[0].flat_number);
    await get(`/parking-reports/${report}`, sec2.h).expect(404);
    await get(`/parking-reports/${report}`, bSecurity.h).expect(404);
  });

  it('a resident’s list contains only their own reports', async () => {
    const l = await get('/parking-reports?limit=100', asha.h).expect(200);
    expect(l.body.data.length).toBeGreaterThan(0);
    const ravis = await get('/parking-reports?limit=100', ravi.h).expect(200);
    const mine = new Set(l.body.data.map((x: { id: string }) => x.id));
    for (const r of ravis.body.data) expect(mine.has(r.id)).toBe(false);
  });

  it('filters by tab, status, category and search; paginates', async () => {
    const r = await newReport(asha, {
      category: 'VISITOR_PARKING',
      location: 'Searchable-Zebra lane',
    }).expect(201);
    const byQ = await get('/parking-reports?q=searchable-zebra', adminH()).expect(200);
    expect(byQ.body.data.map((x: { id: string }) => x.id)).toEqual([r.body.data.id]);
    const byCat = await get('/parking-reports?category=VISITOR_PARKING&limit=100', adminH()).expect(
      200,
    );
    expect(
      byCat.body.data.every((x: { category: string }) => x.category === 'VISITOR_PARKING'),
    ).toBe(true);
    const open = await get('/parking-reports?tab=open&limit=100', asha.h).expect(200);
    expect(
      open.body.data.every((x: { status: string }) =>
        ['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'IN_PROGRESS'].includes(x.status),
      ),
    ).toBe(true);
    const page1 = await get('/parking-reports?limit=2', adminH()).expect(200);
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.meta.next_cursor).toBeTruthy();
    const page2 = await get(
      `/parking-reports?limit=2&cursor=${page1.body.meta.next_cursor}`,
      adminH(),
    ).expect(200);
    expect(page2.body.data.map((x: { id: string }) => x.id)).not.toEqual(
      expect.arrayContaining(page1.body.data.map((x: { id: string }) => x.id)),
    );
    await get('/parking-reports?tab=weird', adminH()).expect(400);
  });
});

describe('the investigation lifecycle (spec: security task completion)', () => {
  it('runs submit → review → assign → investigate → resolve → close, with every step recorded', async () => {
    const id = (await newReport(asha)).body.data.id;
    await patch(`/parking-reports/${id}/status`, adminH(), { status: 'UNDER_REVIEW' }).expect(200);
    await patch(`/parking-reports/${id}/assign`, adminH(), {
      assignee_membership_id: sec1.membershipId,
    }).expect(200);

    // the guard was told
    const inbox = await get('/notifications?limit=50', sec1.h).expect(200);
    expect(
      inbox.body.data.some(
        (n: { type: string; reference_id: string }) =>
          n.type === 'PARKING_ASSIGNED' && n.reference_id === id,
      ),
    ).toBe(true);

    const task = await get(`/parking-reports/${id}`, sec1.h).expect(200);
    expect(task.body.data.status).toBe('ASSIGNED');
    expect(task.body.data.allowed.transitions.map((x: { to: string }) => x.to)).toEqual([
      'IN_PROGRESS',
    ]);

    await patch(`/parking-reports/${id}/status`, sec1.h, { status: 'IN_PROGRESS' }).expect(200);
    await post(`/parking-reports/${id}/comments`, sec1.h, {
      body: 'Plate checked at gate register',
      visibility: 'ADMIN_INTERNAL',
    }).expect(201);
    const noFindings = await patch(`/parking-reports/${id}/status`, sec1.h, {
      status: 'RESOLVED',
    }).expect(400);
    expect(noFindings.body.error.code).toBe('REASON_REQUIRED');
    await patch(`/parking-reports/${id}/status`, sec1.h, {
      status: 'RESOLVED',
      reason: 'Owner found, vehicle moved to visitor bay',
    }).expect(200);

    const resolved = await get(`/parking-reports/${id}`, asha.h).expect(200);
    expect(resolved.body.data.status).toBe('RESOLVED');
    expect(resolved.body.data.findings).toBe('Owner found, vehicle moved to visitor bay');
    expect(resolved.body.data.allowed.transitions.map((x: { to: string }) => x.to).sort()).toEqual([
      'CLOSED',
      'IN_PROGRESS',
    ]);

    await patch(`/parking-reports/${id}/status`, asha.h, { status: 'CLOSED' }).expect(200);
    const final = await get(`/parking-reports/${id}`, adminH()).expect(200);
    expect(final.body.data.status).toBe('CLOSED');
    expect(final.body.data.closed_at).toBeTruthy();
    expect(final.body.data.history.map((h: { to_status: string }) => h.to_status)).toEqual([
      'SUBMITTED',
      'UNDER_REVIEW',
      'ASSIGNED',
      'IN_PROGRESS',
      'RESOLVED',
      'CLOSED',
    ]);
    const audit = await ownerSql<{ action: string }>(
      'SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY id',
      [id],
    );
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining([
        'PARKING_REPORT_CREATED',
        'PARKING_REPORT_ASSIGNED',
        'PARKING_REPORT_RESOLVED',
        'PARKING_REPORT_CLOSED',
      ]),
    );
  });

  it('enforces who may make each change', async () => {
    const id = (await newReport(asha)).body.data.id;
    // a resident cannot move their own report along, nor can the guard before it is assigned to them
    await patch(`/parking-reports/${id}/status`, asha.h, { status: 'UNDER_REVIEW' }).expect(403);
    await patch(`/parking-reports/${id}/status`, sec1.h, { status: 'UNDER_REVIEW' }).expect(404);
    await patch(`/parking-reports/${id}/assign`, asha.h, {
      assignee_membership_id: sec1.membershipId,
    }).expect(403);
    await patch(`/parking-reports/${id}/assign`, sec1.h, {
      assignee_membership_id: sec1.membershipId,
    }).expect(403);
    // cannot skip steps
    await patch(`/parking-reports/${id}/status`, adminH(), {
      status: 'RESOLVED',
      reason: 'x',
    }).expect(409);
    await patch(`/parking-reports/${id}/assign`, adminH(), {
      assignee_membership_id: sec1.membershipId,
    }).expect(409); // still SUBMITTED
    await patch(`/parking-reports/${id}/status`, adminH(), { status: 'ASSIGNED' }).expect(400); // dedicated endpoint
    await patch(`/parking-reports/${id}/status`, adminH(), { status: 'UNDER_REVIEW' }).expect(200);
    // assignee must be security or admin, in this society, active
    await patch(`/parking-reports/${id}/assign`, adminH(), {
      assignee_membership_id: ravi.membershipId,
    }).expect(400);
    await patch(`/parking-reports/${id}/assign`, adminH(), {
      assignee_membership_id: bSecurity.membershipId,
    }).expect(400);
    await patch(`/parking-reports/${id}/assign`, adminH(), {
      assignee_membership_id: sec1.membershipId,
    }).expect(200);
    // the admin cannot do the guard's job; another guard cannot see it
    await patch(`/parking-reports/${id}/status`, adminH(), { status: 'IN_PROGRESS' }).expect(403);
    await patch(`/parking-reports/${id}/status`, sec2.h, { status: 'IN_PROGRESS' }).expect(404);
    await patch(`/parking-reports/${id}/status`, sec1.h, { status: 'IN_PROGRESS' }).expect(200);
    // an unresolved report cannot be closed by anyone (no such step in the lifecycle)
    await patch(`/parking-reports/${id}/status`, asha.h, { status: 'CLOSED' }).expect(409);
    // a different resident cannot close it either
    await patch(`/parking-reports/${id}/status`, ravi.h, { status: 'CLOSED' }).expect(404);
  });

  it('admin can reject a new report with a reason, which ends it', async () => {
    const id = (await newReport(asha)).body.data.id;
    const noReason = await patch(`/parking-reports/${id}/status`, adminH(), {
      status: 'REJECTED',
    }).expect(400);
    expect(noReason.body.error.code).toBe('REASON_REQUIRED');
    await patch(`/parking-reports/${id}/status`, adminH(), {
      status: 'REJECTED',
      reason: 'Not a parking matter',
    }).expect(200);
    await patch(`/parking-reports/${id}/status`, adminH(), { status: 'UNDER_REVIEW' }).expect(409);
    await post(`/parking-reports/${id}/comments`, asha.h, { body: 'Please reconsider' }).expect(
      409,
    );
  });

  it('the reporter can send a resolved report back, which clears the findings', async () => {
    const id = (await newReport(asha)).body.data.id;
    await toResolved(id, sec1);
    await patch(`/parking-reports/${id}/status`, asha.h, { status: 'IN_PROGRESS' }).expect(400); // needs a reason
    await patch(`/parking-reports/${id}/status`, asha.h, {
      status: 'IN_PROGRESS',
      reason: 'Car is back again',
    }).expect(200);
    const d = await get(`/parking-reports/${id}`, asha.h).expect(200);
    expect(d.body.data.status).toBe('IN_PROGRESS');
    expect(d.body.data.findings).toBeNull();
    const guardInbox = await get('/notifications?limit=50', sec1.h).expect(200);
    expect(
      guardInbox.body.data.some(
        (n: { type: string; reference_id: string; message: string }) =>
          n.reference_id === id && /investigated/i.test(n.message),
      ),
    ).toBe(true);
  });

  it('reassigning moves the task to the other guard and tells both', async () => {
    const id = (await newReport(asha)).body.data.id;
    await toAssigned(id, sec1);
    await patch(`/parking-reports/${id}/assign`, adminH(), {
      assignee_membership_id: sec2.membershipId,
    }).expect(200);
    await get(`/parking-reports/${id}`, sec1.h).expect(404);
    await get(`/parking-reports/${id}`, sec2.h).expect(200);
    const old = await get('/notifications?limit=50', sec1.h).expect(200);
    expect(
      old.body.data.some(
        (n: { type: string; reference_id: string }) =>
          n.type === 'PARKING_UNASSIGNED' && n.reference_id === id,
      ),
    ).toBe(true);
  });

  it('two simultaneous assigns: one wins cleanly, nothing is corrupted', async () => {
    const id = (await newReport(asha)).body.data.id;
    await patch(`/parking-reports/${id}/status`, adminH(), { status: 'UNDER_REVIEW' }).expect(200);
    const rs = await Promise.all([
      patch(`/parking-reports/${id}/assign`, adminH(), {
        assignee_membership_id: sec1.membershipId,
      }),
      patch(`/parking-reports/${id}/assign`, adminH(), {
        assignee_membership_id: sec2.membershipId,
      }),
    ]);
    const codes = rs.map((r) => r.status);
    expect(codes.every((c) => c === 200 || c === 409)).toBe(true);
    expect(codes).toContain(200);
    const d = await get(`/parking-reports/${id}`, adminH()).expect(200);
    expect(d.body.data.status).toBe('ASSIGNED');
    // every successful call left exactly one history row
    expect(
      d.body.data.history.filter((h: { to_status: string }) => h.to_status === 'ASSIGNED'),
    ).toHaveLength(codes.filter((c) => c === 200).length);
  });
});

describe('comments and attachments on a report', () => {
  it('internal notes never reach the reporter, in the detail or the notifications', async () => {
    const id = (await newReport(asha)).body.data.id;
    await toAssigned(id, sec1);
    await post(`/parking-reports/${id}/comments`, sec1.h, {
      body: 'SECRET-OBSERVATION',
      visibility: 'ADMIN_INTERNAL',
    }).expect(201);
    await post(`/parking-reports/${id}/comments`, adminH(), { body: 'We are on it' }).expect(201);
    await post(`/parking-reports/${id}/comments`, asha.h, { body: 'Thank you' }).expect(201);
    await post(`/parking-reports/${id}/comments`, asha.h, {
      body: 'sneaky',
      visibility: 'ADMIN_INTERNAL',
    }).expect(403);

    const forAsha = await get(`/parking-reports/${id}`, asha.h).expect(200);
    expect(JSON.stringify(forAsha.body)).not.toContain('SECRET-OBSERVATION');
    expect(forAsha.body.data.comments.map((c: { body: string }) => c.body)).toEqual([
      'We are on it',
      'Thank you',
    ]);
    const forAdmin = await get(`/parking-reports/${id}`, adminH()).expect(200);
    expect(forAdmin.body.data.comments).toHaveLength(3);
    // the resident cannot tell staff apart by name
    expect(forAsha.body.data.comments[0].author).toBe('Society office');
    expect(forAsha.body.data.assignee).toEqual({ name: 'Security team' });

    const ashaInbox = await get('/notifications?limit=100', asha.h).expect(200);
    expect(JSON.stringify(ashaInbox.body)).not.toContain('SECRET');
    const comments = ashaInbox.body.data.filter(
      (n: { type: string; reference_id: string }) =>
        n.type === 'PARKING_COMMENT' && n.reference_id === id,
    );
    expect(comments).toHaveLength(1); // only the visible admin note
  });

  it('security can add evidence photos to their own task; attachments are private to people with access', async () => {
    const id = (await newReport(asha)).body.data.id;
    await toAssigned(id, sec1);
    const photo = await upload(sec1, JPEG);
    await post(`/parking-reports/${id}/attachments`, sec1.h, { attachment_ids: [photo] }).expect(
      200,
    );
    await get(`/attachments/${photo}/url`, sec1.h).expect(200);
    await get(`/attachments/${photo}/url`, asha.h).expect(200); // the reporter may view evidence on their own report
    await get(`/attachments/${photo}/url`, adminH()).expect(200);
    await get(`/attachments/${photo}/url`, ravi.h).expect(404);
    await get(`/attachments/${photo}/url`, sec2.h).expect(404);
    await get(`/attachments/${photo}/url`, bResident.h).expect(404);
    // the same upload cannot be claimed twice
    const other = (await newReport(ravi)).body.data.id;
    await post(`/parking-reports/${other}/attachments`, ravi.h, { attachment_ids: [photo] }).expect(
      400,
    );
    // a guard cannot attach to a report that is not theirs
    const mine = await upload(sec2, JPEG);
    await post(`/parking-reports/${id}/attachments`, sec2.h, { attachment_ids: [mine] }).expect(
      404,
    );
  });

  it('the attachment limit is shared across complaint-style rules (max 8 per report)', async () => {
    const id = (await newReport(asha)).body.data.id;
    const batch: string[] = [];
    for (let i = 0; i < 8; i++) batch.push(await upload(asha, JPEG));
    await post(`/parking-reports/${id}/attachments`, asha.h, { attachment_ids: batch }).expect(200);
    const extra = await upload(asha, JPEG);
    await post(`/parking-reports/${id}/attachments`, asha.h, { attachment_ids: [extra] }).expect(
      400,
    );
  });
});

describe('admin tools and isolation', () => {
  it('stats and assignee lists are for the admin only and cover only this society', async () => {
    await get('/admin/parking-stats', asha.h).expect(403);
    await get('/admin/parking-stats', sec1.h).expect(403);
    await get('/admin/parking-assignees', sec1.h).expect(403);
    const s = await get('/admin/parking-stats', adminH()).expect(200);
    expect(s.body.data.open).toBeGreaterThan(0);
    const bs = await get('/admin/parking-stats', inSociety(adminB, B.id)).expect(200);
    expect(bs.body.data.open).toBe(0);
    const as = await get('/admin/parking-assignees', adminH()).expect(200);
    const names = as.body.data.map((x: { name: string }) => x.name);
    expect(names).toEqual(expect.arrayContaining(['Gopal Guard', 'Hari Guard']));
    expect(names).not.toContain('Bhim Guard');
  });

  it('a user from society B cannot reach society A’s parking data with A’s id', async () => {
    await get('/parking-reports', { ...bearer(bResident.s), 'X-Society-Id': A.id }).expect(404);
    await get('/vehicles', { ...bearer(bResident.s), 'X-Society-Id': A.id }).expect(404);
    await get('/parking-slots', { ...bearer(bSecurity.s), 'X-Society-Id': A.id }).expect(404);
  });

  it('push categories now include parking updates', async () => {
    const prefs = await get('/notification-preferences', asha.h).expect(200);
    expect(prefs.body.data.map((p: { category: string }) => p.category)).toContain(
      'PARKING_UPDATES',
    );
  });
});
