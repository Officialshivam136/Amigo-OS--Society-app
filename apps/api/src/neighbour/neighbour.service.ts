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
  Confidentiality,
  NEIGHBOUR_CATEGORY_LABEL,
  NEIGHBOUR_STATUS_LABEL,
  NEIGHBOUR_TABS,
  NEIGHBOUR_TRANSITIONS,
  NeighbourCaseStatus,
  checkNeighbourTransition,
  type NeighbourTransitionCheck,
} from '@amigo/shared';
import { writeAudit } from '../audit/audit';
import { AttachmentsService } from '../complaints/attachments.service';
import { clampLimit, decodeCursor, Page, toPage } from '../common/page';
import type { RequestMeta, TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import { NotificationsService, type NewNotification } from '../notifications/notifications.service';
import { RateLimiterService } from '../rate-limit/rate-limiter.service';
import type {
  AddNeighbourCommentDto,
  CreateNeighbourCaseDto,
  ListNeighbourCasesQuery,
} from './neighbour.dto';
import { neighbourScope, resolveActor, type CaseActor } from './scope';

const S = NeighbourCaseStatus;
/** Handled by dedicated endpoints because they carry extra input or rules. */
const DEDICATED: NeighbourCaseStatus[] = [S.ASSIGNED, S.RESOLVED];
const REASSIGNABLE: NeighbourCaseStatus[] = [S.ASSIGNED, S.IN_MEDIATION, S.AWAITING_INFO];

const include = {
  reporter: {
    select: {
      id: true,
      userId: true,
      user: { select: { name: true } },
      flat: { select: { flatNumber: true, building: { select: { name: true } } } },
    },
  },
  assignee: { select: { id: true, userId: true, user: { select: { name: true } } } },
  subjectFlat: { select: { flatNumber: true, building: { select: { name: true } } } },
} satisfies Prisma.NeighbourCaseInclude;
type CaseRow = Prisma.NeighbourCaseGetPayload<{ include: typeof include }>;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const pad = (n: number) => `NBR-${String(n).padStart(6, '0')}`;
const flatLabel = (f: { flatNumber: string; building: { name: string } } | null | undefined) =>
  f ? `${f.building.name} ${f.flatNumber}` : null;
const forbidden = (message = 'You do not have permission to do that.') =>
  new ForbiddenException({ code: 'FORBIDDEN', message });

@Injectable()
export class NeighbourService {
  constructor(
    private readonly db: DatabaseService,
    private readonly attachments: AttachmentsService,
    private readonly limiter: RateLimiterService,
  ) {}

  // ───────────────────────── who am I here ─────────────────────────

  async access(t: TenantContext) {
    const actor = await this.db.inSociety(t, (tx) => resolveActor(tx, t));
    return { is_handler: actor.kind === 'HANDLER', can_submit: actor.kind === 'REPORTER' };
  }

  /** Flats a resident can pick as "the flat this is about". Labels only: no names, no occupancy. */
  flatOptions(t: TenantContext, q: string) {
    return this.db.inSociety(t, async (tx) => {
      const term = q.trim();
      const rows = await tx.flat.findMany({
        where: {
          status: 'ACTIVE',
          OR: [
            { flatNumber: { contains: term, mode: 'insensitive' } },
            { building: { name: { contains: term, mode: 'insensitive' } } },
          ],
        },
        select: { id: true, flatNumber: true, building: { select: { name: true } } },
        orderBy: [{ building: { name: 'asc' } }, { flatNumber: 'asc' }],
        take: 20,
      });
      return rows.map((f) => ({ id: f.id, label: flatLabel(f) }));
    });
  }

  // ───────────────────────── create ─────────────────────────

  async create(
    t: TenantContext,
    dto: CreateNeighbourCaseDto,
    meta: RequestMeta,
    idempotencyKey?: string,
  ) {
    await this.limiter.hit('neighbour_create:user', t.userId, 5, 86_400);
    const requestHash = sha256(JSON.stringify(dto));

    return this.db.inSociety(t, async (tx) => {
      if ((await resolveActor(tx, t)).kind !== 'REPORTER') throw forbidden();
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
          return prior.responseBody;
        }
      }

      if (dto.subject_flat_id) {
        const flat = await tx.flat.findFirst({
          where: { id: dto.subject_flat_id, status: 'ACTIVE' },
          select: { id: true },
        });
        if (!flat) {
          throw new BadRequestException({
            code: 'INVALID_REFERENCE',
            message: 'That flat does not exist in this society.',
          });
        }
        const me = await tx.membership.findUniqueOrThrow({
          where: { id: t.membershipId },
          select: { flatId: true },
        });
        if (me.flatId === flat.id) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'That is your own flat. Choose the neighbour’s flat, or leave it empty.',
          });
        }
      }

      const society = await tx.society.update({
        where: { id: t.societyId },
        data: { neighbourSeq: { increment: 1 } },
        select: { neighbourSeq: true },
      });
      const c = await tx.neighbourCase.create({
        data: {
          societyId: t.societyId,
          caseNumber: pad(society.neighbourSeq),
          reporterMembershipId: t.membershipId,
          category: dto.category,
          subjectFlatId: dto.subject_flat_id ?? null,
          locationNote: dto.location_note?.trim() || null,
          description: dto.description.trim(),
          confidentiality: dto.confidentiality ?? Confidentiality.CONFIDENTIAL,
        },
      });
      const history = await tx.neighbourCaseHistory.create({
        data: {
          societyId: t.societyId,
          caseId: c.id,
          toStatus: S.SUBMITTED,
          changedById: t.userId,
        },
      });
      if (dto.attachment_ids?.length) {
        await this.attachments.claim(tx, t, dto.attachment_ids, { neighbourCaseId: c.id });
      }
      // The audit trail keeps ids and numbers only: never the category, text or flat.
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'NEIGHBOUR_CASE_CREATED',
        entityType: 'NeighbourCase',
        entityId: c.id,
        after: { number: c.caseNumber },
        meta,
      });
      await NotificationsService.create(
        tx,
        (await this.handlerUserIds(tx, c.subjectFlatId)).map((userId) =>
          this.note(
            c,
            userId,
            'NEIGHBOUR_CREATED',
            'A new private case was received',
            `CREATED:${history.id}`,
          ),
        ),
      );

      const body = {
        id: c.id,
        case_number: c.caseNumber,
        status: c.status,
        confidentiality: c.confidentiality,
        created_at: c.createdAt,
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

  async list(t: TenantContext, q: ListNeighbourCasesQuery) {
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    const rows = await this.db.inSociety(t, async (tx) => {
      const actor = await resolveActor(tx, t);
      if (actor.kind === 'NONE') throw forbidden('You are not authorised to handle private cases.');
      const and: Prisma.NeighbourCaseWhereInput[] = [neighbourScope(t, actor)];
      if (q.tab)
        and.push({
          status: { in: [...NEIGHBOUR_TABS[q.tab.toUpperCase() as keyof typeof NEIGHBOUR_TABS]] },
        });
      if (q.status) and.push({ status: q.status });
      if (q.q?.trim()) and.push({ caseNumber: { contains: q.q.trim(), mode: 'insensitive' } });
      if (actor.kind === 'HANDLER') {
        if (q.unassigned) and.push({ assigneeMembershipId: null });
        if (q.mine) and.push({ assigneeMembershipId: t.membershipId });
      }
      await this.log(tx, t, null, 'LIST', actor);
      const found = await tx.neighbourCase.findMany({
        where: { AND: and },
        include,
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      });
      return { found, actor };
    });
    const page = toPage(rows.found, limit);
    return new Page(
      page.items.map((c) => this.presentListItem(t, rows.actor, c)),
      page.nextCursor,
    );
  }

  async get(t: TenantContext, id: string) {
    return this.db.inSociety(t, async (tx) => {
      const { c, actor } = await this.loadVisible(tx, t, id);
      await this.log(tx, t, c.id, 'VIEW_CASE', actor);

      const comments = await tx.neighbourCaseComment.findMany({
        where: {
          caseId: c.id,
          ...(actor.kind === 'REPORTER' ? { visibility: 'RESIDENT_VISIBLE' } : {}), // filtered in the query itself
        },
        orderBy: { id: 'asc' },
      });
      const attachments = await tx.attachment.findMany({
        where: { neighbourCaseId: c.id },
        orderBy: { id: 'asc' },
      });
      const history = await tx.neighbourCaseHistory.findMany({
        where: { caseId: c.id },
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
            select: { userId: true, user: { select: { name: true } } },
          })
        : [];
      const names = new Map(people.map((p) => [p.userId, p.user.name]));
      const label = (userId: string | null) => this.actorLabel(t, actor, c, userId, names);

      return {
        ...this.presentListItem(t, actor, c),
        description: c.description,
        location_note: c.locationNote,
        subject_flat: flatLabel(c.subjectFlat),
        resolution: c.resolution,
        resolved_at: c.resolvedAt,
        closed_at: c.closedAt,
        // Identity is only ever shown to authorised handlers, and never when the reporter chose to be anonymous.
        reporter:
          actor.kind === 'HANDLER' && c.confidentiality === Confidentiality.CONFIDENTIAL
            ? { name: c.reporter.user.name, flat: flatLabel(c.reporter.flat) }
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
        allowed: this.allowedActions(t, actor, c),
      };
    });
  }

  async history(t: TenantContext, id: string) {
    return (await this.get(t, id)).history;
  }

  /** Who opened this case, when, and what they did. For the handlers of the case only. */
  async accessLog(t: TenantContext, id: string) {
    return this.db.inSociety(t, async (tx) => {
      const { c, actor } = await this.loadVisible(tx, t, id);
      if (actor.kind !== 'HANDLER')
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Case not found' });
      await this.log(tx, t, c.id, 'VIEW_ACCESS_LOG', actor);
      const rows = await tx.confidentialAccessLog.findMany({
        where: { caseId: c.id },
        orderBy: { id: 'desc' },
        take: 200,
      });
      const people = await tx.membership.findMany({
        where: { userId: { in: [...new Set(rows.map((r) => r.actorUserId))] } },
        select: { userId: true, user: { select: { name: true } } },
      });
      const names = new Map(people.map((p) => [p.userId, p.user.name]));
      return rows.map((r) => ({
        id: r.id,
        action: r.action,
        // The reporter is a role here, not a name, so an anonymous reporter stays anonymous in the log too.
        who:
          r.actorKind === 'REPORTER'
            ? 'Reporter'
            : r.actorUserId === t.userId
              ? 'You'
              : (names.get(r.actorUserId) ?? 'Unknown'),
        at: r.createdAt,
      }));
    });
  }

  // ───────────────────────── comments & evidence ─────────────────────────

  async addComment(t: TenantContext, id: string, dto: AddNeighbourCommentDto) {
    return this.db.inSociety(t, async (tx) => {
      const { c, actor } = await this.loadVisible(tx, t, id);
      if (c.status === S.CLOSED || c.status === S.REJECTED) {
        throw new ConflictException({ code: 'CASE_CLOSED', message: 'This case is closed.' });
      }
      const visibility = dto.visibility ?? 'RESIDENT_VISIBLE';
      if (visibility === 'ADMIN_INTERNAL' && actor.kind !== 'HANDLER') throw forbidden();
      const comment = await tx.neighbourCaseComment.create({
        data: {
          societyId: t.societyId,
          caseId: c.id,
          authorId: t.userId,
          body: dto.body.trim(),
          visibility,
        },
      });
      await this.log(tx, t, c.id, 'ADD_COMMENT', actor);

      // Answering an information request puts the case back in progress.
      if (actor.kind === 'REPORTER' && c.status === S.AWAITING_INFO) {
        const moved = await tx.neighbourCase.updateMany({
          where: { id: c.id, status: S.AWAITING_INFO },
          data: { status: S.IN_MEDIATION },
        });
        if (moved.count === 1) {
          await tx.neighbourCaseHistory.create({
            data: {
              societyId: t.societyId,
              caseId: c.id,
              fromStatus: S.AWAITING_INFO,
              toStatus: S.IN_MEDIATION,
              changedById: t.userId,
              reason: 'The reporter replied',
            },
          });
        }
      }

      // Mediation notes between handlers never reach the reporter.
      const recipients = new Set<string>();
      if (actor.kind === 'HANDLER') {
        if (visibility === 'RESIDENT_VISIBLE') recipients.add(c.reporter.userId);
        if (c.assignee) recipients.add(c.assignee.userId);
      } else if (c.assignee) {
        recipients.add(c.assignee.userId);
      } else {
        for (const u of await this.handlerUserIds(tx, c.subjectFlatId)) recipients.add(u);
      }
      recipients.delete(t.userId);
      await NotificationsService.create(
        tx,
        [...recipients].map((userId) =>
          this.note(
            c,
            userId,
            'NEIGHBOUR_COMMENT',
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
      const { c, actor } = await this.loadVisible(tx, t, id);
      if (c.status === S.CLOSED || c.status === S.REJECTED) {
        throw new ConflictException({ code: 'CASE_CLOSED', message: 'This case is closed.' });
      }
      await this.attachments.claim(tx, t, ids, { neighbourCaseId: c.id });
      await this.log(tx, t, c.id, 'ADD_ATTACHMENTS', actor);
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'NEIGHBOUR_ATTACHMENTS_ADDED',
        entityType: 'NeighbourCase',
        entityId: c.id,
        after: { count: ids.length },
        meta,
      });
      return { added: ids.length };
    });
  }

  /** Signed link for a file on a case, after the same visibility check as the case itself. Every issue is logged. */
  async attachmentUrl(t: TenantContext, caseId: string, attachmentId: string) {
    const file = await this.db.inSociety(t, async (tx) => {
      const { c, actor } = await this.loadVisible(tx, t, caseId);
      const a = await tx.attachment.findFirst({
        where: { id: attachmentId, neighbourCaseId: c.id },
      });
      if (!a) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Attachment not found' });
      await this.log(tx, t, c.id, 'VIEW_ATTACHMENT', actor);
      return a;
    });
    return this.attachments.signedUrl(file);
  }

  // ───────────────────────── lifecycle ─────────────────────────

  /** A handler takes a case from the intake queue (UNDER_REVIEW -> ASSIGNED), or the mediator hands it to another handler. */
  async assign(t: TenantContext, id: string, assigneeMembershipId: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const { c, actor } = await this.loadVisible(tx, t, id);
      if (actor.kind !== 'HANDLER') throw forbidden();
      const reassign = REASSIGNABLE.includes(c.status);
      if (c.status !== S.UNDER_REVIEW && !reassign) {
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message:
            'A case can be assigned only after it has been reviewed, and not once it is finished.',
        });
      }
      if (reassign && c.assignee?.id !== t.membershipId) throw forbidden();

      const target = await tx.membership.findFirst({
        where: {
          id: assigneeMembershipId,
          status: 'ACTIVE',
          role: 'SOCIETY_ADMIN',
          canHandleConfidential: true,
        },
        select: { id: true, userId: true, flatId: true },
      });
      if (!target) {
        throw new BadRequestException({
          code: 'INVALID_REFERENCE',
          message: 'That person is not an authorised case handler in this society.',
        });
      }
      if (target.flatId && c.subjectFlatId === target.flatId) {
        throw new BadRequestException({
          code: 'CONFLICT_OF_INTEREST',
          message: 'That handler lives in the flat this case is about, so cannot be given it.',
        });
      }
      if (c.assignee?.id === target.id) return { id: c.id, status: c.status };

      const to = c.status === S.UNDER_REVIEW ? S.ASSIGNED : c.status;
      const claimed = await tx.neighbourCase.updateMany({
        where: { id: c.id, status: c.status, assigneeMembershipId: c.assignee?.id ?? null },
        data: { status: to, assigneeMembershipId: target.id },
      });
      if (claimed.count !== 1) this.raceLost();

      const history = await tx.neighbourCaseHistory.create({
        data: {
          societyId: t.societyId,
          caseId: c.id,
          fromStatus: c.status,
          toStatus: to,
          changedById: t.userId,
          reason: reassign ? 'Handed to another case handler' : null,
        },
      });
      await this.log(tx, t, c.id, reassign ? 'REASSIGN' : 'ASSIGN', actor);
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: reassign ? 'NEIGHBOUR_CASE_REASSIGNED' : 'NEIGHBOUR_CASE_ASSIGNED',
        entityType: 'NeighbourCase',
        entityId: c.id,
        before: { status: c.status },
        after: { status: to },
        meta,
      });
      const notes: NewNotification[] = [
        this.note(
          c,
          target.userId,
          'NEIGHBOUR_ASSIGNED',
          'A case was assigned to you',
          `ASSIGNED:${history.id}`,
        ),
      ];
      if (!reassign) {
        notes.push(
          this.note(
            c,
            c.reporter.userId,
            'NEIGHBOUR_STATUS',
            'There is an update on your case',
            `STATUS:${history.id}`,
          ),
        );
      }
      await NotificationsService.create(
        tx,
        notes.filter((n) => n.userId !== t.userId),
      );
      return { id: c.id, status: to };
    });
  }

  async changeStatus(
    t: TenantContext,
    id: string,
    to: NeighbourCaseStatus,
    reason: string | undefined,
    meta: RequestMeta,
  ) {
    if (DEDICATED.includes(to)) {
      throw new BadRequestException({
        code: 'USE_DEDICATED_ENDPOINT',
        message:
          to === S.ASSIGNED
            ? 'Use the assign action.'
            : 'Use the resolve action to record the outcome.',
      });
    }
    return this.db.inSociety(t, (tx) => this.transition(tx, t, id, to, reason, undefined, meta));
  }

  async resolve(t: TenantContext, id: string, resolution: string, meta: RequestMeta) {
    return this.db.inSociety(t, (tx) =>
      this.transition(tx, t, id, S.RESOLVED, resolution, resolution, meta),
    );
  }

  // ───────────────────────── internals ─────────────────────────

  private async transition(
    tx: Tx,
    t: TenantContext,
    id: string,
    to: NeighbourCaseStatus,
    reasonRaw: string | undefined,
    resolution: string | undefined,
    meta: RequestMeta,
  ) {
    const { c, actor } = await this.loadVisible(tx, t, id);
    const check = checkNeighbourTransition(c.status, to, {
      isHandler: actor.kind === 'HANDLER',
      isMediator: c.assignee?.id === t.membershipId,
      isReporter: actor.kind === 'REPORTER',
      reason: reasonRaw,
    });
    if (!check.ok) this.rejectTransition(check, c.status, to);

    const reason = reasonRaw?.trim() || null;
    const data: Prisma.NeighbourCaseUpdateManyMutationInput = { status: to };
    if (to === S.RESOLVED) {
      data.resolution = resolution?.trim() ?? reason;
      data.resolvedAt = new Date();
    }
    if (to === S.CLOSED) data.closedAt = new Date();
    if (c.status === S.RESOLVED && to === S.IN_MEDIATION) {
      data.resolution = null; // sent back: the earlier outcome no longer stands
      data.resolvedAt = null;
    }
    const claimed = await tx.neighbourCase.updateMany({
      where: { id: c.id, status: c.status },
      data,
    });
    if (claimed.count !== 1) this.raceLost();

    const history = await tx.neighbourCaseHistory.create({
      data: {
        societyId: t.societyId,
        caseId: c.id,
        fromStatus: c.status,
        toStatus: to,
        changedById: t.userId,
        reason,
      },
    });
    await this.log(tx, t, c.id, `STATUS_${to}`, actor);
    await writeAudit(tx, {
      societyId: t.societyId,
      actorId: t.userId,
      action: `NEIGHBOUR_CASE_${to}`,
      entityType: 'NeighbourCase',
      entityId: c.id,
      before: { status: c.status },
      after: { status: to }, // the reason stays inside the confidential history, not the general audit log
      meta,
    });

    const recipients = new Set<string>([c.reporter.userId]);
    if (c.assignee && actor.kind === 'REPORTER') recipients.add(c.assignee.userId);
    recipients.delete(t.userId);
    await NotificationsService.create(
      tx,
      [...recipients].map((userId) =>
        this.note(
          c,
          userId,
          'NEIGHBOUR_STATUS',
          'There is an update on your case',
          `STATUS:${history.id}`,
        ),
      ),
    );
    return { id: c.id, status: to };
  }

  private rejectTransition(
    check: Extract<NeighbourTransitionCheck, { ok: false }>,
    from: NeighbourCaseStatus,
    to: NeighbourCaseStatus,
  ): never {
    if (check.reason === 'INVALID_TRANSITION') {
      throw new ConflictException({
        code: 'INVALID_TRANSITION',
        message: `A case that is "${NEIGHBOUR_STATUS_LABEL[from]}" cannot be changed to "${NEIGHBOUR_STATUS_LABEL[to]}".`,
      });
    }
    if (check.reason === 'REASON_REQUIRED') {
      throw new BadRequestException({ code: 'REASON_REQUIRED', message: 'Please give a reason.' });
    }
    throw forbidden('You do not have permission to make that change.');
  }

  private raceLost(): never {
    throw new ConflictException({
      code: 'CONFLICT',
      message: 'This case was just changed by someone else. Please refresh and try again.',
    });
  }

  private async loadVisible(
    tx: Tx,
    t: TenantContext,
    id: string,
  ): Promise<{ c: CaseRow; actor: CaseActor }> {
    const actor = await resolveActor(tx, t);
    const c = await tx.neighbourCase.findFirst({
      where: { AND: [{ id }, neighbourScope(t, actor)] },
      include,
    });
    // Same answer for "does not exist" and "not yours": the existence of a private case is itself private.
    if (!c) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Case not found' });
    return { c, actor };
  }

  /** Append to the access log. Content is never recorded: only who did what to which case. */
  private async log(
    tx: Tx,
    t: TenantContext,
    caseId: string | null,
    action: string,
    actor: CaseActor,
  ) {
    await tx.confidentialAccessLog.create({
      data: {
        societyId: t.societyId,
        caseId,
        actorUserId: t.userId,
        actorKind: actor.kind === 'REPORTER' ? 'REPORTER' : 'HANDLER',
        action,
      },
    });
  }

  /** Authorised handlers, except anyone living in the flat the case is about. */
  private async handlerUserIds(tx: Tx, subjectFlatId: string | null): Promise<string[]> {
    const rows = await tx.membership.findMany({
      where: {
        role: 'SOCIETY_ADMIN',
        status: 'ACTIVE',
        canHandleConfidential: true,
        ...(subjectFlatId ? { OR: [{ flatId: null }, { flatId: { not: subjectFlatId } }] } : {}),
      },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  /** Notifications are written for a lock screen: no category, no text, no names. */
  private note(
    c: { id: string; societyId: string; caseNumber: string },
    userId: string,
    type: string,
    message: string,
    event: string,
  ): NewNotification {
    return {
      societyId: c.societyId,
      userId,
      type,
      title: `Case ${c.caseNumber}`,
      message,
      referenceType: 'NeighbourCase',
      referenceId: c.id,
      dedupeKey: `${type}:${c.id}:${event}`,
    };
  }

  private actorLabel(
    viewer: TenantContext,
    actor: CaseActor,
    c: CaseRow,
    userId: string | null,
    names: Map<string, string | null>,
  ): string {
    if (!userId) return 'System';
    if (userId === viewer.userId) return 'You';
    if (userId === c.reporter.userId) return 'Reporter';
    if (actor.kind === 'REPORTER') return 'Case handler'; // handlers' identities are not shown to the reporter
    return `${names.get(userId) ?? 'Unknown'} (handler)`;
  }

  private presentListItem(t: TenantContext, actor: CaseActor, c: CaseRow) {
    return {
      id: c.id,
      case_number: c.caseNumber,
      category: c.category,
      category_label: NEIGHBOUR_CATEGORY_LABEL[c.category],
      status: c.status,
      confidentiality: c.confidentiality,
      created_at: c.createdAt,
      assignee:
        actor.kind === 'HANDLER'
          ? c.assignee
            ? {
                membership_id: c.assignee.id,
                name: c.assignee.user.name,
                is_me: c.assignee.id === t.membershipId,
              }
            : null
          : c.assignee
            ? { name: 'Case handler' }
            : null,
    };
  }

  /** What this caller may do right now. The server decides; the UI only mirrors it. */
  private allowedActions(t: TenantContext, actor: CaseActor, c: CaseRow) {
    const isMediator = c.assignee?.id === t.membershipId;
    const ctx = {
      isHandler: actor.kind === 'HANDLER',
      isMediator,
      isReporter: actor.kind === 'REPORTER',
      reason: 'x',
    };
    const finished = c.status === S.CLOSED || c.status === S.REJECTED;
    return {
      transitions: NEIGHBOUR_TRANSITIONS.filter(
        (x) =>
          x.from === c.status &&
          !DEDICATED.includes(x.to) &&
          checkNeighbourTransition(x.from, x.to, ctx).ok,
      ).map((x) => ({
        to: x.to,
        label: NEIGHBOUR_STATUS_LABEL[x.to],
        requires_reason: !!x.requiresReason,
      })),
      can_assign:
        actor.kind === 'HANDLER' &&
        (c.status === S.UNDER_REVIEW || (REASSIGNABLE.includes(c.status) && isMediator)),
      can_resolve: checkNeighbourTransition(c.status, S.RESOLVED, ctx).ok,
      can_comment: !finished,
      can_comment_internal: actor.kind === 'HANDLER',
      can_add_attachments: !finished,
      can_view_access_log: actor.kind === 'HANDLER',
    };
  }
}
