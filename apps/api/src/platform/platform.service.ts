import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DEFAULT_SERVICE_CATEGORIES } from '@amigo/shared';
import { writeAudit } from '../audit/audit';
import type { RequestMeta } from '../common/types';
import { DatabaseService } from '../database/database.service';
import type { AddPersonDto, CreateSocietyDto, UpdateSocietyDetailsDto } from './platform.dto';

export const DEFAULT_COMPLAINT_CATEGORIES = [
  'Plumbing',
  'Electrical',
  'Carpentry',
  'Lift',
  'Housekeeping',
  'Garden',
  'Security',
  'Common area',
  'Other',
];

/** Amigo-staff operations: onboarding societies and their first administrator. */
@Injectable()
export class PlatformService {
  constructor(private readonly db: DatabaseService) {}

  /** Used by the bootstrap CLI: there is no platform admin yet to do this through the API. */
  async grantPlatformAdmin(mobile: string, name?: string) {
    return this.db.system(async (tx) => {
      const user = await tx.user.upsert({
        where: { mobile },
        create: { mobile, name, isPlatformAdmin: true },
        update: { isPlatformAdmin: true, ...(name ? { name } : {}) },
      });
      await writeAudit(tx, {
        actorId: null,
        action: 'PLATFORM_ADMIN_GRANTED',
        entityType: 'User',
        entityId: user.id,
      });
      return { id: user.id, mobile: user.mobile };
    });
  }

  async createSociety(dto: CreateSocietyDto, actorId: string | null, meta?: RequestMeta) {
    return this.db.system(async (tx) => {
      const society = await tx.society.create({
        data: {
          name: dto.name.trim(),
          code: dto.code,
          address: dto.address,
          city: dto.city,
          state: dto.state,
          pincode: dto.pincode,
          ...(dto.timezone ? { timezone: dto.timezone } : {}),
        },
      });
      await tx.complaintCategory.createMany({
        data: DEFAULT_COMPLAINT_CATEGORIES.map((name, i) => ({
          societyId: society.id,
          name,
          sortOrder: i,
        })),
      });

      await tx.serviceCategory.createMany({
        data: DEFAULT_SERVICE_CATEGORIES.map((name, i) => ({
          societyId: society.id,
          name,
          sortOrder: i,
        })),
      });

      const admin = await tx.user.upsert({
        where: { mobile: dto.admin_mobile },
        create: { mobile: dto.admin_mobile, name: dto.admin_name.trim() },
        update: {},
      });
      const membership = await tx.membership.create({
        data: {
          societyId: society.id,
          userId: admin.id,
          role: 'SOCIETY_ADMIN',
          status: 'ACTIVE',
          // The first admin is the first confidential-case handler, so the society is never without one.
          canHandleConfidential: true,
          approvedById: actorId,
          approvedAt: new Date(),
        },
      });
      await writeAudit(tx, {
        societyId: society.id,
        actorId,
        action: 'SOCIETY_CREATED',
        entityType: 'Society',
        entityId: society.id,
        after: { name: society.name, code: society.code, first_admin_membership_id: membership.id },
        meta,
      });
      return { id: society.id, name: society.name, code: society.code, admin_user_id: admin.id };
    });
  }

  list() {
    return this.db
      .system((tx) =>
        tx.society.findMany({
          orderBy: { createdAt: 'desc' },
          include: { _count: { select: { memberships: true } } },
        }),
      )
      .then((rows) =>
        rows.map((s) => ({
          id: s.id,
          name: s.name,
          code: s.code,
          city: s.city,
          status: s.status,
          member_count: s._count.memberships,
          created_at: s.createdAt,
        })),
      );
  }

  async setStatus(id: string, status: 'ACTIVE' | 'INACTIVE', actorId: string, meta: RequestMeta) {
    return this.db.system(async (tx) => {
      const before = await tx.society.findUnique({ where: { id }, select: { status: true } });
      if (!before) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Society not found' });
      await tx.society.update({ where: { id }, data: { status } });
      await writeAudit(tx, {
        societyId: id,
        actorId,
        action: status === 'ACTIVE' ? 'SOCIETY_ACTIVATED' : 'SOCIETY_DEACTIVATED',
        entityType: 'Society',
        entityId: id,
        before: { status: before.status },
        after: { status },
        meta,
      });
      return { id, status };
    });
  }

  // ───────────────────────── console ─────────────────────────

