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
  MembershipRole,
  PARKING_ASSIGNABLE_ROLES,
  PARKING_CATEGORY_LABEL,
  PARKING_STATUS_LABEL,
  PARKING_TABS,
  PARKING_TRANSITIONS,
  ParkingReportStatus,
  checkParkingTransition,
  isPlausibleRegistration,
  normalizeRegistration,
  type ParkingTransitionCheck,
} from '@amigo/shared';
import { writeAudit } from '../audit/audit';
import { AttachmentsService } from '../complaints/attachments.service';
import { clampLimit, decodeCursor, Page, toPage } from '../common/page';
import type { RequestMeta, TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import { NotificationsService, type NewNotification } from '../notifications/notifications.service';
import { RateLimiterService } from '../rate-limit/rate-limiter.service';
import type {
  AddReportCommentDto,
  CreateParkingReportDto,
  ListParkingReportsQuery,
} from './parking.dto';
import { parkingScopeFor } from './scope';

const S = ParkingReportStatus;
const OPEN: ParkingReportStatus[] = [...PARKING_TABS.OPEN];
/** Handled by the dedicated assign endpoint because it carries who. */
const DEDICATED: ParkingReportStatus[] = [S.ASSIGNED];

const include = {
  reporter: {
    select: {
      id: true,
      user: { select: { id: true, name: true, mobile: true } },
      flat: { select: { flatNumber: true, building: { select: { name: true } } } },
    },
  },
  assignee: { select: { id: true, user: { select: { id: true, name: true } } } },
  vehicle: {
    select: {
      id: true,
      registrationNumber: true,
      vehicleType: true,
      owner: { select: { user: { select: { name: true } } } },
      flat: { select: { flatNumber: true, building: { select: { name: true } } } },
      slot: { select: { slotNumber: true, building: { select: { name: true } } } },
    },
  },
} satisfies Prisma.ParkingReportInclude;
type ReportRow = Prisma.ParkingReportGetPayload<{ include: typeof include }>;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const isAdmin = (t: TenantContext) => t.role === MembershipRole.SOCIETY_ADMIN;
const isResident = (t: TenantContext) => t.role === MembershipRole.RESIDENT;
const pad = (n: number) => `PRK-${String(n).padStart(6, '0')}`;
const flat = (f: { flatNumber: string; building: { name: string } } | null | undefined) =>
  f ? `${f.building.name} ${f.flatNumber}` : null;
const forbidden = () =>
  new ForbiddenException({ code: 'FORBIDDEN', message: 'You do not have permission to do that.' });

@Injectable()
export class ParkingReportsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly attachments: AttachmentsService,
    private readonly limiter: RateLimiterService,
  ) {}

  // ───────────────────────── create ─────────────────────────

  async create(
    t: TenantContext,
    dto: CreateParkingReportDto,
    meta: RequestMeta,
    idempotencyKey?: string,
  ) {
    if (!isResident(t) && !isAdmin(t)) throw forbidden();
    await this.limiter.hit('parking_report:user', t.userId, 20, 3600);
    const requestHash = sha256(JSON.stringify(dto));

    let plate: string | null = null;
    if (dto.vehicle_registration?.trim()) {
      plate = normalizeRegistration(dto.vehicle_registration);
      if (!isPlausibleRegistration(plate)) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message:
            'That does not look like a vehicle registration number (for example MH12AB1234).',
        });
      }
    }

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
          return prior.responseBody;
        }
      }

      // A typed plate is matched to a registered vehicle so staff can reach the owner. The reporter is not told.
      const vehicle = plate
        ? await tx.vehicle.findUnique({
            where: {
              societyId_registrationNumber: { societyId: t.societyId, registrationNumber: plate },
            },
            select: { id: true, status: true },
          })
        : null;

      const society = await tx.society.update({
        where: { id: t.societyId },
        data: { parkingSeq: { increment: 1 } },
        select: { parkingSeq: true },
      });
      const report = await tx.parkingReport.create({
        data: {
          societyId: t.societyId,
          reportNumber: pad(society.parkingSeq),
          reporterMembershipId: t.membershipId,
          category: dto.category,
          location: dto.location.trim(),
          description: dto.description.trim(),
          vehicleRegistration: plate,
          vehicleId: vehicle?.status === 'ACTIVE' ? vehicle.id : null,
          contactPreference: dto.contact_preference ?? 'IN_APP',
        },
      });
      const history = await tx.parkingReportHistory.create({
        data: {
          societyId: t.societyId,
          reportId: report.id,
          toStatus: S.SUBMITTED,
          changedById: t.userId,
        },
      });
      if (dto.attachment_ids?.length) {
        await this.attachments.claim(tx, t, dto.attachment_ids, { parkingReportId: report.id });
      }
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'PARKING_REPORT_CREATED',
        entityType: 'ParkingReport',
        entityId: report.id,
        after: { number: report.reportNumber, category: report.category },
        meta,
      });
      await NotificationsService.create(
        tx,
        (await this.adminUserIds(tx, t.userId)).map((userId) =>
          this.note(
            report,
            userId,
            'PARKING_CREATED',
            'New parking report',
            `${report.reportNumber} was submitted`,
            `CREATED:${history.id}`,
          ),
        ),
      );

      const body = {
        id: report.id,
        report_number: report.reportNumber,
        status: report.status,
        created_at: report.createdAt,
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

  async list(t: TenantContext, q: ListParkingReportsQuery) {
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    const and: Prisma.ParkingReportWhereInput[] = [parkingScopeFor(t)];
    if (q.tab)
      and.push({
        status: { in: [...PARKING_TABS[q.tab.toUpperCase() as keyof typeof PARKING_TABS]] },
      });
    if (q.status) and.push({ status: q.status });
    if (q.category) and.push({ category: q.category });
    if (q.unassigned) and.push({ assigneeMembershipId: null });
    if (q.assignee_membership_id) and.push({ assigneeMembershipId: q.assignee_membership_id });
    if (q.q?.trim()) {
      const term = q.q.trim();
      and.push({
        OR: [
          { reportNumber: { contains: term, mode: 'insensitive' } },
          { location: { contains: term, mode: 'insensitive' } },
          { vehicleRegistration: { contains: normalizeRegistration(term) } },
        ],
      });
    }
    const rows = await this.db.inSociety(t, (tx) =>
      tx.parkingReport.findMany({
        where: { AND: and },
        include,
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      }),
    );
    const page = toPage(rows, limit);
    return new Page(
      page.items.map((r) => this.presentListItem(t, r)),
      page.nextCursor,
    );
  }

  async get(t: TenantContext, id: string) {
    return this.db.inSociety(t, async (tx) => {
      const r = await this.loadVisible(tx, t, id);
      const comments = await tx.parkingReportComment.findMany({
        where: { reportId: r.id, ...(isResident(t) ? { visibility: 'RESIDENT_VISIBLE' } : {}) }, // filtered in the query itself
        orderBy: { id: 'asc' },
      });
      const attachments = await tx.attachment.findMany({
        where: { parkingReportId: r.id },
        orderBy: { id: 'asc' },
      });
      const history = await tx.parkingReportHistory.findMany({
        where: { reportId: r.id },
        orderBy: { id: 'asc' },
      });

      const actorIds = [
        ...new Set([
          ...comments.map((c) => c.authorId),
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

      return {
        ...this.presentListItem(t, r),
        description: r.description,
        contact_preference: r.contactPreference,
        // Findings are the investigation's conclusion; the reporter is entitled to the outcome once it is resolved.
        findings: r.findings,
        resolved_at: r.resolvedAt,
        closed_at: r.closedAt,
        vehicle_details: this.presentVehicle(t, r),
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
        allowed: this.allowedActions(t, r),
      };
    });
  }

  async history(t: TenantContext, id: string) {
    return (await this.get(t, id)).history;
  }

  /** Staff who can investigate. Names only. */
  assignees(t: TenantContext) {
    return this.db.inSociety(t, async (tx) => {
      const rows = await tx.membership.findMany({
        where: { status: 'ACTIVE', role: { in: [...PARKING_ASSIGNABLE_ROLES] } },
        select: { id: true, role: true, user: { select: { name: true } } },
        orderBy: { id: 'asc' },
      });
      return rows.map((m) => ({ membership_id: m.id, name: m.user.name, role: m.role }));
    });
  }

  async stats(t: TenantContext) {
    return this.db.inSociety(t, async (tx) => {
      const groups = await tx.parkingReport.groupBy({ by: ['status'], _count: { _all: true } });
      const by = Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
      const unassigned = await tx.parkingReport.count({
        where: { assigneeMembershipId: null, status: { in: [S.SUBMITTED, S.UNDER_REVIEW] } },
      });
      const open = OPEN.reduce((n, s) => n + (by[s] ?? 0), 0);
      // Open reports of each kind, so the office sees disputes and no-parking cases at a glance.
      const kinds = await tx.parkingReport.groupBy({
        by: ['category'],
        where: { status: { in: [...OPEN] } },
        _count: { _all: true },
      });
      const open_by_category = Object.fromEntries(kinds.map((g) => [g.category, g._count._all]));
      return { open, unassigned, by_status: by, open_by_category };
    });
  }

  // ───────────────────────── comments & evidence ─────────────────────────

  async addComment(t: TenantContext, id: string, dto: AddReportCommentDto) {
    return this.db.inSociety(t, async (tx) => {
      const r = await this.loadVisible(tx, t, id);
      if (r.status === S.CLOSED || r.status === S.REJECTED) {
        throw new ConflictException({
          code: 'REPORT_CLOSED',
          message: 'This report is closed. Please raise a new one.',
        });
      }
      const visibility = dto.visibility ?? 'RESIDENT_VISIBLE';
      if (visibility === 'ADMIN_INTERNAL' && isResident(t)) throw forbidden();
      const comment = await tx.parkingReportComment.create({
        data: {
          societyId: t.societyId,
          reportId: r.id,
          authorId: t.userId,
          body: dto.body.trim(),
          visibility,
        },
      });

      // Internal notes never reach the reporter.
      const recipients = new Set<string>();
      if (visibility === 'RESIDENT_VISIBLE') recipients.add(r.reporter.user.id);
      if (r.assignee) recipients.add(r.assignee.user.id);
      if (!isResident(t) || visibility === 'RESIDENT_VISIBLE')
        for (const a of await this.adminUserIds(tx)) recipients.add(a);
      recipients.delete(t.userId);
      await NotificationsService.create(
        tx,
        [...recipients].map((userId) =>
          this.note(
            r,
            userId,
            'PARKING_COMMENT',
            `Parking report ${r.reportNumber}`,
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
      const r = await this.loadVisible(tx, t, id);
      if (r.status === S.CLOSED || r.status === S.REJECTED) {
        throw new ConflictException({ code: 'REPORT_CLOSED', message: 'This report is closed.' });
      }
      await this.attachments.claim(tx, t, ids, { parkingReportId: r.id });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'PARKING_ATTACHMENTS_ADDED',
        entityType: 'ParkingReport',
        entityId: r.id,
        after: { count: ids.length },
        meta,
      });
      return { added: ids.length };
    });
  }

  // ───────────────────────── lifecycle ─────────────────────────

  /** Admin gives (UNDER_REVIEW -> ASSIGNED) or changes (ASSIGNED -> ASSIGNED) the investigator. */
  async assign(t: TenantContext, id: string, assigneeMembershipId: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const r = await this.loadVisible(tx, t, id);
      if (r.status !== S.UNDER_REVIEW && r.status !== S.ASSIGNED) {
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message:
            'A report can be assigned only while it is under review, or reassigned while assigned.',
        });
      }
      const target = await tx.membership.findFirst({
        where: {
          id: assigneeMembershipId,
          status: 'ACTIVE',
          role: { in: [...PARKING_ASSIGNABLE_ROLES] },
        },
        select: { id: true, userId: true },
      });
      if (!target) {
        throw new BadRequestException({
          code: 'INVALID_REFERENCE',
          message: 'That person cannot be assigned parking reports in this society.',
        });
      }
      if (r.assignee?.id === target.id && r.status === S.ASSIGNED) {
        return { id: r.id, status: r.status, assignee_membership_id: target.id };
      }
      const claimed = await tx.parkingReport.updateMany({
        where: { id: r.id, status: r.status },
        data: { status: S.ASSIGNED, assigneeMembershipId: target.id },
      });
      if (claimed.count !== 1) this.raceLost();

      const reassigned = r.status === S.ASSIGNED;
      const history = await tx.parkingReportHistory.create({
        data: {
          societyId: t.societyId,
          reportId: r.id,
          fromStatus: r.status,
          toStatus: S.ASSIGNED,
          changedById: t.userId,
          reason: reassigned ? 'Reassigned' : null,
        },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: reassigned ? 'PARKING_REPORT_REASSIGNED' : 'PARKING_REPORT_ASSIGNED',
        entityType: 'ParkingReport',
        entityId: r.id,
        before: { status: r.status, assignee_membership_id: r.assignee?.id ?? null },
        after: { status: S.ASSIGNED, assignee_membership_id: target.id },
        meta,
      });

      const notes: NewNotification[] = [
        this.note(
          r,
          target.userId,
          'PARKING_ASSIGNED',
          `Parking report ${r.reportNumber}`,
          'A parking report was assigned to you',
          `ASSIGNED:${history.id}`,
        ),
      ];
      if (!reassigned) {
        notes.push(
          this.note(
            r,
            r.reporter.user.id,
            'PARKING_STATUS',
            `Parking report ${r.reportNumber}`,
            `Status: ${PARKING_STATUS_LABEL.ASSIGNED}`,
            `STATUS:${history.id}`,
          ),
        );
      }
      if (r.assignee && r.assignee.user.id !== target.userId) {
        notes.push(
          this.note(
            r,
            r.assignee.user.id,
            'PARKING_UNASSIGNED',
            `Parking report ${r.reportNumber}`,
            'A report was reassigned to someone else',
            `UNASSIGNED:${history.id}`,
          ),
        );
      }
      await NotificationsService.create(
        tx,
        notes.filter((n) => n.userId !== t.userId),
      );
      return { id: r.id, status: S.ASSIGNED, assignee_membership_id: target.id };
    });
  }

  async changeStatus(
    t: TenantContext,
    id: string,
    to: ParkingReportStatus,
    reason: string | undefined,
    meta: RequestMeta,
  ) {
    if (DEDICATED.includes(to)) {
      throw new BadRequestException({
        code: 'USE_DEDICATED_ENDPOINT',
        message: 'Use the assign action to assign a report.',
      });
    }
    return this.db.inSociety(t, async (tx) => {
      const r = await this.loadVisible(tx, t, id);
      const check = checkParkingTransition(r.status, to, {
        role: t.role,
        isOwner: r.reporterMembershipId === t.membershipId,
        isAssignee: r.assignee?.id === t.membershipId,
        reason,
      });
      if (!check.ok) this.rejectTransition(check, r.status, to);

      const cleaned = reason?.trim() || null;
      const data: Prisma.ParkingReportUpdateManyMutationInput = { status: to };
      if (r.status === S.IN_PROGRESS && to === S.RESOLVED) {
        data.findings = cleaned;
        data.resolvedAt = new Date();
      }
      if (to === S.CLOSED) data.closedAt = new Date();
      if (r.status === S.RESOLVED && to === S.IN_PROGRESS) {
        data.resolvedAt = null; // sent back: the earlier outcome no longer stands
        data.findings = null;
      }
      const claimed = await tx.parkingReport.updateMany({
        where: { id: r.id, status: r.status },
        data,
      });
      if (claimed.count !== 1) this.raceLost();

      const history = await tx.parkingReportHistory.create({
        data: {
          societyId: t.societyId,
          reportId: r.id,
          fromStatus: r.status,
          toStatus: to,
          changedById: t.userId,
          reason: cleaned,
        },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: `PARKING_REPORT_${to}`,
        entityType: 'ParkingReport',
        entityId: r.id,
        before: { status: r.status },
        after: { status: to, ...(cleaned ? { reason: cleaned } : {}) },
        meta,
      });

      const recipients = new Set<string>([r.reporter.user.id]);
      if (r.assignee && to === S.IN_PROGRESS && r.status === S.RESOLVED)
        recipients.add(r.assignee.user.id);
      if (([S.RESOLVED, S.CLOSED] as ParkingReportStatus[]).includes(to) && !isAdmin(t)) {
        for (const a of await this.adminUserIds(tx)) recipients.add(a);
      }
      if (to === S.IN_PROGRESS && r.status === S.ASSIGNED) {
        for (const a of await this.adminUserIds(tx)) recipients.add(a);
      }
      recipients.delete(t.userId);
      await NotificationsService.create(
        tx,
        [...recipients].map((userId) =>
          this.note(
            r,
            userId,
            'PARKING_STATUS',
            `Parking report ${r.reportNumber}`,
            `Status: ${PARKING_STATUS_LABEL[to]}`,
            `STATUS:${history.id}`,
          ),
        ),
      );
      return { id: r.id, status: to };
    });
  }

  // ───────────────────────── internals ─────────────────────────

  private rejectTransition(
    check: Extract<ParkingTransitionCheck, { ok: false }>,
    from: ParkingReportStatus,
    to: ParkingReportStatus,
  ): never {
    if (check.reason === 'INVALID_TRANSITION') {
      throw new ConflictException({
        code: 'INVALID_TRANSITION',
        message: `A report that is "${PARKING_STATUS_LABEL[from]}" cannot be changed to "${PARKING_STATUS_LABEL[to]}".`,
      });
    }
    if (check.reason === 'REASON_REQUIRED') {
      throw new BadRequestException({
        code: 'REASON_REQUIRED',
        message: from === S.IN_PROGRESS ? 'Please record your findings.' : 'Please give a reason.',
      });
    }
    throw new ForbiddenException({
      code: 'FORBIDDEN',
      message: 'You do not have permission to make that change.',
    });
  }

  private raceLost(): never {
    throw new ConflictException({
      code: 'CONFLICT',
      message: 'This report was just changed by someone else. Please refresh and try again.',
    });
  }

  private async loadVisible(tx: Tx, t: TenantContext, id: string): Promise<ReportRow> {
    const r = await tx.parkingReport.findFirst({
      where: { AND: [{ id }, parkingScopeFor(t)] },
      include,
    });
    if (!r) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Parking report not found' });
    return r;
  }

  private async adminUserIds(tx: Tx, exclude?: string): Promise<string[]> {
    const rows = await tx.membership.findMany({
      where: { role: 'SOCIETY_ADMIN', status: 'ACTIVE' },
      select: { userId: true },
    });
    return rows.map((r) => r.userId).filter((u) => u !== exclude);
  }

  private note(
    r: { id: string; societyId: string },
    userId: string,
    type: string,
    title: string,
    message: string,
    event: string,
  ): NewNotification {
    return {
      societyId: r.societyId,
      userId,
      type,
      title,
      message,
      referenceType: 'ParkingReport',
      referenceId: r.id,
      dedupeKey: `${type}:${r.id}:${event}`,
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
    if (isResident(viewer))
      return p?.role === MembershipRole.RESIDENT ? 'Resident' : 'Society office'; // never expose staff identities
    if (viewer.role === MembershipRole.SECURITY) {
      return p?.role === MembershipRole.RESIDENT
        ? 'Resident'
        : `${p?.user.name ?? 'Unknown'} (staff)`;
    }
    const name = p?.user.name ?? 'Unknown';
    return p?.role === MembershipRole.RESIDENT
      ? `${name} (resident)`
      : `${name} (${p?.role === MembershipRole.SOCIETY_ADMIN ? 'admin' : 'security'})`;
  }

  /** The reporter's identity is shown to the office; security gets the flat only (enough to knock, no personal data). */
  private presentReporter(t: TenantContext, r: ReportRow) {
    if (isResident(t)) return null;
    return {
      flat: flat(r.reporter.flat),
      ...(isAdmin(t) ? { name: r.reporter.user.name, mobile: r.reporter.user.mobile } : {}),
    };
  }

  /** What the system knows about the vehicle involved. Residents only ever see the plate they typed. */
  private presentVehicle(t: TenantContext, r: ReportRow) {
    if (isResident(t) || !r.vehicle) return null;
    return {
      id: r.vehicle.id,
      registration_number: r.vehicle.registrationNumber,
      vehicle_type: r.vehicle.vehicleType,
      flat: flat(r.vehicle.flat),
      slot: r.vehicle.slot ? `${r.vehicle.slot.building.name} ${r.vehicle.slot.slotNumber}` : null,
      ...(isAdmin(t) ? { owner_name: r.vehicle.owner.user.name } : {}),
    };
  }

  private presentListItem(t: TenantContext, r: ReportRow) {
    return {
      id: r.id,
      report_number: r.reportNumber,
      category: r.category,
      category_label: PARKING_CATEGORY_LABEL[r.category],
      location: r.location,
      vehicle_registration: r.vehicle?.registrationNumber ?? r.vehicleRegistration,
      status: r.status,
      created_at: r.createdAt,
      ...(isResident(t)
        ? { assignee: r.assignee ? { name: 'Security team' } : null }
        : {
            reporter: this.presentReporter(t, r),
            assignee: r.assignee
              ? { membership_id: r.assignee.id, name: r.assignee.user.name }
              : null,
          }),
    };
  }

  /** What this caller may do right now. The server decides; the UI only mirrors it. */
  private allowedActions(t: TenantContext, r: ReportRow) {
    const isOwner = r.reporterMembershipId === t.membershipId;
    const isAssignee = r.assignee?.id === t.membershipId;
    const ctx = { role: t.role, isOwner, isAssignee, reason: 'x' };
    const finished = r.status === S.CLOSED || r.status === S.REJECTED;
    return {
      transitions: PARKING_TRANSITIONS.filter(
        (x) =>
          x.from === r.status &&
          !DEDICATED.includes(x.to) &&
          checkParkingTransition(x.from, x.to, ctx).ok,
      ).map((x) => ({
        to: x.to,
        label: PARKING_STATUS_LABEL[x.to],
        requires_reason: !!x.requiresReason,
      })),
      can_assign: isAdmin(t) && (r.status === S.UNDER_REVIEW || r.status === S.ASSIGNED),
      can_comment: !finished,
      can_comment_internal: !isResident(t),
      can_add_attachments: !finished,
    };
  }
}
