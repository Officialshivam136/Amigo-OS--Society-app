import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { createPrismaClient, withContext, type PrismaClient } from '../src';
import { seedTwoSocieties, type SeededData } from '../src/seed-data';
import { appUrl, ownerUrl } from './urls';

let prisma: PrismaClient;
let d: SeededData;

beforeAll(async () => {
  prisma = createPrismaClient(appUrl()); // the restricted runtime role, exactly as the API connects
  d = await seedTwoSocieties(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

const asResidentA = () => ({ societyId: d.A.societyId, userId: d.A.resident1UserId });
const asAdminA = () => ({ societyId: d.A.societyId, userId: d.A.adminUserId });

describe('database guard rails', () => {
  it('has row-level security enabled on EVERY table that carries society_id', async () => {
    const owner = new Client({ connectionString: ownerUrl() });
    await owner.connect();
    const { rows } = await owner.query<{ table_name: string }>(`
      SELECT c.table_name
      FROM information_schema.columns c
      JOIN pg_class k ON k.relname = c.table_name AND k.relkind = 'r'
      JOIN pg_namespace n ON n.oid = k.relnamespace AND n.nspname = 'public'
      WHERE c.table_schema = 'public' AND c.column_name = 'society_id' AND NOT k.relrowsecurity`);
    await owner.end();
    expect(rows.map((r) => r.table_name)).toEqual([]);
  });

  it('connects as a role that cannot bypass row-level security', async () => {
    const [row] = await prisma.$queryRaw<{ rolsuper: boolean; rolbypassrls: boolean }[]>`
      SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;
    expect(row).toEqual({ rolsuper: false, rolbypassrls: false });
  });
});

describe('no context means no data', () => {
  it('returns nothing from tenant tables when no society context is set', async () => {
    expect(await prisma.complaint.count()).toBe(0);
    expect(await prisma.flat.count()).toBe(0);
    expect(await prisma.membership.count()).toBe(0);
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.society.count()).toBe(0);
  });

  it('hides auth tables from everything except trusted system code', async () => {
    await withContext(prisma, { system: true }, (tx) =>
      tx.otpChallenge.create({
        data: {
          mobile: '+919900000001',
          codeHash: 'x',
          expiresAt: new Date(Date.now() + 1000),
          resendAvailableAt: new Date(),
        },
      }),
    );
    expect(await withContext(prisma, asResidentA(), (tx) => tx.otpChallenge.count())).toBe(0);
    expect(await withContext(prisma, asResidentA(), (tx) => tx.refreshToken.count())).toBe(0);
    expect(
      await withContext(prisma, { system: true }, (tx) => tx.otpChallenge.count()),
    ).toBeGreaterThan(0);
  });
});

describe('cross-society reads (society A acting)', () => {
  it("lists only society A's complaints", async () => {
    const rows = await withContext(prisma, asResidentA(), (tx) => tx.complaint.findMany());
    expect(rows.map((r) => r.societyId)).toEqual([d.A.societyId]);
  });

  it("cannot fetch society B's complaint even by its exact id", async () => {
    const row = await withContext(prisma, asAdminA(), (tx) =>
      tx.complaint.findUnique({ where: { id: d.B.complaintId } }),
    );
    expect(row).toBeNull(); // not found, not forbidden: B's ids are not revealed
  });

  it("cannot read society B's flats, buildings, categories or memberships", async () => {
    const [flats, buildings, cats, members] = await withContext(prisma, asAdminA(), (tx) =>
      Promise.all([
        tx.flat.findMany(),
        tx.building.findMany(),
        tx.complaintCategory.findMany(),
        tx.membership.findMany(),
      ]),
    );
    for (const rows of [flats, buildings, cats, members]) {
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.societyId === d.A.societyId)).toBe(true);
    }
  });

  it("cannot see society B's people", async () => {
    const users = await withContext(prisma, asAdminA(), (tx) => tx.user.findMany());
    const ids = users.map((u) => u.id);
    expect(ids).toContain(d.A.resident1UserId);
    expect(ids).not.toContain(d.B.resident1UserId);
    expect(ids).not.toContain(d.B.adminUserId);
  });

  it("cannot read society B's status history or audit entries", async () => {
    await withContext(prisma, { system: true }, (tx) =>
      tx.auditLog.create({
        data: { societyId: d.B.societyId, action: 'TEST', entityType: 'Complaint' },
      }),
    );
    const [hist, audit] = await withContext(prisma, asAdminA(), (tx) =>
      Promise.all([tx.complaintStatusHistory.findMany(), tx.auditLog.findMany()]),
    );
    expect(hist.every((h) => h.societyId === d.A.societyId)).toBe(true);
    expect(audit.every((a) => a.societyId === d.A.societyId)).toBe(true);
  });
});

describe('cross-society writes (society A acting)', () => {
  it("cannot update society B's complaint", async () => {
    const res = await withContext(prisma, asAdminA(), (tx) =>
      tx.complaint.updateMany({ where: { id: d.B.complaintId }, data: { title: 'hijacked' } }),
    );
    expect(res.count).toBe(0);
    const still = await withContext(prisma, { system: true }, (tx) =>
      tx.complaint.findUniqueOrThrow({ where: { id: d.B.complaintId } }),
    );
    expect(still.title).toBe('B: leaking tap');
  });

  it("cannot delete society B's complaint", async () => {
    const res = await withContext(prisma, asAdminA(), (tx) =>
      tx.complaint.deleteMany({ where: { id: d.B.complaintId } }),
    );
    expect(res.count).toBe(0);
  });

  it('cannot insert a row stamped with society B while acting in society A', async () => {
    await expect(
      withContext(prisma, asAdminA(), (tx) =>
        tx.complaintCategory.create({ data: { societyId: d.B.societyId, name: 'Injected' } }),
      ),
    ).rejects.toThrow();
  });

  it('cannot move a row into another society by changing society_id', async () => {
    await expect(
      withContext(prisma, asAdminA(), (tx) =>
        tx.complaint.update({ where: { id: d.A.complaintId }, data: { societyId: d.B.societyId } }),
      ),
    ).rejects.toThrow();
  });

  it('cannot create anything with no context at all', async () => {
    await expect(
      prisma.complaintCategory.create({ data: { societyId: d.A.societyId, name: 'x' } }),
    ).rejects.toThrow();
  });
});

describe('composite foreign keys reject cross-society references', () => {
  const create = (data: Record<string, unknown>) =>
    withContext(prisma, { system: true }, (tx) =>
      tx.complaint.create({
        data: {
          societyId: d.A.societyId,
          complaintNumber: `CMP-${Math.random().toString(36).slice(2, 8)}`,
          residentMembershipId: d.A.resident1MembershipId,
          categoryId: d.A.categoryPlumbingId,
          title: 't',
          description: 'd',
          locationType: 'INSIDE_FLAT',
          ...data,
        } as never,
      }),
    );

  it('control: a same-society complaint is accepted', async () => {
    await expect(create({})).resolves.toBeTruthy();
  });

  it("rejects a complaint in A that uses B's category (even for trusted system code)", async () => {
    await expect(create({ categoryId: d.B.categoryPlumbingId })).rejects.toThrow();
  });

  it("rejects a complaint in A raised by B's resident membership", async () => {
    await expect(create({ residentMembershipId: d.B.resident1MembershipId })).rejects.toThrow();
  });

  it("rejects assigning a complaint in A to B's staff", async () => {
    await expect(create({ assigneeMembershipId: d.B.staffMembershipId })).rejects.toThrow();
  });

  it("rejects a complaint in A that points at B's flat", async () => {
    await expect(create({ flatId: d.B.flat101Id })).rejects.toThrow();
  });

  it('enforces unique complaint numbers within a society, but not across societies', async () => {
    await expect(create({ complaintNumber: 'CMP-000001' })).rejects.toThrow(); // A already has CMP-000001
    await expect(
      withContext(prisma, { system: true }, (tx) =>
        tx.complaint.count({ where: { complaintNumber: 'CMP-000001' } }),
      ),
    ).resolves.toBe(2); // one per society
  });
});

describe('users who belong to several societies', () => {
  it('sees their own memberships in both societies without acting in either', async () => {
    const rows = await withContext(prisma, { userId: d.dualUserId }, (tx) =>
      tx.membership.findMany(),
    );
    expect(rows.map((r) => r.societyId).sort()).toEqual([d.A.societyId, d.B.societyId].sort());
    const societies = await withContext(prisma, { userId: d.dualUserId }, (tx) =>
      tx.society.findMany(),
    );
    expect(societies).toHaveLength(2);
  });

  it('sees only the acting society once a society is chosen, and none of its complaints leak', async () => {
    const ctx = { userId: d.dualUserId, societyId: d.A.societyId };
    expect(
      await withContext(prisma, ctx, (tx) =>
        tx.complaint.count({ where: { societyId: d.B.societyId } }),
      ),
    ).toBe(0);
  });

  it('a stranger with a society id but no membership still gets context only from the server', async () => {
    // The DB trusts the context it is given; the API must derive societyId from a verified ACTIVE membership.
    // This test documents that boundary: the user sees nothing in a society they are not a member of
    // ONLY because the API never sets that context for them. See api tenant-context guard tests.
    const rows = await withContext(prisma, { userId: d.B.resident1UserId }, (tx) =>
      tx.membership.findMany(),
    );
    expect(rows.every((r) => r.societyId === d.B.societyId)).toBe(true);
  });
});

describe('append-only evidence', () => {
  it('lets the app add audit and status history rows', async () => {
    await expect(
      withContext(prisma, asAdminA(), (tx) =>
        tx.auditLog.create({
          data: {
            societyId: d.A.societyId,
            action: 'COMPLAINT_ASSIGNED',
            entityType: 'Complaint',
            entityId: d.A.complaintId,
          },
        }),
      ),
    ).resolves.toBeTruthy();
  });

  it('forbids updating or deleting audit log rows', async () => {
    await expect(
      withContext(prisma, asAdminA(), (tx) =>
        tx.auditLog.updateMany({ data: { action: 'tampered' } }),
      ),
    ).rejects.toThrow();
    await expect(
      withContext(prisma, asAdminA(), (tx) => tx.auditLog.deleteMany()),
    ).rejects.toThrow();
  });

  it('forbids rewriting or deleting complaint status history', async () => {
    await expect(
      withContext(prisma, asAdminA(), (tx) =>
        tx.complaintStatusHistory.updateMany({ data: { reason: 'edited' } }),
      ),
    ).rejects.toThrow();
    await expect(
      withContext(prisma, asAdminA(), (tx) => tx.complaintStatusHistory.deleteMany()),
    ).rejects.toThrow();
  });
});

describe('reading your own membership details without acting in a society', () => {
  it("exposes only the flat and building attached to the user's own memberships", async () => {
    const flats = await withContext(prisma, { userId: d.dualUserId }, (tx) => tx.flat.findMany());
    expect(flats.map((f) => f.id).sort()).toEqual([d.A.flat102Id, d.B.flat102Id].sort());
    const buildings = await withContext(prisma, { userId: d.dualUserId }, (tx) =>
      tx.building.findMany(),
    );
    expect(buildings.map((b) => b.id).sort()).toEqual([d.A.buildingId, d.B.buildingId].sort());
  });

  it('does not let that read path be used to write', async () => {
    const res = await withContext(prisma, { userId: d.dualUserId }, (tx) =>
      tx.flat.updateMany({ data: { floorNumber: 99 } }),
    );
    expect(res.count).toBe(0);
  });

  it('shows nothing about flats to a user with no membership attached to them', async () => {
    const stranger = await withContext(prisma, { system: true }, (tx) =>
      tx.user.create({ data: { mobile: '+919900088888' } }),
    );
    expect(await withContext(prisma, { userId: stranger.id }, (tx) => tx.flat.count())).toBe(0);
  });

  it('keeps rate-limit events invisible to application contexts', async () => {
    await withContext(prisma, { system: true }, (tx) =>
      tx.rateLimitEvent.create({ data: { bucket: 'test', key: 'k' } }),
    );
    expect(await withContext(prisma, asAdminA(), (tx) => tx.rateLimitEvent.count())).toBe(0);
  });
});

describe('timestamps', () => {
  it('stores application-written timestamps as true UTC regardless of server timezone', async () => {
    const owner = new Client({ connectionString: ownerUrl() });
    await owner.connect();
    await owner.query("SET timezone TO 'Asia/Kolkata'"); // hostile server timezone
    const { rows } = await owner.query<{ skew: number }>(
      `SELECT abs(extract(epoch FROM (now() - created_at)))::float AS skew
       FROM complaints WHERE id = $1`,
      [d.A.complaintId],
    );
    await owner.end();
    // The complaint was created seconds ago by this very test run.
    expect(rows[0].skew).toBeLessThan(120);
  });
});