  /** Counts only. The platform console never sees complaint, case or booking content. */
  overview() {
    return this.db.system(async (tx) => {
      const [societies, members, pending, admins] = await Promise.all([
        tx.society.groupBy({ by: ['status'], _count: { _all: true } }),
        tx.membership.groupBy({
          by: ['role'],
          where: { status: 'ACTIVE' },
          _count: { _all: true },
        }),
        tx.membership.count({ where: { status: 'PENDING' } }),
        tx.user.count({ where: { isPlatformAdmin: true } }),
      ]);
      const byStatus = Object.fromEntries(societies.map((g) => [g.status, g._count._all]));
      const byRole = Object.fromEntries(members.map((g) => [g.role, g._count._all]));
      return {
        societies_active: byStatus.ACTIVE ?? 0,
        societies_inactive: byStatus.INACTIVE ?? 0,
        members_by_role: byRole,
        pending_memberships: pending,
        platform_admins: admins,
      };
    });
  }

  async getSociety(id: string) {
    return this.db.system(async (tx) => {
      const s = await tx.society.findUnique({ where: { id } });
      if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Society not found' });
      const [buildings, flats, roles, pending, admins] = await Promise.all([
        tx.building.count({ where: { societyId: id } }),
        tx.flat.count({ where: { societyId: id } }),
        tx.membership.groupBy({
          by: ['role'],
          where: { societyId: id, status: 'ACTIVE' },
          _count: { _all: true },
        }),
        tx.membership.count({ where: { societyId: id, status: 'PENDING' } }),
        tx.membership.findMany({
          where: { societyId: id, role: 'SOCIETY_ADMIN' },
          select: {
            id: true,
            status: true,
            canHandleConfidential: true,
            createdAt: true,
            user: { select: { name: true, mobile: true } },
          },
          orderBy: { createdAt: 'asc' },
        }),
      ]);
      return {
        id: s.id,
        name: s.name,
        code: s.code,
        address: s.address,
        city: s.city,
        state: s.state,
        pincode: s.pincode,
        timezone: s.timezone,
        status: s.status,
        created_at: s.createdAt,
        counts: {
          buildings,
          flats,
          pending_memberships: pending,
          members_by_role: Object.fromEntries(roles.map((g) => [g.role, g._count._all])),
        },
        admins: admins.map((a) => ({
          membership_id: a.id,
          name: a.user.name,
          mobile: a.user.mobile,
          status: a.status,
          can_handle_confidential: a.canHandleConfidential,
          since: a.createdAt,
        })),
      };
    });
  }

  async updateDetails(
    id: string,
    dto: UpdateSocietyDetailsDto,
    actorId: string,
    meta: RequestMeta,
  ) {
    return this.db.system(async (tx) => {
      const before = await tx.society.findUnique({ where: { id } });
      if (!before) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Society not found' });
      const blank = (v: string | undefined) => (v === undefined ? undefined : v.trim() || null);
      const s = await tx.society.update({
        where: { id },
        data: {
          ...(dto.name ? { name: dto.name.trim() } : {}),
          address: blank(dto.address),
          city: blank(dto.city),
          state: blank(dto.state),
          pincode: blank(dto.pincode),
          ...(dto.timezone ? { timezone: dto.timezone } : {}),
        },
      });
      await writeAudit(tx, {
        societyId: id,
        actorId,
        action: 'SOCIETY_UPDATED',
        entityType: 'Society',
        entityId: id,
        before: { name: before.name, city: before.city, timezone: before.timezone },
        after: { name: s.name, city: s.city, timezone: s.timezone },
        meta,
      });
      return { id: s.id, name: s.name };
    });
  }

  /** Adds another administrator to a society. They sign in with this mobile number. */
  async addAdmin(societyId: string, dto: AddPersonDto, actorId: string, meta: RequestMeta) {
    return this.db.system(async (tx) => {
      const s = await tx.society.findUnique({ where: { id: societyId }, select: { id: true } });
      if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Society not found' });
      const user = await tx.user.upsert({
        where: { mobile: dto.mobile },
        create: { mobile: dto.mobile, name: dto.name.trim() },
        update: {},
      });
      const existing = await tx.membership.findUnique({
        where: { societyId_userId: { societyId, userId: user.id } },
        select: { role: true },
      });
      if (existing) {
        throw new ConflictException({
          code: 'ALREADY_A_MEMBER',
          message:
            existing.role === 'SOCIETY_ADMIN'
              ? 'That person is already an administrator of this society.'
              : 'That mobile number already belongs to a member of this society (as a resident, staff or provider).',
        });
      }
      const m = await tx.membership.create({
        data: {
          societyId,
          userId: user.id,
          role: 'SOCIETY_ADMIN',
          status: 'ACTIVE',
          approvedById: actorId,
          approvedAt: new Date(),
        },
      });
      await writeAudit(tx, {
        societyId,
        actorId,
        action: 'SOCIETY_ADMIN_ADDED',
        entityType: 'Membership',
        entityId: m.id,
        after: { user_id: user.id },
        meta,
      });
      return { membership_id: m.id, status: m.status };
    });
  }

