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
let admin: Record<string, string>;
let resident: Record<string, string>;
let residentUserId: string;
let otherAdmin: Record<string, string>;
let societyId: string;
let overdueNumber: string;

const api = (p: string) => `/api/v1${p}`;
const get = (p: string, h: Record<string, string>) => ctx.http().get(api(p)).set(h);
const post = (p: string, h: Record<string, string>, body: object = {}) =>
  ctx.http().post(api(p)).set(h).send(body);
const patch = (p: string, h: Record<string, string>, body: object) =>
  ctx.http().patch(api(p)).set(h).send(body);

async function adminOf(code: string): Promise<{ id: string; s: Session }> {
  const soc = await createSociety(ctx, code, nextMobile(), 'Office Admin');
  const mobile = (
    await ownerSql<{ mobile: string }>('SELECT mobile FROM users WHERE id = $1', [
      soc.admin_user_id,
    ])
  )[0].mobile;
  return { id: soc.id, s: await login(ctx, mobile) };
}

beforeAll(async () => {
  ctx = await createTestApp();
  const tag = Math.floor(Math.random() * 1e6);
  const main = await adminOf(`REP${tag}`);
  societyId = main.id;
  admin = inSociety(main.s, societyId);
  const other = await adminOf(`REX${tag}`);
  otherAdmin = inSociety(other.s, other.id);

  const bld = await post('/admin/buildings', admin, { name: 'Tower A', code: 'A' }).expect(201);
  await post(`/admin/buildings/${bld.body.data.id}/flats/generate`, admin, {
    from_floor: 1,
    to_floor: 1,
    flats_per_floor: 4,
  }).expect(200);
  const flats = (await get('/admin/flats?limit=10', admin).expect(200)).body.data;
  const inv = await post('/admin/invitations', admin, {
    role: 'RESIDENT',
    max_uses: 2,
    expires_in_days: 7,
  }).expect(201);
  const r = await login(ctx, nextMobile());
  const joined = await post(`/societies/${societyId}/memberships`, bearer(r), {
    code: inv.body.data.code,
    flat_id: flats[0].id,
    relationship: 'OWNER',
    name: 'Kiran Rao',
  }).expect(201);
  if (joined.body.data.status !== 'ACTIVE')
    await patch(`/memberships/${joined.body.data.id}`, admin, { status: 'ACTIVE' }).expect(200);
  resident = inSociety(r, societyId);
  residentUserId = (
    await ownerSql<{ user_id: string }>('SELECT user_id FROM memberships WHERE id = $1', [
      joined.body.data.id,
    ])
  )[0].user_id;

  const cats = (await get('/complaint-categories', resident).expect(200)).body.data;
  const mk = async (title: string, location_type: string) =>
    (
      await post('/complaints', resident, {
        category_id: cats[0].id,
        title,
        description: `${title}, please send someone to look at it`,
        location_type,
        priority: 'NORMAL',
      }).expect(201)
    ).body.data;
  const fixed = await mk('Kitchen tap leaking', 'INSIDE_FLAT');
  const late = await mk('Corridor light broken', 'COMMON_AREA');
  overdueNumber = late.complaint_number;
  // One fixed five hours after it was raised, inside its target; one already past its target.
  await ownerSql(
    `UPDATE complaints SET status = 'RESOLVED', created_at = now() - interval '6 hours',
       resolved_at = now() - interval '1 hour', due_at = now() + interval '2 days' WHERE id = $1`,
    [fixed.id],
  );
  await ownerSql(`UPDATE complaints SET due_at = now() - interval '3 hours' WHERE id = $1`, [
    late.id,
  ]);

  await post('/parking-reports', resident, {
    category: 'SLOT_DISPUTE',
    location: 'Basement slot A-12',
    description: 'Someone keeps parking in my allotted slot',
  }).expect(201);
  // A private case: it must not show up in any report.
  await post('/neighbour-complaints', resident, {
    category: 'NOISE',
    description: 'Loud music after midnight from the flat above',
    confidentiality: 'ANONYMOUS',
  }).expect(201);
});
afterAll(() => ctx.app.close());

