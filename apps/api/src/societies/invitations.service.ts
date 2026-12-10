import { randomInt } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { writeAudit } from '../audit/audit';
import { clampLimit, decodeCursor, Page, toPage } from '../common/page';
import type { RequestMeta, TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import { RateLimiterService } from '../rate-limit/rate-limiter.service';
import type { CreateInvitationDto, PageQueryDto } from './societies.dto';

// No 0/O/1/I/L: codes get read aloud and typed from a notice board.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

export const normalizeCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const formatCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;
const generateCode = () =>
  Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

const INVALID = {
  code: 'INVALID_INVITATION',
  message: 'That invitation code is not valid, has expired, or has already been used.',
};

type InvitationState = 'ACTIVE' | 'EXPIRED' | 'EXHAUSTED' | 'REVOKED';
export function invitationState(i: {
  revokedAt: Date | null;
  expiresAt: Date;
  usedCount: number;
  maxUses: number;
}): InvitationState {
  if (i.revokedAt) return 'REVOKED';
  if (i.expiresAt <= new Date()) return 'EXPIRED';
  if (i.usedCount >= i.maxUses) return 'EXHAUSTED';
  return 'ACTIVE';
}

@Injectable()
export class InvitationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly limiter: RateLimiterService,
  ) {}

  // ---------------- resident side ----------------

  /**
   * Lets an applicant see which society a code belongs to before they apply.
   * Rate limited per user: the code is the only thing stopping strangers from joining a society.
   */
  async preview(userId: string, rawCode: string) {
    await this.limiter.hit('invite_validate:user', userId, 20, 3600);
    const code = normalizeCode(rawCode);

    return this.db.system(async (tx) => {
      const inv = await tx.invitation.findUnique({ where: { code } });
      if (!inv || invitationState(inv) !== 'ACTIVE') throw new NotFoundException(INVALID);
      const society = await tx.society.findUnique({ where: { id: inv.societyId } });
      if (!society || society.status !== 'ACTIVE') throw new NotFoundException(INVALID);

      const existing = await tx.membership.findUnique({
        where: { societyId_userId: { societyId: society.id, userId } },
        select: { status: true },
      });

      let flat = null;
      let buildings:
        | {
            id: string;
            name: string;
            flats: { id: string; flat_number: string; floor_number: number }[];
          }[]
        | null = null;
      if (inv.flatId) {
        const f = await tx.flat.findFirst({
          where: { id: inv.flatId, societyId: society.id },
          include: { building: true },
        });
        flat = f && {
          id: f.id,
          flat_number: f.flatNumber,
          floor_number: f.floorNumber,
          building: { id: f.building.id, name: f.building.name },
        };
      } else if (inv.role === 'RESIDENT') {
        // Open invitation: the applicant picks their own flat from the list.
        const bs = await tx.building.findMany({
          where: { societyId: society.id },
          orderBy: { name: 'asc' },
          include: {
            flats: {
              where: { status: 'ACTIVE' },
              orderBy: [{ floorNumber: 'asc' }, { flatNumber: 'asc' }],
            },
          },
        });
        buildings = bs.map((b) => ({
          id: b.id,
          name: b.name,
          flats: b.flats.map((f) => ({
            id: f.id,
            flat_number: f.flatNumber,
            floor_number: f.floorNumber,
          })),
        }));
      }
      return {
        society: { id: society.id, name: society.name, city: society.city },
        role: inv.role,
        flat,
        buildings,
        existing_membership_status: existing?.status ?? null,
      };
    });
  }

  // ---------------- admin side ----------------

  async create(t: TenantContext, dto: CreateInvitationDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      if (dto.flat_id) {
        const flat = await tx.flat.findFirst({ where: { id: dto.flat_id, status: 'ACTIVE' } });
        if (!flat)
          throw new BadRequestException({
            code: 'INVALID_REFERENCE',
            message: 'That flat does not exist in this society',
          });
      }
      const expiresAt = new Date(Date.now() + dto.expires_in_days * 86_400_000);
      // Retry on the (very unlikely) chance of a code collision.
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = generateCode();
        if (await tx.invitation.findUnique({ where: { code }, select: { id: true } })) continue;
        const inv = await tx.invitation.create({
          data: {
            societyId: t.societyId,
            code,
            flatId: dto.flat_id,
            role: dto.role,
            maxUses: dto.max_uses,
            expiresAt,
            createdById: t.userId,
          },
        });
        await writeAudit(tx, {
          societyId: t.societyId,
          actorId: t.userId,
          action: 'INVITATION_CREATED',
          entityType: 'Invitation',
          entityId: inv.id,
          after: {
            role: inv.role,
            flat_id: inv.flatId,
            max_uses: inv.maxUses,
            expires_at: inv.expiresAt,
          },
          meta,
        });
        return this.present(inv);
      }
      throw new Error('Could not generate a unique invitation code');
    });
  }

  async list(t: TenantContext, q: PageQueryDto) {
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    const rows = await this.db.inSociety(t, (tx) =>
      tx.invitation.findMany({
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        include: { flat: { include: { building: true } } },
      }),
    );
    const page = toPage(rows, limit);
    return new Page(
      page.items.map((i) => this.present(i, i.flat)),
      page.nextCursor,
    );
  }

  async revoke(t: TenantContext, id: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const res = await tx.invitation.updateMany({
        where: { id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (res.count === 0)
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Invitation not found' });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'INVITATION_REVOKED',
        entityType: 'Invitation',
        entityId: id,
        meta,
      });
      return { id, status: 'REVOKED' as const };
    });
  }

  private present(
    i: {
      id: string;
      code: string;
      role: string;
      maxUses: number;
      usedCount: number;
      expiresAt: Date;
      revokedAt: Date | null;
      createdAt: Date;
      flatId: string | null;
    },
    flat?: { flatNumber: string; building: { name: string } } | null,
  ) {
    return {
      id: i.id,
      code: formatCode(i.code),
      role: i.role,
      flat_id: i.flatId,
      flat_label: flat ? `${flat.building.name} ${flat.flatNumber}` : null,
      max_uses: i.maxUses,
      used_count: i.usedCount,
      expires_at: i.expiresAt,
      status: invitationState(i),
      created_at: i.createdAt,
    };
  }
}