  /** Suspends or restores a society administrator. A society is never left without an active admin and an active case handler. */
  async setAdminStatus(
    societyId: string,
    membershipId: string,
    status: 'ACTIVE' | 'SUSPENDED',
    actorId: string,
    meta: RequestMeta,
  ) {
    return this.db.system(async (tx) => {
      const m = await tx.membership.findFirst({
        where: { id: membershipId, societyId, role: 'SOCIETY_ADMIN' },
      });
      if (!m)
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Administrator not found' });
      if (m.status === status) return { membership_id: m.id, status };
      if (status === 'SUSPENDED') {
        const others = await tx.membership.findMany({
          where: { societyId, role: 'SOCIETY_ADMIN', status: 'ACTIVE', id: { not: m.id } },
          select: { canHandleConfidential: true },
        });
        if (others.length === 0) {
          throw new ConflictException({
            code: 'LAST_ADMIN',
            message: 'This is the only active administrator. Add another one first.',
          });
        }
        if (m.canHandleConfidential && !others.some((o) => o.canHandleConfidential)) {
          throw new ConflictException({
            code: 'LAST_HANDLER',
            message:
              'This is the only person who can handle private neighbour cases. Ask the society to authorise another administrator first.',
          });
        }
      }
      // Compare-and-set so two staff acting at once cannot both suspend the last two admins.
      const done = await tx.membership.updateMany({
        where: { id: m.id, status: m.status },
        data: { status },
      });
      if (done.count !== 1) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'This was just changed. Refresh and try again.',
        });
      }
      if (status === 'SUSPENDED') {
        // Signed-in sessions end now, not when the access token expires.
        await tx.refreshToken.updateMany({
          where: { userId: m.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await writeAudit(tx, {
        societyId,
        actorId,
        action: status === 'SUSPENDED' ? 'SOCIETY_ADMIN_SUSPENDED' : 'SOCIETY_ADMIN_RESTORED',
        entityType: 'Membership',
        entityId: m.id,
        before: { status: m.status },
        after: { status },
        meta,
      });
      return { membership_id: m.id, status };
    });
  }

  // ───────────────────────── Amigo staff ─────────────────────────

  listPlatformAdmins(actorId: string) {
    return this.db
      .system((tx) =>
        tx.user.findMany({
          where: { isPlatformAdmin: true },
          select: { id: true, name: true, mobile: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
        }),
      )
      .then((rows) =>
        rows.map((u) => ({
          id: u.id,
          name: u.name,
          mobile: u.mobile,
          is_me: u.id === actorId,
          since: u.createdAt,
        })),
      );
  }

  async addPlatformAdmin(dto: AddPersonDto, actorId: string, meta: RequestMeta) {
    return this.db.system(async (tx) => {
      const user = await tx.user.upsert({
        where: { mobile: dto.mobile },
        create: { mobile: dto.mobile, name: dto.name.trim(), isPlatformAdmin: true },
        update: { isPlatformAdmin: true },
      });
      await writeAudit(tx, {
        actorId,
        action: 'PLATFORM_ADMIN_GRANTED',
        entityType: 'User',
        entityId: user.id,
        meta,
      });
      return { id: user.id, mobile: user.mobile };
    });
  }

  async removePlatformAdmin(userId: string, actorId: string, meta: RequestMeta) {
    if (userId === actorId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You cannot remove your own platform access. Ask another Amigo admin.',
      });
    }
    return this.db.system(async (tx) => {
      const done = await tx.user.updateMany({
        where: { id: userId, isPlatformAdmin: true },
        data: { isPlatformAdmin: false },
      });
      if (done.count !== 1) {
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Platform admin not found' });
      }
      await writeAudit(tx, {
        actorId,
        action: 'PLATFORM_ADMIN_REVOKED',
        entityType: 'User',
        entityId: userId,
        meta,
      });
      return { id: userId, removed: true };
    });
  }
}
