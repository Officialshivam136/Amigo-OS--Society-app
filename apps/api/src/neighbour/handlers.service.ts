import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { NeighbourCaseStatus } from '@amigo/shared';
import { writeAudit } from '../audit/audit';
import type { RequestMeta, TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import { resolveActor } from './scope';

const OPEN: NeighbourCaseStatus[] = [
  NeighbourCaseStatus.ASSIGNED,
  NeighbourCaseStatus.IN_MEDIATION,
  NeighbourCaseStatus.AWAITING_INFO,
  NeighbourCaseStatus.RESOLVED,
];

/**
 * Who may open confidential cases. Being a society admin is not enough: an admin must be added to this list,
 * and only someone already on it can add or remove people.
 */
@Injectable()
export class NeighbourHandlersService {
  constructor(private readonly db: DatabaseService) {}

  list(t: TenantContext) {
    return this.db.inSociety(t, async (tx) => {
      if ((await resolveActor(tx, t)).kind !== 'HANDLER') throw this.notHandler();
      const rows = await tx.membership.findMany({
        where: { role: 'SOCIETY_ADMIN', status: 'ACTIVE' },
        select: { id: true, canHandleConfidential: true, user: { select: { name: true } } },
        orderBy: { id: 'asc' },
      });
      return rows.map((m) => ({
        membership_id: m.id,
        name: m.user.name,
        is_handler: m.canHandleConfidential,
        is_me: m.id === t.membershipId,
      }));
    });
  }

  set(t: TenantContext, membershipId: string, enabled: boolean, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      if ((await resolveActor(tx, t)).kind !== 'HANDLER') throw this.notHandler();
      const target = await tx.membership.findFirst({
        where: { id: membershipId, role: 'SOCIETY_ADMIN', status: 'ACTIVE' },
        select: { id: true, canHandleConfidential: true },
      });
      if (!target) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Admin not found' });
      if (target.canHandleConfidential === enabled)
        return { membership_id: target.id, is_handler: enabled };

      if (!enabled) {
        const others = await tx.membership.count({
          where: {
            role: 'SOCIETY_ADMIN',
            status: 'ACTIVE',
            canHandleConfidential: true,
            id: { not: target.id },
          },
        });
        if (others === 0) {
          throw new ConflictException({
            code: 'LAST_HANDLER',
            message: 'There must always be at least one authorised case handler.',
          });
        }
        const open = await tx.neighbourCase.count({
          where: { assigneeMembershipId: target.id, status: { in: OPEN } },
        });
        if (open > 0) {
          throw new ConflictException({
            code: 'HAS_OPEN_CASES',
            message: `This person is handling ${open} open case${open === 1 ? '' : 's'}. Hand them over first.`,
          });
        }
      }
      await tx.membership.update({
        where: { id: target.id },
        data: { canHandleConfidential: enabled },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: enabled ? 'NEIGHBOUR_HANDLER_ADDED' : 'NEIGHBOUR_HANDLER_REMOVED',
        entityType: 'Membership',
        entityId: target.id,
        meta,
      });
      return { membership_id: target.id, is_handler: enabled };
    });
  }

  private notHandler() {
    return new ForbiddenException({
      code: 'FORBIDDEN',
      message: 'You are not authorised to handle private cases.',
    });
  }
}
