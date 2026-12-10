import { withContext, type PrismaClient } from './index';

export interface SeededSociety {
  societyId: string;
  buildingId: string;
  flat101Id: string;
  flat102Id: string;
  categoryPlumbingId: string;
  adminUserId: string;
  adminMembershipId: string;
  staffUserId: string;
  staffMembershipId: string;
  resident1UserId: string;
  resident1MembershipId: string;
  resident2UserId: string;
  resident2MembershipId: string;
  complaintId: string;
}

export interface SeededData {
  A: SeededSociety;
  B: SeededSociety;
  /** One person who belongs to both societies (separate memberships). */
  dualUserId: string;
}

async function seedSociety(
  prisma: PrismaClient,
  key: 'A' | 'B',
  name: string,
  mobileBase: number,
): Promise<SeededSociety> {
  return withContext(prisma, { system: true }, async (tx) => {
    const mobile = (n: number) => `+9199000${String(mobileBase + n).padStart(5, '0')}`;
    const society = await tx.society.create({
      data: { name, code: `SOC-${key}`, city: 'Bengaluru', state: 'Karnataka', complaintSeq: 1 },
    });
    const sid = society.id;
    const building = await tx.building.create({
      data: { societyId: sid, name: 'Tower 1', code: 'T1' },
    });
    const flat101 = await tx.flat.create({
      data: { societyId: sid, buildingId: building.id, floorNumber: 1, flatNumber: '101' },
    });
    const flat102 = await tx.flat.create({
      data: { societyId: sid, buildingId: building.id, floorNumber: 1, flatNumber: '102' },
    });
    const plumbing = await tx.complaintCategory.create({
      data: { societyId: sid, name: 'Plumbing' },
    });
    await tx.complaintCategory.create({ data: { societyId: sid, name: 'Electrical' } });

    const mkMember = async (
      n: number,
      role: 'SOCIETY_ADMIN' | 'MAINTENANCE_STAFF' | 'RESIDENT',
      who: string,
      flatId?: string,
    ) => {
      const user = await tx.user.create({ data: { mobile: mobile(n), name: `${key} ${who}` } });
      const m = await tx.membership.create({
        data: { societyId: sid, userId: user.id, role, flatId, status: 'ACTIVE' },
      });
      return { userId: user.id, membershipId: m.id };
    };
    const admin = await mkMember(1, 'SOCIETY_ADMIN', 'admin');
    const staff = await mkMember(2, 'MAINTENANCE_STAFF', 'staff');
    const r1 = await mkMember(3, 'RESIDENT', 'resident 101', flat101.id);
    const r2 = await mkMember(4, 'RESIDENT', 'resident 102', flat102.id);

    const complaint = await tx.complaint.create({
      data: {
        societyId: sid,
        complaintNumber: 'CMP-000001',
        residentMembershipId: r1.membershipId,
        flatId: flat101.id,
        categoryId: plumbing.id,
        title: `${key}: leaking tap`,
        description: `${key}: kitchen tap is leaking`,
        locationType: 'INSIDE_FLAT',
      },
    });
    await tx.complaintStatusHistory.create({
      data: {
        societyId: sid,
        complaintId: complaint.id,
        toStatus: 'SUBMITTED',
        changedById: r1.userId,
      },
    });

    return {
      societyId: sid,
      buildingId: building.id,
      flat101Id: flat101.id,
      flat102Id: flat102.id,
      categoryPlumbingId: plumbing.id,
      adminUserId: admin.userId,
      adminMembershipId: admin.membershipId,
      staffUserId: staff.userId,
      staffMembershipId: staff.membershipId,
      resident1UserId: r1.userId,
      resident1MembershipId: r1.membershipId,
      resident2UserId: r2.userId,
      resident2MembershipId: r2.membershipId,
      complaintId: complaint.id,
    };
  });
}

/** Two fully populated, independent societies for demos and isolation tests. */
export async function seedTwoSocieties(prisma: PrismaClient): Promise<SeededData> {
  const A = await seedSociety(prisma, 'A', 'Green Meadows (A)', 100);
  const B = await seedSociety(prisma, 'B', 'Lakeview Heights (B)', 200);
  const dualUserId = await withContext(prisma, { system: true }, async (tx) => {
    const u = await tx.user.create({ data: { mobile: '+919900099999', name: 'Dual member' } });
    await tx.membership.create({
      data: {
        societyId: A.societyId,
        userId: u.id,
        role: 'RESIDENT',
        flatId: A.flat102Id,
        status: 'ACTIVE',
      },
    });
    await tx.membership.create({
      data: {
        societyId: B.societyId,
        userId: u.id,
        role: 'RESIDENT',
        flatId: B.flat102Id,
        status: 'ACTIVE',
      },
    });
    return u.id;
  });
  return { A, B, dualUserId };
}
