import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { writeAudit } from '../audit/audit';
import { clampLimit, decodeCursor, Page, toPage } from '../common/page';
import type { RequestMeta, TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import { RateLimiterService } from '../rate-limit/rate-limiter.service';
import { invitationState, normalizeCode } from './invitations.service';
import type { JoinSocietyDto, ListMembershipsQueryDto } from './societies.dto';

const INVALID = {
  code: 'INVALID_INVITATION',
  message: 'That invitation code is not valid, has expired, or has already been used.',
};

/** Allowed status changes an admin can make. */
const DECISIONS: Record<string, readonly string[]> = {
  PENDING: ['ACTIVE', 'REJECTED'],
  ACTIVE: ['SUSPENDED'],
  SUSPENDED: ['ACTIVE'],
};

@Injectable()
export class MembershipsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly limiter: RateLimiterService,
  ) {}

  /** A signed-in user applies to join a society using an invitation code. Creates a PENDING membership. */
  async requestJoin(userId: string, societyId: string, dto: JoinSocietyDto, meta: RequestMeta) {
    await this.limiter.hit('invite_join:user', userId, 20, 3600);
    const code = normalizeCode(dto.code);

    return this.db.system(async (tx) => {
      const now = new Date();
      const inv = await tx.invitation.findUnique({ where: { code } });
      // A code for a different society looks exactly like a wrong code.
      if (!inv || inv.societyId !== societyId || invitationState(inv) !== 'ACTIVE')
        throw new BadRequestException(INVALID);
      const society = await tx.society.findUnique({ where: { id: societyId } });
      if (!society || society.status !== 'ACTIVE') throw new BadRequestException(INVALID);

      let flatId = inv.flatId;
      if (!flatId && inv.role === 'RESIDENT') {
        if (!dto.flat_id) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'Please choose your flat',
          });
        }
        const flat = await tx.flat.findFirst({
          where: { id: dto.flat_id, societyId, status: 'ACTIVE' },
        });
        if (!flat)
          throw new BadRequestException({
            code: 'INVALID_REFERENCE',
            message: 'That flat does not exist in this society',
          });
        flatId = flat.id;
      }

      const existing = await tx.membership.findUnique({
        where: { societyId_userId: { societyId, userId } },
      });
      if (existing && (existing.status === 'ACTIVE' || existing.status === 'PENDING')) {
        throw new ConflictException({
          code: 'ALREADY_MEMBER',
          message: 'You have already joined or applied to this society.',
        });
      }
      if (existing?.status === 'SUSPENDED') {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message:
            'Your access to this society has been suspended. Please contact the society office.',
        });
      }

      // Take one use of the code atomically so two people cannot both use the last one.
      const claimed = await tx.invitation.updateMany({
        where: {
          id: inv.id,
          revokedAt: null,
          expiresAt: { gt: now },
          usedCount: { lt: inv.maxUses },
        },
        data: { usedCount: { increment: 1 } },
      });
      if (claimed.count !== 1) throw new BadRequestException(INVALID);

      const data = {
        role: inv.role,
        flatId,
        relationship: dto.relationship ?? null,
        status: 'PENDING' as const,
        approvedById: null,
        approvedAt: null,
      };
      const membership = existing
        ? await tx.membership.update({ where: { id: existing.id }, data }) // re-applying after a rejection
        : await tx.membership.create({ data: { societyId, userId, ...data } });

      if (dto.name?.trim()) {
        await tx.user.update({ where: { id: userId }, data: { name: dto.name.trim() } });
      }
      await writeAudit(tx, {
        societyId,
        actorId: userId,
        action: 'MEMBERSHIP_REQUESTED',
        entityType: 'Membership',
        entityId: membership.id,
        after: { role: membership.role, flat_id: flatId, invitation_id: inv.id },
        meta,
      });
      return {
        id: membership.id,
        status: membership.status,
        role: membership.role,
        society: { id: society.id, name: society.name },
      };
    });
  }

  async list(t: TenantContext, q: ListMembershipsQueryDto) {
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    const rows = await this.db.inSociety(t, (tx) =>
      tx.membership.findMany({
        where: { status: q.status as never, role: q.role as never },
        orderBy: { id: 'asc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        include: {
          user: { select: { id: true, name: true, mobile: true } },
          flat: { include: { building: true } },
        },
      }),
    );
    const page = toPage(rows, limit);
    return new Page(
      page.items.map((m) => ({
        id: m.id,
        role: m.role,
        status: m.status,
        relationship: m.relationship,
        created_at: m.createdAt,
        approved_at: m.approvedAt,
        user: m.user,
        flat: m.flat && {
          id: m.flat.id,
          flat_number: m.flat.flatNumber,
          building: m.flat.building.name,
        },
      })),
      page.nextCursor,
    );
  }

  /** Approve / reject an applicant, or suspend / reinstate a member. */
  async decide(
    t: TenantContext,
    id: string,
    status: 'ACTIVE' | 'REJECTED' | 'SUSPENDED',
    reason: string | undefined,
    meta: RequestMeta,
  ) {
    return this.db.inSociety(t, async (tx) => {
      const m = await tx.membership.findUnique({ where: { id } });
      if (!m) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Membership not found' });
      if (m.id === t.membershipId) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You cannot change your own access.',
        });
      }
      if (!DECISIONS[m.status]?.includes(status)) {
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message: `A ${m.status.toLowerCase()} membership cannot be set to ${status.toLowerCase()}.`,
        });
      }
      // Compare-and-set so two admins deciding at once cannot both win.
      const res = await tx.membership.updateMany({
        where: { id, status: m.status },
        data: {
          status,
          ...(m.status === 'PENDING' ? { approvedById: t.userId, approvedAt: new Date() } : {}),
        },
      });
      if (res.count !== 1) {
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message: 'This membership was just changed by someone else.',
        });
      }
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: `MEMBERSHIP_${status}`,
        entityType: 'Membership',
        entityId: id,
        before: { status: m.status },
        after: { status, ...(reason ? { reason } : {}) },
        meta,
      });
      return { id, status };
    });
  }
}
