import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, Tx } from '@amigo/db';
import {
  COMPLAINT_STATUS_LABEL,
  COMPLAINT_TRANSITIONS,
  ComplaintStatus,
  EMERGENCY_NOTICE,
  MembershipRole,
  RESIDENT_TABS,
  checkTransition,
  resolutionDueAt,
  resolveSla,
  type TransitionCheck,
} from '@amigo/shared';
import { writeAudit } from '../audit/audit';
import { clampLimit, decodeCursor, Page, toPage } from '../common/page';
import type { RequestMeta, TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import { NotificationsService, type NewNotification } from '../notifications/notifications.service';
import { RateLimiterService } from '../rate-limit/rate-limiter.service';
import { AttachmentsService } from './attachments.service';
import { scopeFor } from './scope';
import type {
  AddCommentDto,
  CreateComplaintDto,
  FeedbackDto,
  ListComplaintsQuery,
} from './complaints.dto';

const S = ComplaintStatus;
/** Statuses where the complaint still needs work, and so can be overdue. */
const OPEN_STATUSES: ComplaintStatus[] = [
  S.SUBMITTED,
  S.UNDER_REVIEW,
  S.ASSIGNED,
  S.IN_PROGRESS,
  S.ON_HOLD,
  S.REOPENED,
];
/** Handled by dedicated endpoints because they carry extra rules. */
const DEDICATED: ComplaintStatus[] = [S.ASSIGNED, S.CLOSED, S.REOPENED];
const ASSIGNABLE_ROLES = [MembershipRole.MAINTENANCE_STAFF, MembershipRole.SOCIETY_ADMIN];

const listInclude = {
  category: { select: { id: true, name: true } },
  resident: { select: { id: true, user: { select: { id: true, name: true, mobile: true } } } },
  assignee: { select: { id: true, user: { select: { id: true, name: true } } } },
  flat: {
    select: { flatNumber: true, floorNumber: true, building: { select: { id: true, name: true } } },
  },
} satisfies Prisma.ComplaintInclude;

type ComplaintRow = Prisma.ComplaintGetPayload<{ include: typeof listInclude }>;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const isAdmin = (t: TenantContext) => t.role === MembershipRole.SOCIETY_ADMIN;
const isResidentRole = (t: TenantContext) => t.role === MembershipRole.RESIDENT;
const pad = (n: number) => `CMP-${String(n).padStart(6, '0')}`;
const firstName = (n?: string | null) => (n ? n.split(' ')[0] : null);

@Injectable()
export class ComplaintsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly attachments: AttachmentsService,
    private readonly limiter: RateLimiterService,
  ) {}

  // ───────────────────────── create ─────────────────────────

  async create(
    t: TenantContext,
    dto: CreateComplaintDto,
    meta: RequestMeta,
    idempotencyKey?: string,
  ) {
    if (!isResidentRole(t) && !isAdmin(t)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You do not have permission to do that.',
      });
    }
    await this.limiter.hit('complaint_create:user', t.userId, 30, 3600);
    const requestHash = sha256(JSON.stringify(dto));

    return this.db.inSociety(t, async (tx) => {
      if (idempotencyKey) {
        const prior = await tx.idempotencyKey.findUnique({
          where: { userId_key: { userId: t.userId, key: idempotencyKey } },
        });
        if (prior) {
          if (prior.requestHash !== requestHash) {
            throw new HttpException(
              {
                code: 'IDEMPOTENCY_KEY_REUSED',
                message: 'That Idempotency-Key was already used for a different request.',
              },
              422,
            );
          }
          return prior.responseBody; // same request retried: return the original result, create nothing
        }
      }

      const me = await tx.membership.findUniqueOrThrow({
        where: { id: t.membershipId },
        select: { flatId: true },
      });
      if (dto.location_type === 'INSIDE_FLAT' && !me.flatId) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Your account has no flat, so the issue cannot be inside a flat.',
        });
      }
      const category = await tx.complaintCategory.findFirst({
        where: { id: dto.category_id, isActive: true },
      });
      if (!category) {
        throw new BadRequestException({
          code: 'INVALID_REFERENCE',
          message: 'That category does not exist in this society.',
        });
      }

      // Atomic sequence: the row lock serialises concurrent submissions, so numbers never repeat.
      const society = await tx.society.update({
        where: { id: t.societyId },
        data: { complaintSeq: { increment: 1 } },
        select: { complaintSeq: true, slaPolicy: true },
      });
      const now = new Date();
      const complaint = await tx.complaint.create({
        data: {
          societyId: t.societyId,
          complaintNumber: pad(society.complaintSeq),
          residentMembershipId: t.membershipId,
          flatId: me.flatId,
          categoryId: category.id,
          title: dto.title.trim(),
          description: dto.description.trim(),
          locationType: dto.location_type,
          locationReference: dto.location_reference?.trim(),
          priority: dto.priority,
          preferredAccessAt: dto.preferred_access_at ? new Date(dto.preferred_access_at) : null,
          dueAt: resolutionDueAt(now, dto.priority, resolveSla(society.slaPolicy)),
          createdAt: now,
        },
      });
      const history = await tx.complaintStatusHistory.create({
        data: {
          societyId: t.societyId,
          complaintId: complaint.id,
          toStatus: S.SUBMITTED,
          changedById: t.userId,
        },
      });
      if (dto.attachment_ids?.length)
        await this.attachments.claim(tx, t, dto.attachment_ids, { complaintId: complaint.id });

      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'COMPLAINT_CREATED',
        entityType: 'Complaint',
        entityId: complaint.id,
        after: {
          number: complaint.complaintNumber,
          category: category.name,
          priority: complaint.priority,
        },
        meta,
      });
      const admins = await this.adminUserIds(tx, t.userId);
      await NotificationsService.create(
        tx,
        admins.map((userId) =>
          this.note(
            complaint,
            userId,
            'COMPLAINT_CREATED',
            'New complaint',
            `${complaint.complaintNumber} was submitted`,
            `CREATED:${history.id}`,
          ),
        ),
      );

      const body = {
        id: complaint.id,
        complaint_number: complaint.complaintNumber,
        status: complaint.status,
        priority: complaint.priority,
        due_at: complaint.dueAt,
        created_at: complaint.createdAt,
        ...(complaint.priority === 'URGENT' ? { emergency_notice: EMERGENCY_NOTICE } : {}),
      };
      if (idempotencyKey) {
        await tx.idempotencyKey.create({
          data: {
            userId: t.userId,
            key: idempotencyKey,
            requestHash,
            responseStatus: 201,
            responseBody: body,
            expiresAt: new Date(Date.now() + 24 * 3600_000),
          },
        });
      }
      return body;
    });
  }

  // ───────────────────────── read ─────────────────────────

  async list(t: TenantContext, q: ListComplaintsQuery) {
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    const and: Prisma.ComplaintWhereInput[] = [scopeFor(t)];

    if (q.tab)
      and.push({
        status: { in: [...RESIDENT_TABS[q.tab.toUpperCase() as keyof typeof RESIDENT_TABS]] },
      });
    if (q.status) and.push({ status: q.status });
    if (q.category_id) and.push({ categoryId: q.category_id });
    if (q.priority) and.push({ priority: q.priority });
    if (q.building_id) and.push({ flat: { buildingId: q.building_id } });
    if (q.assignee_membership_id) and.push({ assigneeMembershipId: q.assignee_membership_id });
    if (q.from) and.push({ createdAt: { gte: new Date(q.from) } });
    if (q.to) and.push({ createdAt: { lte: new Date(q.to) } });
    if (q.unassigned) and.push({ assigneeMembershipId: null });
    if (q.overdue) and.push({ dueAt: { lt: new Date() }, status: { in: OPEN_STATUSES } });
    if (q.q?.trim()) {
      const term = q.q.trim();
      and.push({
        OR: [
          { complaintNumber: { contains: term, mode: 'insensitive' } },
          { title: { contains: term, mode: 'insensitive' } },
        ],
      });
    }

    const rows = await this.db.inSociety(t, (tx) =>
      tx.complaint.findMany({
        where: { AND: and },
        include: listInclude,
        orderBy: { id: 'desc' }, // UUIDv7: newest first
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      }),
    );
    const page = toPage(rows, limit);
    return new Page(
      page.items.map((c) => this.presentListItem(t, c)),
      page.nextCursor,
    );
  }

  async get(t: TenantContext, id: string) {
    return this.db.inSociety(t, async (tx) => {
      const c = await this.loadVisible(tx, t, id);
      const society = await tx.society.findUniqueOrThrow({
        where: { id: t.societyId },
        select: { reopenWindowDays: true },
      });

      const comments = await tx.complaintComment.findMany({
        where: {
          complaintId: c.id,
          ...(isResidentRole(t) ? { visibility: 'RESIDENT_VISIBLE' } : {}),
        }, // filtered in the query itself
        orderBy: { id: 'asc' },
      });
      const attachments = await tx.attachment.findMany({
        where: { complaintId: c.id },
        orderBy: { id: 'asc' },
      });
      const history = await tx.complaintStatusHistory.findMany({
        where: { complaintId: c.id },
        orderBy: { id: 'asc' },
      });

      const actorIds = [
        ...new Set([
          ...comments.map((x) => x.authorId),
          ...history.map((h) => h.changedById).filter((x): x is string => !!x),
        ]),
      ];
      const people = actorIds.length
        ? await tx.membership.findMany({
            where: { userId: { in: actorIds } },
            select: { role: true, userId: true, user: { select: { name: true } } },
          })
        : [];
      const who = new Map(people.map((p) => [p.userId, p]));
      const label = (userId: string | null) => this.actorLabel(t, userId, who);

      const reopenDeadline = c.resolvedAt
        ? new Date(c.resolvedAt.getTime() + society.reopenWindowDays * 86_400_000)
        : null;
      return {
        ...this.presentListItem(t, c),
        description: c.description,
        location_type: c.locationType,
        location_reference: c.locationReference,
        preferred_access_at: c.preferredAccessAt,
        resolved_at: c.resolvedAt,
        closed_at: c.closedAt,
        reopen_deadline: reopenDeadline,
        feedback: c.feedbackRating
          ? { rating: c.feedbackRating, comment: c.feedbackComment, at: c.feedbackAt }
          : null,
        resident: this.presentResident(t, c),
        assignee: c.assignee
          ? {
              membership_id: c.assignee.id,
              name: isResidentRole(t) ? firstName(c.assignee.user.name) : c.assignee.user.name,
            }
          : null,
        attachments: attachments.map((a) => ({
          id: a.id,
          file_name: a.fileName,
          content_type: a.contentType,
          size_bytes: a.sizeBytes,
          kind: a.contentType.startsWith('video/') ? 'video' : 'image',
          created_at: a.createdAt,
        })),
        comments: comments.map((m) => ({
          id: m.id,
          body: m.body,
          visibility: m.visibility,
          author: label(m.authorId),
          mine: m.authorId === t.userId,
          created_at: m.createdAt,
        })),
        history: history.map((h) => ({
          id: h.id,
          from_status: h.fromStatus,
          to_status: h.toStatus,
          reason: h.reason,
          by: label(h.changedById),
          created_at: h.createdAt,
        })),
        allowed: this.allowedActions(t, c, reopenDeadline),
      };
    });
  }

  /** People who can be given a complaint. Names only: no mobile numbers. */
  assignees(t: TenantContext) {
    return this.db.inSociety(t, async (tx) => {
      const rows = await tx.membership.findMany({
        where: { status: 'ACTIVE', role: { in: ASSIGNABLE_ROLES } },
        select: { id: true, role: true, user: { select: { name: true } } },
        orderBy: { id: 'asc' },
      });
      return rows.map((m) => ({ membership_id: m.id, name: m.user.name, role: m.role }));
    });
  }

  async history(t: TenantContext, id: string) {
    const detail = await this.get(t, id);
    return detail.history;
  }

  // ───────────────────────── comments & evidence ─────────────────────────

  async addComment(t: TenantContext, id: string, dto: AddCommentDto) {
    return this.db.inSociety(t, async (tx) => {
      const c = await this.loadVisible(tx, t, id);
      if (c.status === S.CLOSED) {
        throw new ConflictException({
          code: 'COMPLAINT_CLOSED',
          message: 'This complaint is closed. Please raise a new one.',
        });
      }
      const visibility = dto.visibility ?? 'RESIDENT_VISIBLE';
      if (visibility === 'ADMIN_INTERNAL' && isResidentRole(t)) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You do not have permission to do that.',
        });
      }
      const comment = await tx.complaintComment.create({
        data: {
          societyId: t.societyId,
          complaintId: c.id,
          authorId: t.userId,
          body: dto.body.trim(),
          visibility,
        },
      });

      // Who hears about it. Internal notes never reach the resident.
      const recipients = new Set<string>();
      if (visibility === 'RESIDENT_VISIBLE') recipients.add(c.resident.user.id);
      if (c.assignee) recipients.add(c.assignee.user.id);
      if (!isResidentRole(t) || visibility === 'RESIDENT_VISIBLE')
        for (const a of await this.adminUserIds(tx)) recipients.add(a);
      recipients.delete(t.userId);
      await NotificationsService.create(
        tx,
        [...recipients].map((userId) =>
          this.note(
            c,
            userId,
            'COMPLAINT_COMMENT',
            `Complaint ${c.complaintNumber}`,
            'There is a new message',
            `COMMENT:${comment.id}`,
          ),
        ),
      );
      return {
        id: comment.id,
        body: comment.body,
        visibility: comment.visibility,
        created_at: comment.createdAt,
      };
    });
  }

  async addAttachments(t: TenantContext, id: string, ids: string[], meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const c = await this.loadVisible(tx, t, id);
      if (c.status === S.CLOSED || c.status === S.REJECTED) {
        throw new ConflictException({
          code: 'COMPLAINT_CLOSED',
          message: 'This complaint is closed.',
        });
      }
      await this.attachments.claim(tx, t, ids, { complaintId: c.id });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'COMPLAINT_ATTACHMENTS_ADDED',
        entityType: 'Complaint',
        entityId: c.id,
        after: { count: ids.length },
        meta,
      });
      return { added: ids.length };
    });
  }

  // ───────────────────────── lifecycle ─────────────────────────

  /** Admin assigns (UNDER_REVIEW -> ASSIGNED) or reassigns (ASSIGNED -> ASSIGNED) a complaint. */
  async assign(t: TenantContext, id: string, assigneeMembershipId: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const c = await this.loadVisible(tx, t, id);
      if (c.status !== S.UNDER_REVIEW && c.status !== S.ASSIGNED) {
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message:
            'A complaint can be assigned only while it is under review, or reassigned while assigned.',
        });
      }
      const target = await tx.membership.findFirst({
        where: { id: assigneeMembershipId, status: 'ACTIVE', role: { in: ASSIGNABLE_ROLES } },
        select: { id: true, userId: true },
      });
      if (!target) {
        throw new BadRequestException({
          code: 'INVALID_REFERENCE',
          message: 'That person cannot be assigned complaints in this society.',
        });
      }
      if (c.assignee?.id === target.id && c.status === S.ASSIGNED)
        return { id: c.id, status: c.status, assignee_membership_id: target.id };

      const claimed = await tx.complaint.updateMany({
        where: { id: c.id, status: c.status },
        data: { status: S.ASSIGNED, assigneeMembershipId: target.id },
      });
      if (claimed.count !== 1) this.raceLost();

      const reassigned = c.status === S.ASSIGNED;
      const history = await tx.complaintStatusHistory.create({
        data: {
          societyId: t.societyId,
          complaintId: c.id,
          fromStatus: c.status,
          toStatus: S.ASSIGNED,
          changedById: t.userId,
          reason: reassigned ? 'Reassigned' : null,
        },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: reassigned ? 'COMPLAINT_REASSIGNED' : 'COMPLAINT_ASSIGNED',
        entityType: 'Complaint',
        entityId: c.id,
        before: { status: c.status, assignee_membership_id: c.assignee?.id ?? null },
        after: { status: S.ASSIGNED, assignee_membership_id: target.id },
        meta,
      });

      const notes: NewNotification[] = [
        this.note(
          c,
          target.userId,
          'COMPLAINT_ASSIGNED',
          `Complaint ${c.complaintNumber}`,
          'A complaint was assigned to you',
          `ASSIGNED:${history.id}`,
        ),
      ];
      if (!reassigned) {
        notes.push(
          this.note(
            c,
            c.resident.user.id,
            'COMPLAINT_STATUS',
            `Complaint ${c.complaintNumber}`,
            `Status: ${COMPLAINT_STATUS_LABEL.ASSIGNED}`,
            `STATUS:${history.id}`,
          ),
        );
      }
      if (c.assignee && c.assignee.user.id !== target.userId) {
        notes.push(
          this.note(
            c,
            c.assignee.user.id,
            'COMPLAINT_UNASSIGNED',
            `Complaint ${c.complaintNumber}`,
            'A complaint was reassigned to someone else',
            `UNASSIGNED:${history.id}`,
          ),
        );
      }
      await NotificationsService.create(
        tx,
        notes.filter((n) => n.userId !== t.userId),
      );
      return { id: c.id, status: S.ASSIGNED, assignee_membership_id: target.id };
    });
  }

  async changeStatus(
    t: TenantContext,
    id: string,
    to: ComplaintStatus,
    reason: string | undefined,
    meta: RequestMeta,
  ) {
    if (DEDICATED.includes(to)) {
      throw new BadRequestException({
        code: 'USE_DEDICATED_ENDPOINT',
        message:
          to === S.ASSIGNED
            ? 'Use the assign action to assign a complaint.'
            : to === S.CLOSED
              ? 'Use confirm-resolution to close a complaint.'
              : 'Use the reopen action to reopen a complaint.',
      });
    }
    return this.db.inSociety(t, (tx) => this.transition(tx, t, id, to, { reason }, meta));
  }

  async confirmResolution(t: TenantContext, id: string, meta: RequestMeta) {
    return this.db.inSociety(t, (tx) =>
      this.transition(tx, t, id, S.CLOSED, { data: { closedAt: new Date() } }, meta),
    );
  }

  async reopen(t: TenantContext, id: string, reason: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const c = await this.loadVisible(tx, t, id);
      if (c.status === S.RESOLVED && c.resolvedAt) {
        const { reopenWindowDays } = await tx.society.findUniqueOrThrow({
          where: { id: t.societyId },
          select: { reopenWindowDays: true },
        });
        if (c.resolvedAt.getTime() + reopenWindowDays * 86_400_000 < Date.now()) {
          throw new ConflictException({
            code: 'REOPEN_WINDOW_CLOSED',
            message: `This complaint can no longer be reopened (${reopenWindowDays} days after it was resolved). Please raise a new complaint.`,
          });
        }
      }
      return this.transition(tx, t, id, S.REOPENED, { reason, data: { resolvedAt: null } }, meta);
    });
  }

  async setPriority(
    t: TenantContext,
    id: string,
    priority: 'NORMAL' | 'HIGH' | 'URGENT',
    meta: RequestMeta,
  ) {
    return this.db.inSociety(t, async (tx) => {
      const c = await this.loadVisible(tx, t, id);
      if (c.status === S.CLOSED || c.status === S.REJECTED) {
        throw new ConflictException({
          code: 'COMPLAINT_CLOSED',
          message: 'This complaint is closed.',
        });
      }
      if (c.priority === priority) return { id: c.id, priority, due_at: c.dueAt };
      const { slaPolicy } = await tx.society.findUniqueOrThrow({
        where: { id: t.societyId },
        select: { slaPolicy: true },
      });
      const dueAt = resolutionDueAt(c.createdAt, priority, resolveSla(slaPolicy));
      await tx.complaint.update({ where: { id: c.id }, data: { priority, dueAt } });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'COMPLAINT_PRIORITY_CHANGED',
        entityType: 'Complaint',
        entityId: c.id,
        before: { priority: c.priority, due_at: c.dueAt },
        after: { priority, due_at: dueAt },
        meta,
      });
      return { id: c.id, priority, due_at: dueAt };
    });
  }

  async feedback(t: TenantContext, id: string, dto: FeedbackDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const c = await this.loadVisible(tx, t, id);
      if (c.residentMembershipId !== t.membershipId) {
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'Only the person who raised this complaint can rate it.',
        });
      }
      if (c.status !== S.CLOSED) {
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message: 'You can rate a complaint after you confirm it is resolved.',
        });
      }
      const res = await tx.complaint.updateMany({
        where: { id: c.id, feedbackRating: null },
        data: {
          feedbackRating: dto.rating,
          feedbackComment: dto.comment?.trim() || null,
          feedbackAt: new Date(),
        },
      });
      if (res.count !== 1)
        throw new ConflictException({
          code: 'ALREADY_RATED',
          message: 'You have already rated this complaint.',
        });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'COMPLAINT_FEEDBACK',
        entityType: 'Complaint',
        entityId: c.id,
        after: { rating: dto.rating },
        meta,
      });
      return { id: c.id, rating: dto.rating };
    });
  }

  // ───────────────────────── internals ─────────────────────────

  /** One place that moves a complaint between states: permission, compare-and-set, history, audit, notifications. */
  private async transition(
    tx: Tx,
    t: TenantContext,
    id: string,
    to: ComplaintStatus,
    opts: { reason?: string; data?: Prisma.ComplaintUpdateManyMutationInput },
    meta: RequestMeta,
  ) {
    const c = await this.loadVisible(tx, t, id);
    const check = checkTransition(c.status, to, {
      role: t.role,
      isOwner: c.residentMembershipId === t.membershipId,
      isAssignee: c.assignee?.id === t.membershipId,
      reason: opts.reason,
    });
    if (!check.ok) this.rejectTransition(check, c.status, to);

    const data: Prisma.ComplaintUpdateManyMutationInput = { status: to, ...opts.data };
    if (to === S.RESOLVED) data.resolvedAt = new Date();
    const claimed = await tx.complaint.updateMany({ where: { id: c.id, status: c.status }, data });
    if (claimed.count !== 1) this.raceLost();

    const reason = opts.reason?.trim() || null;
    const history = await tx.complaintStatusHistory.create({
      data: {
        societyId: t.societyId,
        complaintId: c.id,
        fromStatus: c.status,
        toStatus: to,
        changedById: t.userId,
        reason,
      },
    });
    await writeAudit(tx, {
      societyId: t.societyId,
      actorId: t.userId,
      action: `COMPLAINT_${to}`,
      entityType: 'Complaint',
      entityId: c.id,
      before: { status: c.status },
      after: { status: to, ...(reason ? { reason } : {}) },
      meta,
    });

    const recipients = new Set<string>();
    recipients.add(c.resident.user.id);
    if (c.assignee && ([S.REOPENED, S.ON_HOLD] as ComplaintStatus[]).includes(to))
      recipients.add(c.assignee.user.id);
    if (
      ([S.RESOLVED, S.CLOSED, S.REOPENED, S.ON_HOLD] as ComplaintStatus[]).includes(to) &&
      !isAdmin(t)
    ) {
      for (const a of await this.adminUserIds(tx)) recipients.add(a);
    }
    recipients.delete(t.userId);
    await NotificationsService.create(
      tx,
      [...recipients].map((userId) =>
        this.note(
          c,
          userId,
          'COMPLAINT_STATUS',
          `Complaint ${c.complaintNumber}`,
          `Status: ${COMPLAINT_STATUS_LABEL[to]}`,
          `STATUS:${history.id}`,
        ),
      ),
    );
    return { id: c.id, status: to };
  }

  private rejectTransition(
    check: Extract<TransitionCheck, { ok: false }>,
    from: ComplaintStatus,
    to: ComplaintStatus,
  ): never {
    if (check.reason === 'INVALID_TRANSITION') {
      throw new ConflictException({
        code: 'INVALID_TRANSITION',
        message: `A complaint that is "${COMPLAINT_STATUS_LABEL[from]}" cannot be changed to "${COMPLAINT_STATUS_LABEL[to]}".`,
      });
    }
    if (check.reason === 'REASON_REQUIRED') {
      throw new BadRequestException({ code: 'REASON_REQUIRED', message: 'Please give a reason.' });
    }
    throw new ForbiddenException({
      code: 'FORBIDDEN',
      message: 'You do not have permission to make that change.',
    });
  }

  private raceLost(): never {
    throw new ConflictException({
      code: 'CONFLICT',
      message: 'This complaint was just changed by someone else. Please refresh and try again.',
    });
  }

  private async loadVisible(tx: Tx, t: TenantContext, id: string): Promise<ComplaintRow> {
    const c = await tx.complaint.findFirst({
      where: { AND: [{ id }, scopeFor(t)] },
      include: listInclude,
    });
    if (!c) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Complaint not found' });
    return c;
  }

  private async adminUserIds(tx: Tx, exclude?: string): Promise<string[]> {
    const rows = await tx.membership.findMany({
      where: { role: 'SOCIETY_ADMIN', status: 'ACTIVE' },
      select: { userId: true },
    });
    return rows.map((r) => r.userId).filter((u) => u !== exclude);
  }

  private note(
    c: { id: string; societyId: string },
    userId: string,
    type: string,
    title: string,
    message: string,
    event: string,
  ): NewNotification {
    return {
      societyId: c.societyId,
      userId,
      type,
      title,
      message,
      referenceType: 'Complaint',
      referenceId: c.id,
      dedupeKey: `${type}:${c.id}:${event}`,
    };
  }

  private actorLabel(
    viewer: TenantContext,
    userId: string | null,
    who: Map<string, { role: string; user: { name: string | null } }>,
  ): string {
    if (!userId) return 'System';
    if (userId === viewer.userId) return 'You';
    const p = who.get(userId);
    if (isResidentRole(viewer))
      return p?.role === MembershipRole.RESIDENT ? 'Resident' : 'Society office'; // never expose staff identities
    const name = p?.user.name ?? 'Unknown';
    return p?.role === MembershipRole.RESIDENT
      ? `${name} (resident)`
      : `${name} (${p?.role === MembershipRole.SOCIETY_ADMIN ? 'admin' : 'staff'})`;
  }

  private presentResident(t: TenantContext, c: ComplaintRow) {
    if (isResidentRole(t)) return null; // they know who they are
    return {
      name: c.resident.user.name,
      flat: c.flat ? `${c.flat.building.name} ${c.flat.flatNumber}` : null,
      ...(isAdmin(t) ? { mobile: c.resident.user.mobile } : {}), // staff get name and flat, not the number
    };
  }

  private presentListItem(t: TenantContext, c: ComplaintRow) {
    const overdue = !!c.dueAt && c.dueAt.getTime() < Date.now() && OPEN_STATUSES.includes(c.status);
    return {
      id: c.id,
      complaint_number: c.complaintNumber,
      title: c.title,
      category: c.category,
      status: c.status,
      priority: c.priority,
      created_at: c.createdAt,
      due_at: c.dueAt,
      is_overdue: overdue,
      ...(isResidentRole(t)
        ? {}
        : {
            resident: this.presentResident(t, c),
            assignee: c.assignee
              ? { membership_id: c.assignee.id, name: c.assignee.user.name }
              : null,
          }),
    };
  }

  /** What this caller may do right now. The server decides; the UI only mirrors it. */
  private allowedActions(t: TenantContext, c: ComplaintRow, reopenDeadline: Date | null) {
    const isOwner = c.residentMembershipId === t.membershipId;
    const isAssignee = c.assignee?.id === t.membershipId;
    const ctx = { role: t.role, isOwner, isAssignee, reason: 'x' };
    const finished = c.status === S.CLOSED || c.status === S.REJECTED;
    return {
      transitions: COMPLAINT_TRANSITIONS.filter(
        (x) =>
          x.from === c.status && !DEDICATED.includes(x.to) && checkTransition(x.from, x.to, ctx).ok,
      ).map((x) => ({
        to: x.to,
        label: COMPLAINT_STATUS_LABEL[x.to],
        requires_reason: !!x.requiresReason,
      })),
      can_assign: isAdmin(t) && (c.status === S.UNDER_REVIEW || c.status === S.ASSIGNED),
      can_set_priority: isAdmin(t) && !finished,
      can_comment: c.status !== S.CLOSED,
      can_comment_internal: !isResidentRole(t),
      can_add_attachments: !finished,
      can_confirm: isOwner && c.status === S.RESOLVED,
      can_reopen:
        isOwner &&
        c.status === S.RESOLVED &&
        (!reopenDeadline || reopenDeadline.getTime() >= Date.now()),
      can_give_feedback: isOwner && c.status === S.CLOSED && c.feedbackRating === null,
    };
  }
}