describe('announcements', () => {
  let first: string;

  it('lets the office post a notice that every resident sees and is alerted about', async () => {
    const res = await post('/admin/announcements', admin, {
      title: 'Water supply off on Sunday',
      body: 'The overhead tanks are being cleaned on Sunday from 10 am to 2 pm.',
    }).expect(201);
    first = res.body.data.id;
    expect(res.body.data).toMatchObject({ is_live: true, important: false, notified: 1 });

    const board = (await get('/announcements', resident).expect(200)).body.data;
    expect(board.map((a: { id: string }) => a.id)).toContain(first);

    const alerts = await ownerSql<{ type: string; reference_type: string; message: string }>(
      `SELECT type, reference_type, message FROM notifications WHERE user_id = $1 AND reference_id = $2`,
      [residentUserId, first],
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ type: 'ANNOUNCEMENT', reference_type: 'Announcement' });
  });

  it('keeps important notices at the top and does not alert twice on an edit', async () => {
    const imp = await post('/admin/announcements', admin, {
      title: 'Lift maintenance',
      body: 'Lift 2 in Tower A is closed on Monday.',
      important: true,
    }).expect(201);
    await post('/admin/announcements', admin, {
      title: 'Diwali get-together',
      body: 'Join us in the clubhouse on Saturday evening.',
    }).expect(201);
    const board = (await get('/announcements', resident).expect(200)).body.data;
    expect(board[0].id).toBe(imp.body.data.id);

    await patch(`/admin/announcements/${first}`, admin, {
      body: 'Tank cleaning moved: Sunday from 11 am to 3 pm.',
    }).expect(200);
    const alerts = await ownerSql(
      'SELECT 1 FROM notifications WHERE user_id = $1 AND reference_id = $2',
      [residentUserId, first],
    );
    expect(alerts).toHaveLength(1);
  });

  it('checks the input', async () => {
    await post('/admin/announcements', admin, { title: 'Hi', body: 'x' }).expect(400);
    await post('/admin/announcements', admin, {
      title: 'Already over',
      body: 'This should not be accepted',
      expires_at: '2020-01-01T00:00:00Z',
    }).expect(400);
  });

  it('only lets the office post, and keeps notices inside their society', async () => {
    await post('/admin/announcements', resident, { title: 'Hello all', body: 'Hi' }).expect(403);
    await get('/admin/announcements', resident).expect(403);
    await get(`/announcements/${first}`, otherAdmin).expect(404);
    const theirs = (await get('/announcements', otherAdmin).expect(200)).body.data;
    expect(theirs.find((a: { id: string }) => a.id === first)).toBeUndefined();
  });

  it('withdraws a notice: gone for residents, kept on the office list', async () => {
    await post(`/admin/announcements/${first}/withdraw`, admin).expect(200);
    const board = (await get('/announcements', resident).expect(200)).body.data;
    expect(board.find((a: { id: string }) => a.id === first)).toBeUndefined();
    await get(`/announcements/${first}`, resident).expect(404);
    const all = (await get('/admin/announcements', admin).expect(200)).body.data;
    expect(all.find((a: { id: string }) => a.id === first)).toMatchObject({ is_live: false });
    await patch(`/admin/announcements/${first}`, admin, { title: 'Changed again' }).expect(409);

    const audit = await ownerSql<{ action: string }>(
      `SELECT action FROM audit_logs WHERE entity_id = $1 ORDER BY id`,
      [first],
    );
    expect(audit.map((a) => a.action)).toEqual([
      'ANNOUNCEMENT_PUBLISHED',
      'ANNOUNCEMENT_UPDATED',
      'ANNOUNCEMENT_WITHDRAWN',
    ]);
  });

  it('caps notices at 20 a day per person, so a shared demo account cannot flood a society', async () => {
    const third = await adminOf(`RLM${Math.floor(Math.random() * 1e6)}`);
    const h = inSociety(third.s, third.id);
    for (let n = 1; n <= 20; n++)
      await post('/admin/announcements', h, {
        title: `Notice ${n}`,
        body: 'Water supply update',
      }).expect(201);
    const over = await post('/admin/announcements', h, {
      title: 'One more',
      body: 'Water supply update',
    });
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('reports', () => {
  it('reports complaint volume, resolution time, targets and overdue work', async () => {
    const rep = (await get('/admin/reports/complaints', admin).expect(200)).body.data;
    expect(rep.days).toBe(30);
    expect(rep.totals).toMatchObject({ raised: 2, resolved: 1, open_now: 1, overdue_now: 1 });
    expect(rep.resolution).toMatchObject({
      average_hours: 5,
      median_hours: 5,
      within_target_percent: 100,
    });
    expect(rep.by_category[0]).toMatchObject({ raised: 2, resolved: 1, open_now: 1 });
    // Counted by the building the resident lives in, wherever the problem is.
    expect(rep.by_building).toEqual([{ id: expect.any(String), name: 'Tower A', raised: 2 }]);
    expect(rep.overdue[0]).toMatchObject({
      flat: expect.stringMatching(/^Tower A /),
      location_type: 'COMMON_AREA',
    });
    expect(rep.overdue.map((o: { number: string }) => o.number)).toEqual([overdueNumber]);
    expect(rep.trend.bucket).toBe('day');
    expect(rep.trend.points).toHaveLength(30);
    const sum = (k: 'raised' | 'resolved') =>
      rep.trend.points.reduce((n: number, p: Record<string, number>) => n + p[k], 0);
    expect(sum('raised')).toBe(2);
    expect(sum('resolved')).toBe(1);
  });

  it('groups longer ranges by week or month and rejects bad ranges', async () => {
    const wk = (
      await get('/admin/reports/complaints?from=2026-09-10&to=2026-12-08', admin).expect(200)
    ).body.data;
    expect(wk.trend.bucket).toBe('week');
    expect(wk.trend.points[0].start).toBe('2026-09-10');
    expect(wk.trend.points.at(-1).end).toBe('2026-12-08');
    const mo = (
      await get('/admin/reports/parking?from=2026-01-15&to=2026-12-08', admin).expect(200)
    ).body.data;
    expect(mo.trend.bucket).toBe('month');
    expect(mo.trend.points[0]).toMatchObject({ start: '2026-01-15', end: '2026-01-31' });
    expect(mo.trend.points).toHaveLength(12);

    await get('/admin/reports/complaints?from=2026-12-08&to=2026-12-01', admin).expect(400);
    await get('/admin/reports/complaints?from=2024-01-01&to=2026-12-01', admin).expect(400);
    await get('/admin/reports/complaints?from=08-12-2026', admin).expect(400);
  });

  it('reports parking problems, providers and resident participation', async () => {
    const parking = (await get('/admin/reports/parking', admin).expect(200)).body.data;
    expect(parking.totals).toMatchObject({ raised: 1, open_now: 1, disputes: 1 });
    expect(parking.by_category[0]).toMatchObject({ category: 'SLOT_DISPUTE', raised: 1 });

    const providers = (await get('/admin/reports/providers', admin).expect(200)).body.data;
    expect(providers.totals).toMatchObject({ requested: 0, pending_approvals: 0 });
    expect(providers.providers).toEqual([]);

    const people = (await get('/admin/reports/participation', admin).expect(200)).body.data;
    expect(people.totals).toMatchObject({
      residents: 1,
      flats: 4,
      flats_registered: 1,
      flats_registered_percent: 25,
      residents_active: 1,
      residents_active_percent: 100,
    });
    expect(people.used).toEqual({ complaints: 1, parking: 1, services: 0 });
  });

  it('never counts private cases, is office-only, and stays inside the society', async () => {
    const body = JSON.stringify(
      (await get('/admin/reports/complaints', admin).expect(200)).body.data,
    );
    expect(body).not.toMatch(/Loud music|NOISE|NeighbourCase/);

    await get('/admin/reports/complaints', resident).expect(403);
    await get('/admin/reports/providers', resident).expect(403);
    const theirs = (await get('/admin/reports/complaints', otherAdmin).expect(200)).body.data;
    expect(theirs.totals.raised).toBe(0);
    expect(theirs.overdue).toEqual([]);
  });
});
