import type { Prisma, Tx } from '@amigo/db';
import { MembershipRole } from '@amigo/shared';
import type { TenantContext } from '../common/types';

/** The provider record behind a PROVIDER membership, if any. */
export async function providerIdFor(tx: Tx, t: TenantContext): Promise<string | null> {
  if (t.role !== MembershipRole.PROVIDER) return null;
  const p = await tx.serviceProvider.findUnique({
    where: { societyId_membershipId: { societyId: t.societyId, membershipId: t.membershipId } },
    select: { id: true },
  });
  return p?.id ?? null;
}

/**
 * Which bookings a caller may see at all. Anything outside this scope behaves as "not found".
 *  - A resident sees only their own bookings.
 *  - A provider sees only the jobs currently assigned to them. A job they rejected stops being visible.
 *  - The office sees every booking in the society.
 *  - Everyone else sees nothing.
 */
export async function bookingScope(
  tx: Tx,
  t: TenantContext,
): Promise<Prisma.ServiceBookingWhereInput> {
  switch (t.role) {
    case MembershipRole.SOCIETY_ADMIN:
      return {};
    case MembershipRole.RESIDENT:
      return { residentMembershipId: t.membershipId };
    case MembershipRole.PROVIDER: {
      const id = await providerIdFor(tx, t);
      return id ? { providerId: id } : { id: { in: [] } };
    }
    default:
      return { id: { in: [] } };
  }
}
