import type { Prisma } from '@amigo/db';
import { MembershipRole } from '@amigo/shared';
import type { TenantContext } from '../common/types';

/** Which parking reports a caller may see at all. Anything outside this scope behaves as "not found". */
export function parkingScopeFor(t: TenantContext): Prisma.ParkingReportWhereInput {
  switch (t.role) {
    case MembershipRole.SOCIETY_ADMIN:
      return {};
    case MembershipRole.RESIDENT:
      return { reporterMembershipId: t.membershipId };
    case MembershipRole.SECURITY:
      return { assigneeMembershipId: t.membershipId };
    default:
      return { id: { in: [] } };
  }
}
