import type { Prisma } from '@amigo/db';
import { MembershipRole } from '@amigo/shared';
import type { TenantContext } from '../common/types';

/** Which complaints a caller may see at all. Anything outside this scope behaves as "not found". */
export function scopeFor(t: TenantContext): Prisma.ComplaintWhereInput {
  switch (t.role) {
    case MembershipRole.SOCIETY_ADMIN:
      return {};
    case MembershipRole.RESIDENT:
      return { residentMembershipId: t.membershipId };
    case MembershipRole.MAINTENANCE_STAFF:
      return { assigneeMembershipId: t.membershipId };
    default:
      return { id: { in: [] } }; // security, providers: nothing yet
  }
}
