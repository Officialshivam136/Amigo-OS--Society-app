import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ComplaintStatus, DEFAULT_SLA, resolveSla, validateSlaOverride } from '@amigo/shared';
import { HIDDEN } from '../activity/activity.service';
import { writeAudit } from '../audit/audit';
import { clampLimit, decodeCursor, Page, toPage } from '../common/page';
import type { RequestMeta, TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import type {
  AuditQuery,
  CreateCategoryDto,
  UpdateCategoryDto,
  UpdateSettingsDto,
} from './complaints.dto';

const OPEN = [
  ComplaintStatus.SUBMITTED,
  ComplaintStatus.UNDER_REVIEW,
  ComplaintStatus.ASSIGNED,
  ComplaintStatus.IN_PROGRESS,
  ComplaintStatus.ON_HOLD,
  ComplaintStatus.REOPENED,
];

/** Categories, complaint settings, audit log and KPIs: the admin side of the complaints module. */
@Injectable()
export class ComplaintAdminService {
  constructor(private readonly db: DatabaseService) {}

  // ---- categories ----
  /** Active categories, for the report form (any member). Admins can ask for all. */
  listCategories(t: TenantContext, includeInactive = false) {
    return this.db.inSociety(t, async (tx) => {
      const rows = await tx.complaintCategory.findMany({
        where: includeInactive ? {} : { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      return rows.map((c) => ({ id: c.id, name: c.name, is_active: c.isActive }));
    });
  }

  async createCategory(t: TenantContext, dto: CreateCategoryDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const name = dto.name.trim();
      if (
        await tx.complaintCategory.findFirst({
          where: { name: { equals: name, mode: 'insensitive' } },
        })
      ) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'A category with that name already exists.',
        });
      }
      const c = await tx.complaintCategory.create({ data: { societyId: t.societyId, name } });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'CATEGORY_CREATED',
        entityType: 'ComplaintCategory',
        entityId: c.id,
        after: { name },
        meta,
      });
      return { id: c.id, name: c.name, is_active: c.isActive };
    });
  }

  async updateCategory(t: TenantContext, id: string, dto: UpdateCategoryDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const c = await tx.complaintCategory.findFirst({ where: { id } });
      if (!c) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Category not found' });
      const name = dto.name?.trim();
      if (name && name.toLowerCase() !== c.name.toLowerCase()) {
        if (
          await tx.complaintCategory.findFirst({
            where: { name: { equals: name, mode: 'insensitive' }, NOT: { id } },
          })
        ) {
          throw new ConflictException({
            code: 'CONFLICT',
            message: 'A category with that name already exists.',
          });
        }
      }
      const u = await tx.complaintCategory.update({
        where: { id },
        data: {
          ...(name ? { name } : {}),
          ...(dto.is_active === undefined ? {} : { isActive: dto.is_active }),
        },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'CATEGORY_UPDATED',
        entityType: 'ComplaintCategory',
        entityId: id,
        before: { name: c.name, is_active: c.isActive },
        after: { name: u.name, is_active: u.isActive },
        meta,
      });
      return { id: u.id, name: u.name, is_active: u.isActive };
    });
  }

  // ---- settings ----
  getSettings(t: TenantContext) {
    return this.db.inSociety(t, async (tx) => {
      const s = await tx.society.findUniqueOrThrow({
        where: { id: t.societyId },
        select: { reopenWindowDays: true, slaPolicy: true, autoCloseDays: true },
      });
      return {
        reopen_window_days: s.reopenWindowDays,
        auto_close_days: s.autoCloseDays,
        sla: resolveSla(s.slaPolicy),
        sla_is_default: !s.slaPolicy,
        sla_defaults: DEFAULT_SLA,
      };
    });
  }

  async updateSettings(t: TenantContext, dto: UpdateSettingsDto, meta: RequestMeta) {
    if (dto.sla !== undefined) {
      const problem = validateSlaOverride(dto.sla);
      if (problem) throw new BadRequestException({ code: 'VALIDATION_ERROR', message: problem });
    }
    await this.db.inSociety(t, async (tx) => {
      const before = await tx.society.findUniqueOrThrow({
        where: { id: t.societyId },
        select: { reopenWindowDays: true, slaPolicy: true, autoCloseDays: true },
      });
      await tx.society.update({
        where: { id: t.societyId },
        data: {
          ...(dto.reopen_window_days === undefined
            ? {}
            : { reopenWindowDays: dto.reopen_window_days }),
          ...(dto.sla === undefined ? {} : { slaPolicy: dto.sla as never }),
          ...(dto.auto_close_days === undefined ? {} : { autoCloseDays: dto.auto_close_days }),
        },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'COMPLAINT_SETTINGS_UPDATED',
        entityType: 'Society',
        entityId: t.societyId,
        before: {
          reopen_window_days: before.reopenWindowDays,
          auto_close_days: before.autoCloseDays,
          sla: before.slaPolicy as never,
        },
        after: {
          reopen_window_days: dto.reopen_window_days,
          auto_close_days: dto.auto_close_days,
          sla: dto.sla as never,
        },
        meta,
      });
    });
    return this.getSettings(t);
  }

  // ---- audit log ----
  async auditLogs(t: TenantContext, q: AuditQuery) {
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    const rows = await this.db.inSociety(t, (tx) =>
      tx.auditLog.findMany({
        where: {
          societyId: t.societyId,
          // Private neighbour cases never appear here: the actor of a new case is the person who
          // complained, and most admins are not case handlers.
          NOT: HIDDEN,
          ...(q.entity_type ? { entityType: q.entity_type } : {}),
          ...(q.entity_id ? { entityId: q.entity_id } : {}),
        },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      }),
    );
    const page = toPage(rows, limit);
    const actors = await this.db.inSociety(t, (tx) =>
      tx.user.findMany({
        where: {
          id: {
            in: [...new Set(page.items.map((r) => r.actorId).filter((x): x is string => !!x))],
          },
        },
        select: { id: true, name: true },
      }),
    );
    const name = new Map(actors.map((a) => [a.id, a.name]));
    return new Page(
      page.items.map((r) => ({
        id: r.id,
        action: r.action,
        entity_type: r.entityType,
        entity_id: r.entityId,
        actor: r.actorId ? (name.get(r.actorId) ?? 'Unknown') : 'System',
        before: r.before,
        after: r.after,
        created_at: r.createdAt,
      })),
      page.nextCursor,
    );
  }

  // ---- KPIs ----
  complaintStats(t: TenantContext) {
    return this.db.inSociety(t, async (tx) => {
      const now = new Date();
      const [open, unassigned, overdue, resolvedAwaiting, closed, ratings] = await Promise.all([
        tx.complaint.count({ where: { status: { in: OPEN } } }),
        tx.complaint.count({
          where: {
            status: { in: [ComplaintStatus.SUBMITTED, ComplaintStatus.UNDER_REVIEW] },
            assigneeMembershipId: null,
          },
        }),
        tx.complaint.count({ where: { status: { in: OPEN }, dueAt: { lt: now } } }),
        tx.complaint.count({ where: { status: ComplaintStatus.RESOLVED } }),
        tx.complaint.count({ where: { status: ComplaintStatus.CLOSED } }),
        tx.complaint.aggregate({
          _avg: { feedbackRating: true },
          _count: { feedbackRating: true },
        }),
      ]);
      return {
        open,
        unassigned,
        overdue,
        awaiting_resident_confirmation: resolvedAwaiting,
        closed,
        average_rating:
          ratings._avg.feedbackRating === null
            ? null
            : Math.round(ratings._avg.feedbackRating * 10) / 10,
        rating_count: ratings._count.feedbackRating,
      };
    });
  }
}
