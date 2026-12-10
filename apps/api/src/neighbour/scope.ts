import type { Prisma, Tx } from '@amigo/db';
import { MembershipRole } from '@amigo/shared';
import type { TenantContext } from '../common/types';

/** How the caller relates to confidential cases. Resolved from the database on every request, never from a token. */
export type CaseActor =
  { kind: 'REPORTER' } | { kind: 'HANDLER'; flatId: string | null } | { kind: 'NONE' };

export async function resolveActor(tx: Tx, t: TenantContext): Promise<CaseActor> {
  if (t.role === MembershipRole.RESIDENT) return { kind: 'REPORTER' };
  if (t.role !== MembershipRole.SOCIETY_ADMIN) return { kind: 'NONE' };
  const m = await tx.membership.findUnique({
    where: { id: t.membershipId },
    select: { canHandleConfidential: true, flatId: true, status: true },
  });
  return m?.canHandleConfidential && m.status === 'ACTIVE'
    ? { kind: 'HANDLER', flatId: m.flatId }
    : { kind: 'NONE' };
}

/**
 * Which confidential cases a caller may see at all. Anything outside this scope behaves as "not found".
 *  - A resident sees only the cases they raised.
 *  - An authorised handler sees the intake queue and the cases assigned to them, and never a case about their own flat.
 *  - Every other role, including an admin who is not an authorised handler, sees nothing.
 */
export function neighbourScope(t: TenantContext, a: CaseActor): Prisma.NeighbourCaseWhereInput {
  if (a.kind === 'REPORTER') return { reporterMembershipId: t.membershipId };
  if (a.kind === 'HANDLER') {
    const and: Prisma.NeighbourCaseWhereInput[] = [
      { OR: [{ assigneeMembershipId: null }, { assigneeMembershipId: t.membershipId }] },
    ];
    if (a.flatId) and.push({ OR: [{ subjectFlatId: null }, { subjectFlatId: { not: a.flatId } }] });
    return { AND: and };
  }
  return { id: { in: [] } };
}
