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
let admin: Session;
let societyId: string;
let resident: Record<string, string>;
let complaintNumber: string;

const api = (p: string) => `/api/v1${p}`;
const get = (p: string, h: Record<string, string>) => ctx.http().get(api(p)).set(h);
const post = (p: string, h: Record<string, string>, body: object = {}) =>
  ctx.http().post(api(p)).set(h).send(body);
const patch = (p: string, h: Record<string, string>, body: object) =>
  ctx.http().patch(api(p)).set(h).send(body);

interface Item {
  action: string;
  area: string;
  entity_type: string;
  ref: string | null;
  detail: string | null;
  link: string | null;
  actor: string;
}

beforeAll(async () => {
  ctx = await createTestApp();
  const soc = await createSociety(
    ctx,
    `ACT${Math.floor(Math.random() * 1e6)}`,
    nextMobile(),
    'Office Admin',
  );
  societyId = soc.id;
  const mobile = (
    await ownerSql<{ mobile: string }>('SELECT mobile FROM users WHERE id = $1', [
      soc.admin_user_id,
    ])
  )[0].mobile;
  admin = await login(ctx, mobile);
  const h = inSociety(admin, societyId);

  const bld = await post('/admin/buildings', h, { name: 'Tower A', code: 'A' }).expect(201);
  await post(`/admin/buildings/${bld.body.data.id}/flats/generate`, h, {
    from_floor: 1,
    to_floor: 1,
    flats_per_floor: 2,
  }).expect(200);
  const flats = (await get('/admin/flats?limit=10', h).expect(200)).body.data;

  const inv = await post('/admin/invitations', h, {
    role: 'RESIDENT',
    max_uses: 2,
    expires_in_days: 7,
  }).expect(201);
  const r = await login(ctx, nextMobile());
  const joined = await post(`/societies/${societyId}/memberships`, bearer(r), {
    code: inv.body.data.code,
    flat_id: flats[0].id,
    relationship: 'OWNER',
    name: 'Meera Joshi',
  }).expect(201);
  if (joined.body.data.status !== 'ACTIVE') {
    await patch(`/memberships/${joined.body.data.id}`, h, { status: 'ACTIVE' }).expect(200);
  }
  resident = inSociety(r, societyId);

  const cats = (await get('/complaint-categories', resident).expect(200)).body.data;
  const c = await post('/complaints', resident, {
    category_id: cats[0].id,
    title: 'Lobby light flickering',
    description: 'The light in the Tower A lobby flickers all evening',
    location_type: 'COMMON_AREA',
    priority: 'NORMAL',
  }).expect(201);
  complaintNumber = c.body.data.complaint_number;

  // A private complaint, raised anonymously: none of it may reach the society feed.
  await post('/neighbour-complaints', resident, {
    category: 'NOISE',
    description: 'Drilling every night after eleven from the flat next door',
    confidentiality: 'ANONYMOUS',
  }).expect(201);
});
afterAll(() => ctx.app.close());

describe('parking disputes and no-parking reports', () => {
  it('accepts the new kinds of parking report and counts them for the office', async () => {
    for (const category of ['NO_PARKING_ZONE', 'SLOT_DISPUTE', 'VEHICLE_DAMAGE']) {
      const res = await post('/parking-reports', resident, {
        category,
        location: 'Basement B1, near the ramp',
        description: 'Reported for the society office to look into, please',
      }).expect(201);
      expect(res.body.data.report_number).toMatch(/^PRK-/);
    }
    await post('/parking-reports', resident, {
      category: 'ROAD_RAGE',
      location: 'Gate',
      description: 'Not a kind the society uses',
    }).expect(400);

    const stats = (await get('/admin/parking-stats', inSociety(admin, societyId)).expect(200)).body
      .data;
    expect(stats.open_by_category).toMatchObject({
      NO_PARKING_ZONE: 1,
      SLOT_DISPUTE: 1,
      VEHICLE_DAMAGE: 1,
    });
    const disputes = await get(
      '/parking-reports?category=SLOT_DISPUTE',
      inSociety(admin, societyId),
    ).expect(200);
    expect(disputes.body.data).toHaveLength(1);
    expect(disputes.body.data[0].category_label).toBe('Dispute over a parking slot');
  });
});

describe('society activity', () => {
  it('shows the office everything that happened, with names and numbers people recognise', async () => {
    const items = (await get('/admin/activity?limit=100', inSociety(admin, societyId)).expect(200))
      .body.data as Item[];
    const actions = items.map((i) => i.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'COMPLAINT_CREATED',
        'PARKING_REPORT_CREATED',
        'MEMBERSHIP_REQUESTED',
        'INVITATION_CREATED',
        'BUILDING_CREATED',
      ]),
    );
    const complaint = items.find((i) => i.action === 'COMPLAINT_CREATED')!;
    expect(complaint).toMatchObject({
      area: 'complaints',
      ref: complaintNumber,
      detail: 'Lobby light flickering',
      actor: 'Meera Joshi',
    });
    expect(complaint.link).toMatch(/^\/complaints\/[0-9a-f-]{36}$/);
    const dispute = items.find((i) => i.detail === 'Dispute over a parking slot')!;
    expect(dispute).toMatchObject({ area: 'parking', action: 'PARKING_REPORT_CREATED' });
    expect(items.find((i) => i.entity_type === 'Building')).toMatchObject({ ref: 'Tower A' });
  });

  it('never shows private neighbour cases or sign-ins, in the feed or in the audit list', async () => {
    const h = inSociety(admin, societyId);
    const feed = (await get('/admin/activity?limit=100', h).expect(200)).body.data as Item[];
    const audit = (await get('/admin/audit-logs?limit=100', h).expect(200)).body.data as Item[];
    for (const list of [feed, audit]) {
      expect(list.length).toBeGreaterThan(0);
      expect(list.some((i) => i.entity_type === 'NeighbourCase')).toBe(false);
      expect(list.some((i) => i.action.startsWith('NEIGHBOUR_CASE'))).toBe(false);
      expect(list.some((i) => i.action.startsWith('AUTH_'))).toBe(false);
    }
    // The case does exist in the log: the filter is doing the work.
    const raw = await ownerSql<{ n: number }>(
      "SELECT count(*)::int AS n FROM audit_logs WHERE society_id = $1 AND entity_type = 'NeighbourCase'",
      [societyId],
    );
    expect(raw[0].n).toBeGreaterThan(0);
  });

  it('filters by area and pages through the feed', async () => {
    const h = inSociety(admin, societyId);
    const parking = (await get('/admin/activity?area=parking', h).expect(200)).body.data as Item[];
    expect(parking.length).toBeGreaterThanOrEqual(3);
    expect(parking.every((i) => i.area === 'parking')).toBe(true);
    const members = (await get('/admin/activity?area=members', h).expect(200)).body.data as Item[];
    expect(members.every((i) => i.area === 'members')).toBe(true);
    await get('/admin/activity?area=private', h).expect(400);

    const first = await get('/admin/activity?limit=2', h).expect(200);
    expect(first.body.data).toHaveLength(2);
    const cursor = first.body.meta.next_cursor as string;
    expect(cursor).toBeTruthy();
    const second = await get(`/admin/activity?limit=2&cursor=${cursor}`, h).expect(200);
    const ids = (x: { body: { data: { id: string }[] } }) => x.body.data.map((i) => i.id);
    expect(ids(second).some((id) => ids(first).includes(id))).toBe(false);
  });

  it('is for society admins only', async () => {
    await get('/admin/activity', resident).expect(403);
    await get('/admin/activity', bearer(admin)).expect(404); // no society chosen: nothing to show
  });
});
