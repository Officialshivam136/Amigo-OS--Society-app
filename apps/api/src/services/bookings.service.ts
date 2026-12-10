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
  BOOKING_STAFF_STATUS_LABEL,
  BOOKING_STATUS_LABEL,
  BOOKING_TABS,
  BookingStatus,
  MembershipRole,
  VerificationStatus,
  checkBookingTransition,
  isValidAmountPaise,
  quotationTotalPaise,
  type BookingActor,
  type BookingTransitionCheck,
} from '@amigo/shared';
import { writeAudit } from '../audit/audit';
import { AttachmentsService } from '../complaints/attachments.service';
import { clampLimit, decodeCursor, Page, toPage } from '../common/page';
import type { RequestMeta, TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import { NotificationsService, type NewNotification } from '../notifications/notifications.service';
import { RateLimiterService } from '../rate-limit/rate-limiter.service';
import type {
  CompleteBookingDto,
  CreateBookingDto,
  FeedbackDto,
  ListBookingsQuery,
  ResolveDisputeDto,
  SubmitQuotationDto,
} from './services.dto';
import { bookingScope } from './scope';

const S = BookingStatus;
const MAX_QUOTE_VALIDITY_DAYS = 30;
/** Once the job is confirmed, each side may phone the other. Before that, contact goes through the app. */
const CONTACT_OPEN: BookingStatus[] = [
  S.CONFIRMED,
  S.IN_PROGRESS,
  S.COMPLETED,
  S.DISPUTED,
  S.CLOSED,
];
const FINISHED: BookingStatus[] = [S.CLOSED, S.CANCELLED];

const include = {
  resident: {
    select: {
      id: true,
      userId: true,
      user: { select: { name: true, mobile: true } },
      flat: { select: { flatNumber: true, building: { select: { name: true } } } },
    },
  },
  category: { select: { id: true, name: true } },
  provider: {
    select: {
      id: true,
      businessName: true,
      contactName: true,
      membership: { select: { userId: true, user: { select: { mobile: true } } } },
    },
  },
} satisfies Prisma.ServiceBookingInclude;
type BookingRow = Prisma.ServiceBookingGetPayload<{ include: typeof include }>;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const pad = (n: number) => `SRV-${String(n).padStart(6, '0')}`;
const forbidden = (message = 'You do not have permission to do that.') =>
  new ForbiddenException({ code: 'FORBIDDEN', message });
const notFound = () => new NotFoundException({ code: 'NOT_FOUND', message: 'Booking not found' });

export const actorOf = (t: TenantContext): BookingActor | null =>
  t.role === MembershipRole.RESIDENT
    ? 'RESIDENT'
    : t.role === MembershipRole.PROVIDER
      ? 'PROVIDER'
      : t.role === MembershipRole.SOCIETY_ADMIN
        ? 'ADMIN'
        : null;

@Injectable()
export class BookingsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly attachments: AttachmentsService,
    private readonly limiter: RateLimiterService,
  ) {}

  // ───────────────────────── create ─────────────────────────

  async create(
    t: TenantContext,
    dto: CreateBookingDto,
    meta: RequestMeta,
    idempotencyKey?: string,
  ) {
    await this.limiter.hit('booking_create:user', t.userId, 10, 86_400);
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
          return prior.responseBody;
        }
      }

      const me = await tx.membership.findUniqueOrThrow({
        where: { id: t.membershipId },
        select: { flatId: true },
      });
      if (!me.flatId) {
        throw new BadRequestException({
          code: 'NO_FLAT',
          message: 'Your membership is not linked to a flat, so a service cannot be booked.',
        });
      }
      const category = await tx.serviceCategory.findFirst({
        where: { id: dto.category_id, isActive: true },
      });
      if (!category) {
        throw new BadRequestException({
          code: 'INVALID_REFERENCE',
          message: 'That service category does not exist.',
        });
      }
      const society = await tx.society.findUniqueOrThrow({
        where: { id: t.societyId },
        select: { timezone: true },
      });
      if (dto.preferred_date) {
        if (Number.isNaN(Date.parse(dto.preferred_date))) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'That date is not valid.',
          });
        }
        if (dto.preferred_date < todayIn(society.timezone)) {
          throw new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'The preferred date cannot be in the past.',
          });
        }
      }
      let provider: { id: string; membership: { userId: string } } | null = null;
      if (dto.provider_id) {
        provider = await this.assignableProvider(tx, dto.provider_id, category.id);
      }

      const seq = await tx.society.update({
        where: { id: t.societyId },
        data: { serviceSeq: { increment: 1 } },
        select: { serviceSeq: true },
      });
      const b = await tx.serviceBooking.create({
        data: {
          societyId: t.societyId,
          bookingNumber: pad(seq.serviceSeq),
          residentMembershipId: t.membershipId,
          flatId: me.flatId,
          categoryId: category.id,
          providerId: provider?.id ?? null,
          description: dto.description.trim(),
          preferredDate: dto.preferred_date ? new Date(`${dto.preferred_date}T00:00:00Z`) : null,
          preferredWindow: dto.preferred_window ?? null,
          accessInstructions: dto.access_instructions?.trim() || null,
          status: provider ? S.ASSIGNED : S.REQUESTED,
        },
        select: { id: true, societyId: true, bookingNumber: true, status: true, createdAt: true },
      });
      await tx.bookingHistory.create({
        data: {
          societyId: t.societyId,
          bookingId: b.id,
          toStatus: S.REQUESTED,
          changedById: t.userId,
        },
      });
      let assignedHistoryId: string | null = null;
      if (provider) {
        const h = await tx.bookingHistory.create({
          data: {
            societyId: t.societyId,
            bookingId: b.id,
            fromStatus: S.REQUESTED,
            toStatus: S.ASSIGNED,
            changedById: t.userId,
            reason: 'Requested directly from this provider',
          },
        });
        assignedHistoryId = h.id;
      }
      if (dto.attachment_ids?.length) {
        await this.attachments.claim(tx, t, dto.attachment_ids, { bookingId: b.id });
      }
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'BOOKING_CREATED',
        entityType: 'ServiceBooking',
        entityId: b.id,
        after: { number: b.bookingNumber, direct: !!provider },
        meta,
      });
      const notes: NewNotification[] = provider
        ? [
            this.note(
              b,
              provider.membership.userId,
              'BOOKING_ASSIGNED',
              'A new job was assigned to you',
              `ASSIGNED:${assignedHistoryId}`,
            ),
          ]
        : (await this.adminUserIds(tx)).map((u) =>
            this.note(
              b,
              u,
              'BOOKING_CREATED',
              'A new service request needs a provider',
              `CREATED:${b.id}`,
            ),
          );
      await NotificationsService.create(
        tx,
        notes.filter((n) => n.userId !== t.userId),
      );

      const body = {
        id: b.id,
        booking_number: b.bookingNumber,
        status: b.status,
        created_at: b.createdAt,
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

  async list(t: TenantContext, q: ListBookingsQuery) {
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    const found = await this.db.inSociety(t, async (tx) => {
      const and: Prisma.ServiceBookingWhereInput[] = [await bookingScope(tx, t)];
      if (q.tab) {
        and.push({
          status: { in: [...BOOKING_TABS[q.tab.toUpperCase() as keyof typeof BOOKING_TABS]] },
        });
      }
      if (q.status) and.push({ status: q.status });
      if (q.q?.trim()) and.push({ bookingNumber: { contains: q.q.trim(), mode: 'insensitive' } });
      if (q.unassigned && t.role === MembershipRole.SOCIETY_ADMIN) {
        and.push({ providerId: null, status: S.REQUESTED });
      }
      return tx.serviceBooking.findMany({
        where: { AND: and },
        include: { ...include, approvedQuotation: { select: { totalPaise: true } } },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      });
    });
    const page = toPage(found, limit);
    return new Page(
      page.items.map((b) => this.presentListItem(t, b, b.approvedQuotation?.totalPaise ?? null)),
      page.nextCursor,
    );
  }

  async get(t: TenantContext, id: string) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      const [quotes, history, messages, files] = await Promise.all([
        tx.quotation.findMany({ where: { bookingId: b.id }, orderBy: { version: 'asc' } }),
        tx.bookingHistory.findMany({ where: { bookingId: b.id }, orderBy: { id: 'asc' } }),
        tx.bookingMessage.findMany({ where: { bookingId: b.id }, orderBy: { id: 'asc' } }),
        tx.attachment.findMany({ where: { bookingId: b.id }, orderBy: { id: 'asc' } }),
      ]);
      const label = (userId: string | null) => this.actorLabel(t, b, userId);
      const now = Date.now();
      const pending = quotes.find((x) => x.status === 'SUBMITTED');
      const actor = actorOf(t);
      const sees = this.canSeeContact(t, b);
      return {
        ...this.presentListItem(
          t,
          b,
          quotes.find((x) => x.id === b.approvedQuotationId)?.totalPaise ?? null,
        ),
        description: b.description,
        preferred_date: b.preferredDate?.toISOString().slice(0, 10) ?? null,
        preferred_window: b.preferredWindow,
        access_instructions: b.accessInstructions,
        completion_notes: b.completionNotes,
        completed_at: b.completedAt,
        closed_at: b.closedAt,
        approved_quotation_id: b.approvedQuotationId,
        feedback: b.feedbackRating
          ? { rating: b.feedbackRating, comment: b.feedbackComment, at: b.feedbackAt }
          : null,
        // Phone numbers open up only once the job is confirmed (the office always has them).
        contact: {
          resident_mobile: actor !== 'RESIDENT' && sees ? b.resident.user.mobile : null,
          provider_mobile:
            actor !== 'PROVIDER' && sees ? (b.provider?.membership.user.mobile ?? null) : null,
        },
        quotations: quotes.map((x) => ({
          id: x.id,
          version: x.version,
          labour_paise: Number(x.labourPaise),
          material_paise: Number(x.materialPaise),
          tax_paise: Number(x.taxPaise),
          total_paise: Number(x.totalPaise),
          notes: x.notes,
          valid_until: x.validUntil,
          status: x.status,
          expired: x.status === 'SUBMITTED' && x.validUntil.getTime() <= now,
          is_current: x.id === b.approvedQuotationId,
          created_at: x.createdAt,
        })),
        attachments: files.map((a) => ({
          id: a.id,
          file_name: a.fileName,
          content_type: a.contentType,
          size_bytes: a.sizeBytes,
          kind: a.contentType.startsWith('video/') ? 'video' : 'image',
          by: label(a.uploadedById),
          created_at: a.createdAt,
        })),
        messages: messages.map((m) => ({
          id: m.id,
          body: m.body,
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
        allowed: this.allowedActions(
          t,
          b,
          pending ? { expired: pending.validUntil.getTime() <= now } : null,
        ),
      };
    });
  }

  // ───────────────────────── office: assign ─────────────────────────

  /** The office gives a request to an approved provider, or swaps one who has not answered yet. */
  async assign(t: TenantContext, id: string, providerId: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      if (actorOf(t) !== 'ADMIN') throw forbidden();
      if (b.status !== S.REQUESTED && b.status !== S.ASSIGNED) {
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message: 'A provider can only be assigned before they have accepted the job.',
        });
      }
      const target = await this.assignableProvider(tx, providerId, b.category.id);
      if (b.provider?.id === target.id) return { id: b.id, status: b.status };

      const claimed = await tx.serviceBooking.updateMany({
        where: { id: b.id, status: b.status, providerId: b.provider?.id ?? null },
        data: { status: S.ASSIGNED, providerId: target.id },
      });
      if (claimed.count !== 1) this.raceLost();
      const history = await tx.bookingHistory.create({
        data: {
          societyId: t.societyId,
          bookingId: b.id,
          fromStatus: b.status,
          toStatus: S.ASSIGNED,
          changedById: t.userId,
          reason: b.provider ? 'Given to a different provider' : null,
        },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: b.provider ? 'BOOKING_REASSIGNED' : 'BOOKING_ASSIGNED',
        entityType: 'ServiceBooking',
        entityId: b.id,
        before: { provider_id: b.provider?.id ?? null },
        after: { provider_id: target.id },
        meta,
      });
      const notes = [
        this.note(
          b,
          target.membership.userId,
          'BOOKING_ASSIGNED',
          'A new job was assigned to you',
          `ASSIGNED:${history.id}`,
        ),
        this.note(
          b,
          b.resident.userId,
          'BOOKING_UPDATE',
          'A provider was found for your request',
          `ASSIGNED:${history.id}`,
        ),
      ];
      if (b.provider) {
        notes.push(
          this.note(
            b,
            b.provider.membership.userId,
            'BOOKING_UNASSIGNED',
            'A job was given to someone else',
            `UNASSIGNED:${history.id}`,
          ),
        );
      }
      await NotificationsService.create(tx, notes);
      return { id: b.id, status: S.ASSIGNED };
    });
  }

  // ───────────────────────── provider: accept / reject / quote / work ─────────────────────────

  async accept(t: TenantContext, id: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      this.check(b.status, S.ACCEPTED, t);
      const h = await this.move(tx, t, b, S.ACCEPTED, { audit: 'BOOKING_ACCEPTED', meta });
      await NotificationsService.create(tx, [
        this.note(
          b,
          b.resident.userId,
          'BOOKING_ACCEPTED',
          'The provider accepted your request',
          `ACCEPTED:${h.id}`,
        ),
      ]);
      return { id: b.id, status: S.ACCEPTED };
    });
  }

  async reject(t: TenantContext, id: string, reason: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      this.check(b.status, S.REQUESTED, t, reason);
      // The job goes back to the office with no provider, so it can be offered to someone else.
      const h = await this.move(tx, t, b, S.REQUESTED, {
        reason,
        data: { providerId: null },
        where: { providerId: b.provider?.id ?? null },
        audit: 'BOOKING_REJECTED_BY_PROVIDER',
        meta,
      });
      await NotificationsService.create(tx, [
        ...(await this.adminUserIds(tx)).map((u) =>
          this.note(b, u, 'BOOKING_REJECTED', 'A provider turned down a job', `REJECTED:${h.id}`),
        ),
        this.note(
          b,
          b.resident.userId,
          'BOOKING_UPDATE',
          'We are finding another provider for your request',
          `REJECTED:${h.id}`,
        ),
      ]);
      return { id: b.id, status: S.REQUESTED };
    });
  }

  /** Every submission is a new, immutable version. Sending one again replaces the pending one. */
  async submitQuotation(t: TenantContext, id: string, dto: SubmitQuotationDto, meta: RequestMeta) {
    const amounts = { labour: dto.labour_paise, material: dto.material_paise, tax: dto.tax_paise };
    for (const v of Object.values(amounts)) {
      if (!isValidAmountPaise(v)) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Amounts must be whole paise between 0 and ₹1 crore.',
        });
      }
    }
    const total = quotationTotalPaise(amounts);
    if (total <= 0) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'The quotation total must be more than zero.',
      });
    }
    const validUntil = new Date(dto.valid_until);
    const now = Date.now();
    if (
      !(validUntil.getTime() > now) ||
      validUntil.getTime() > now + MAX_QUOTE_VALIDITY_DAYS * 86_400_000
    ) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: `The quotation must stay valid for between a moment and ${MAX_QUOTE_VALIDITY_DAYS} days from now.`,
      });
    }

    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      this.check(b.status, S.AWAITING_APPROVAL, t);
      const version = b.quotationSeq + 1;
      const revision = b.status !== S.ACCEPTED && b.status !== S.AWAITING_APPROVAL;
      // The booking row is claimed first, so two quotations submitted at once cannot both get the same version.
      const h = await this.move(tx, t, b, S.AWAITING_APPROVAL, {
        reason: revision
          ? `Revised quotation ${version} submitted`
          : `Quotation ${version} submitted`,
        data: { quotationSeq: { increment: 1 } },
        where: { quotationSeq: b.quotationSeq },
        audit: 'BOOKING_QUOTATION_SUBMITTED',
        auditAfter: { version, total_paise: total },
        meta,
      });
      await tx.quotation.updateMany({
        where: { bookingId: b.id, status: 'SUBMITTED' },
        data: { status: 'SUPERSEDED', decidedAt: new Date() },
      });
      const q = await tx.quotation.create({
        data: {
          societyId: t.societyId,
          bookingId: b.id,
          providerId: b.provider!.id,
          version,
          labourPaise: BigInt(amounts.labour),
          materialPaise: BigInt(amounts.material),
          taxPaise: BigInt(amounts.tax),
          totalPaise: BigInt(total),
          notes: dto.notes?.trim() || null,
          validUntil,
        },
      });
      await NotificationsService.create(tx, [
        this.note(
          b,
          b.resident.userId,
          'BOOKING_QUOTATION',
          revision
            ? 'The price was revised and needs your approval'
            : 'A quotation is waiting for your approval',
          `QUOTE:${h.id}`,
        ),
      ]);
      return {
        id: b.id,
        status: S.AWAITING_APPROVAL,
        quotation_id: q.id,
        version,
        total_paise: total,
      };
    });
  }

  async approveQuotation(t: TenantContext, id: string, quotationId: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      this.check(b.status, S.CONFIRMED, t);
      const q = await this.pendingQuotation(tx, b.id, quotationId);
      if (q.validUntil.getTime() <= Date.now()) {
        throw new ConflictException({
          code: 'QUOTATION_EXPIRED',
          message: 'This quotation has expired. Ask the provider for a new one.',
        });
      }
      const decided = await tx.quotation.updateMany({
        where: { id: q.id, status: 'SUBMITTED' },
        data: { status: 'APPROVED', decidedAt: new Date() },
      });
      if (decided.count !== 1) this.raceLost();
      const h = await this.move(tx, t, b, S.CONFIRMED, {
        reason: `Quotation ${q.version} approved`,
        data: { approvedQuotationId: q.id },
        audit: 'BOOKING_QUOTATION_APPROVED',
        auditAfter: { version: q.version, total_paise: Number(q.totalPaise) },
        meta,
      });
      await NotificationsService.create(tx, [
        this.note(
          b,
          b.provider!.membership.userId,
          'BOOKING_APPROVED',
          'Your quotation was approved',
          `APPROVED:${h.id}`,
        ),
      ]);
      return { id: b.id, status: S.CONFIRMED, approved_quotation_id: q.id };
    });
  }

  async rejectQuotation(
    t: TenantContext,
    id: string,
    quotationId: string,
    reason: string | undefined,
    meta: RequestMeta,
  ) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      // Turning down a revision restores the price that was already agreed; turning down a first quotation asks for a new one.
      const to = b.approvedQuotationId ? S.CONFIRMED : S.ACCEPTED;
      this.check(b.status, to, t);
      const q = await this.pendingQuotation(tx, b.id, quotationId);
      const decided = await tx.quotation.updateMany({
        where: { id: q.id, status: 'SUBMITTED' },
        data: { status: 'REJECTED', decidedAt: new Date() },
      });
      if (decided.count !== 1) this.raceLost();
      const h = await this.move(tx, t, b, to, {
        reason: reason?.trim() || `Quotation ${q.version} declined`,
        audit: 'BOOKING_QUOTATION_REJECTED',
        auditAfter: { version: q.version },
        meta,
      });
      await NotificationsService.create(tx, [
        this.note(
          b,
          b.provider!.membership.userId,
          'BOOKING_QUOTATION_REJECTED',
          'Your quotation was declined',
          `QREJECT:${h.id}`,
        ),
      ]);
      return { id: b.id, status: to };
    });
  }

  async start(t: TenantContext, id: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      this.check(b.status, S.IN_PROGRESS, t);
      const h = await this.move(tx, t, b, S.IN_PROGRESS, { audit: 'BOOKING_STARTED', meta });
      await NotificationsService.create(tx, [
        this.note(
          b,
          b.resident.userId,
          'BOOKING_STARTED',
          'The provider started the work',
          `STARTED:${h.id}`,
        ),
      ]);
      return { id: b.id, status: S.IN_PROGRESS };
    });
  }

  async complete(t: TenantContext, id: string, dto: CompleteBookingDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      this.check(b.status, S.COMPLETED, t);
      const h = await this.move(tx, t, b, S.COMPLETED, {
        data: { completionNotes: dto.completion_notes.trim(), completedAt: new Date() },
        audit: 'BOOKING_COMPLETED',
        meta,
      });
      if (dto.attachment_ids?.length) {
        await this.attachments.claim(tx, t, dto.attachment_ids, { bookingId: b.id });
      }
      await NotificationsService.create(tx, [
        this.note(
          b,
          b.resident.userId,
          'BOOKING_COMPLETED',
          'The work is done. Please confirm it',
          `COMPLETED:${h.id}`,
        ),
      ]);
      return { id: b.id, status: S.COMPLETED };
    });
  }

  // ───────────────────────── resident / office: finish ─────────────────────────

  async close(t: TenantContext, id: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      if (b.status !== S.COMPLETED) {
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message:
            'Only a completed job can be confirmed. Disputed jobs are decided by the office.',
        });
      }
      this.check(b.status, S.CLOSED, t);
      const byOffice = actorOf(t) === 'ADMIN';
      const h = await this.move(tx, t, b, S.CLOSED, {
        reason: byOffice ? 'Closed by the society office' : null,
        data: { closedAt: new Date() },
        audit: 'BOOKING_CLOSED',
        meta,
      });
      const notes = [
        this.note(
          b,
          b.provider!.membership.userId,
          'BOOKING_CLOSED',
          'The job was confirmed as done',
          `CLOSED:${h.id}`,
        ),
      ];
      if (byOffice) {
        notes.push(
          this.note(
            b,
            b.resident.userId,
            'BOOKING_CLOSED',
            'Your service request was closed',
            `CLOSED:${h.id}`,
          ),
        );
      }
      await NotificationsService.create(tx, notes);
      return { id: b.id, status: S.CLOSED };
    });
  }

  async dispute(t: TenantContext, id: string, reason: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      this.check(b.status, S.DISPUTED, t, reason);
      const h = await this.move(tx, t, b, S.DISPUTED, { reason, audit: 'BOOKING_DISPUTED', meta });
      await NotificationsService.create(tx, [
        ...(await this.adminUserIds(tx)).map((u) =>
          this.note(
            b,
            u,
            'BOOKING_DISPUTED',
            'A resident reported a problem with a job',
            `DISPUTED:${h.id}`,
          ),
        ),
        this.note(
          b,
          b.provider!.membership.userId,
          'BOOKING_DISPUTED',
          'The resident reported a problem with this job',
          `DISPUTED:${h.id}`,
        ),
      ]);
      return { id: b.id, status: S.DISPUTED };
    });
  }

  /** The office decides a dispute and records why: either the job is closed, or the provider is sent back to put it right. */
  async resolveDispute(t: TenantContext, id: string, dto: ResolveDisputeDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      const to = dto.outcome === 'CLOSE' ? S.CLOSED : S.IN_PROGRESS;
      if (b.status !== S.DISPUTED) {
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message: 'Only a job with a reported problem can be decided this way.',
        });
      }
      this.check(b.status, to, t, dto.note);
      const h = await this.move(tx, t, b, to, {
        reason: dto.note,
        data: to === S.CLOSED ? { closedAt: new Date() } : { completedAt: null },
        audit: 'BOOKING_DISPUTE_RESOLVED',
        auditAfter: { outcome: dto.outcome },
        meta,
      });
      const msg =
        to === S.CLOSED
          ? 'The problem was reviewed and the job is closed'
          : 'The provider will put the work right';
      await NotificationsService.create(tx, [
        this.note(b, b.resident.userId, 'BOOKING_DISPUTE_RESOLVED', msg, `RESOLVED:${h.id}`),
        this.note(
          b,
          b.provider!.membership.userId,
          'BOOKING_DISPUTE_RESOLVED',
          msg,
          `RESOLVED:${h.id}`,
        ),
      ]);
      return { id: b.id, status: to };
    });
  }

  async cancel(t: TenantContext, id: string, reason: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      this.check(b.status, S.CANCELLED, t, reason);
      const h = await this.move(tx, t, b, S.CANCELLED, {
        reason,
        data: { cancelledAt: new Date() },
        audit: 'BOOKING_CANCELLED',
        meta,
      });
      const notes: NewNotification[] = [];
      if (b.provider) {
        notes.push(
          this.note(
            b,
            b.provider.membership.userId,
            'BOOKING_CANCELLED',
            'A job was cancelled',
            `CANCELLED:${h.id}`,
          ),
        );
      }
      if (actorOf(t) === 'ADMIN') {
        notes.push(
          this.note(
            b,
            b.resident.userId,
            'BOOKING_CANCELLED',
            'Your service request was cancelled by the office',
            `CANCELLED:${h.id}`,
          ),
        );
      } else {
        for (const u of await this.adminUserIds(tx)) {
          notes.push(
            this.note(
              b,
              u,
              'BOOKING_CANCELLED',
              'A resident cancelled a service request',
              `CANCELLED:${h.id}`,
            ),
          );
        }
      }
      await NotificationsService.create(
        tx,
        notes.filter((n) => n.userId !== t.userId),
      );
      return { id: b.id, status: S.CANCELLED };
    });
  }

  async feedback(t: TenantContext, id: string, dto: FeedbackDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      if (actorOf(t) !== 'RESIDENT') throw forbidden();
      if (b.status !== S.CLOSED || !b.provider) {
        throw new ConflictException({
          code: 'INVALID_TRANSITION',
          message: 'You can rate a service once the job is closed.',
        });
      }
      // Compare-and-set on "no rating yet": a double tap cannot rate twice.
      const set = await tx.serviceBooking.updateMany({
        where: { id: b.id, status: S.CLOSED, feedbackRating: null },
        data: {
          feedbackRating: dto.rating,
          feedbackComment: dto.comment?.trim() || null,
          feedbackAt: new Date(),
        },
      });
      if (set.count !== 1) {
        throw new ConflictException({
          code: 'FEEDBACK_ALREADY_GIVEN',
          message: 'You have already rated this service.',
        });
      }
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'BOOKING_FEEDBACK_GIVEN',
        entityType: 'ServiceBooking',
        entityId: b.id,
        after: { rating: dto.rating },
        meta,
      });
      await NotificationsService.create(tx, [
        this.note(
          b,
          b.provider.membership.userId,
          'BOOKING_FEEDBACK',
          'You received a rating',
          `FEEDBACK:${b.id}`,
        ),
      ]);
      return { id: b.id, rating: dto.rating };
    });
  }

  // ───────────────────────── messages & files ─────────────────────────

  /** Questions and clarifications between the resident, the assigned provider and the office. */
  async addMessage(t: TenantContext, id: string, body: string) {
    await this.limiter.hit('booking_message:user', t.userId, 60, 3600);
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      if (FINISHED.includes(b.status)) {
        throw new ConflictException({
          code: 'BOOKING_CLOSED',
          message: 'This booking is finished.',
        });
      }
      const m = await tx.bookingMessage.create({
        data: { societyId: t.societyId, bookingId: b.id, authorId: t.userId, body: body.trim() },
      });
      const to = new Set<string>();
      const actor = actorOf(t);
      if (actor === 'RESIDENT') {
        if (b.provider) to.add(b.provider.membership.userId);
        else for (const u of await this.adminUserIds(tx)) to.add(u);
      } else if (actor === 'PROVIDER') {
        to.add(b.resident.userId);
      } else {
        to.add(b.resident.userId);
        if (b.provider) to.add(b.provider.membership.userId);
      }
      to.delete(t.userId);
      await NotificationsService.create(
        tx,
        [...to].map((u) =>
          this.note(b, u, 'BOOKING_MESSAGE', 'There is a new message', `MESSAGE:${m.id}`),
        ),
      );
      return { id: m.id, body: m.body, created_at: m.createdAt };
    });
  }

  async addAttachments(t: TenantContext, id: string, ids: string[], meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      if (FINISHED.includes(b.status)) {
        throw new ConflictException({
          code: 'BOOKING_CLOSED',
          message: 'This booking is finished.',
        });
      }
      await this.attachments.claim(tx, t, ids, { bookingId: b.id });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'BOOKING_ATTACHMENTS_ADDED',
        entityType: 'ServiceBooking',
        entityId: b.id,
        after: { count: ids.length },
        meta,
      });
      return { added: ids.length };
    });
  }

  async attachmentUrl(t: TenantContext, id: string, attachmentId: string) {
    const file = await this.db.inSociety(t, async (tx) => {
      const b = await this.loadVisible(tx, t, id);
      return tx.attachment.findFirst({ where: { id: attachmentId, bookingId: b.id } });
    });
    if (!file) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Attachment not found' });
    return this.attachments.signedUrl(file);
  }

  // ───────────────────────── internals ─────────────────────────

  private async loadVisible(tx: Tx, t: TenantContext, id: string): Promise<BookingRow> {
    const b = await tx.serviceBooking.findFirst({
      where: { AND: [{ id }, await bookingScope(tx, t)] },
      include,
    });
    if (!b) throw notFound(); // the same answer for "does not exist" and "not yours"
    return b;
  }

  /** The caller's role against the lifecycle rules. Throws the right HTTP error when the move is not allowed. */
  private check(from: BookingStatus, to: BookingStatus, t: TenantContext, reason?: string) {
    const result = checkBookingTransition(from, to, { actor: actorOf(t), reason });
    if (!result.ok) this.rejectTransition(result, from, to);
  }

  private rejectTransition(
    check: Extract<BookingTransitionCheck, { ok: false }>,
    from: BookingStatus,
    to: BookingStatus,
  ): never {
    if (check.reason === 'INVALID_TRANSITION') {
      throw new ConflictException({
        code: 'INVALID_TRANSITION',
        message: `A booking that is "${BOOKING_STAFF_STATUS_LABEL[from]}" cannot move to "${BOOKING_STAFF_STATUS_LABEL[to]}".`,
      });
    }
    if (check.reason === 'REASON_REQUIRED') {
      throw new BadRequestException({ code: 'REASON_REQUIRED', message: 'Please give a reason.' });
    }
    throw forbidden('You do not have permission to make that change.');
  }

  /** Moves a booking on, only if nobody else moved it first. Writes the history and audit rows in the same transaction. */
  private async move(
    tx: Tx,
    t: TenantContext,
    b: BookingRow,
    to: BookingStatus,
    o: {
      reason?: string | null;
      data?: Prisma.ServiceBookingUncheckedUpdateManyInput;
      where?: Prisma.ServiceBookingWhereInput;
      audit: string;
      auditAfter?: Record<string, unknown>;
      meta: RequestMeta;
    },
  ) {
    const claimed = await tx.serviceBooking.updateMany({
      where: { id: b.id, status: b.status, ...(o.where ?? {}) },
      data: { status: to, ...(o.data ?? {}) },
    });
    if (claimed.count !== 1) this.raceLost();
    const history = await tx.bookingHistory.create({
      data: {
        societyId: t.societyId,
        bookingId: b.id,
        fromStatus: b.status,
        toStatus: to,
        changedById: t.userId,
        reason: o.reason?.trim() || null,
      },
    });
    await writeAudit(tx, {
      societyId: t.societyId,
      actorId: t.userId,
      action: o.audit,
      entityType: 'ServiceBooking',
      entityId: b.id,
      before: { status: b.status },
      after: { status: to, ...(o.auditAfter ?? {}) },
      meta: o.meta,
    });
    return history;
  }

  private raceLost(): never {
    throw new ConflictException({
      code: 'CONFLICT',
      message: 'This booking was just changed by someone else. Please refresh and try again.',
    });
  }

  private async pendingQuotation(tx: Tx, bookingId: string, quotationId: string) {
    const q = await tx.quotation.findFirst({ where: { id: quotationId, bookingId } });
    if (!q) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Quotation not found' });
    if (q.status !== 'SUBMITTED') {
      throw new ConflictException({
        code: 'QUOTATION_NOT_PENDING',
        message: 'That quotation is no longer waiting for a decision.',
      });
    }
    return q;
  }

  /** A provider can be given a job only if the office has verified and activated them, they are taking work, and they cover the category. */
  private async assignableProvider(tx: Tx, providerId: string, categoryId: string) {
    const p = await tx.serviceProvider.findUnique({
      where: { id: providerId },
      select: {
        id: true,
        activeStatus: true,
        verificationStatus: true,
        isAvailable: true,
        categories: { select: { categoryId: true } },
        membership: { select: { userId: true, status: true } },
      },
    });
    if (
      !p ||
      p.activeStatus !== 'ACTIVE' ||
      p.verificationStatus !== VerificationStatus.VERIFIED ||
      p.membership.status !== 'ACTIVE' ||
      !p.categories.some((c) => c.categoryId === categoryId)
    ) {
      throw new BadRequestException({
        code: 'PROVIDER_NOT_APPROVED',
        message: 'That provider is not approved for this kind of work.',
      });
    }
    if (!p.isAvailable) {
      throw new BadRequestException({
        code: 'PROVIDER_UNAVAILABLE',
        message: 'That provider is not taking new jobs right now.',
      });
    }
    return p;
  }

  private async adminUserIds(tx: Tx): Promise<string[]> {
    const rows = await tx.membership.findMany({
      where: { role: 'SOCIETY_ADMIN', status: 'ACTIVE' },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  /** Written for a lock screen: the number and an event, never the description, price or names. */
  private note(
    b: { id: string; societyId: string; bookingNumber: string },
    userId: string,
    type: string,
    message: string,
    event: string,
  ): NewNotification {
    return {
      societyId: b.societyId,
      userId,
      type,
      title: `Service ${b.bookingNumber}`,
      message,
      referenceType: 'ServiceBooking',
      referenceId: b.id,
      dedupeKey: `${type}:${b.id}:${event}`,
    };
  }

  private canSeeContact(t: TenantContext, b: BookingRow): boolean {
    return actorOf(t) === 'ADMIN' || CONTACT_OPEN.includes(b.status);
  }

  private actorLabel(t: TenantContext, b: BookingRow, userId: string | null): string {
    if (!userId) return 'System';
    if (userId === t.userId) return 'You';
    if (userId === b.resident.userId) return b.resident.user.name ?? 'Resident';
    if (b.provider && userId === b.provider.membership.userId) return b.provider.businessName;
    return 'Society office';
  }

  private presentListItem(t: TenantContext, b: BookingRow, approvedTotalPaise: bigint | null) {
    const actor = actorOf(t);
    const flat = b.resident.flat
      ? `${b.resident.flat.building.name} ${b.resident.flat.flatNumber}`
      : null;
    return {
      id: b.id,
      booking_number: b.bookingNumber,
      status: b.status,
      status_label: (actor === 'RESIDENT' ? BOOKING_STATUS_LABEL : BOOKING_STAFF_STATUS_LABEL)[
        b.status
      ],
      category: b.category.name,
      category_id: b.category.id,
      summary: b.description.length > 120 ? `${b.description.slice(0, 117)}...` : b.description,
      created_at: b.createdAt,
      preferred_date: b.preferredDate?.toISOString().slice(0, 10) ?? null,
      approved_total_paise: approvedTotalPaise === null ? null : Number(approvedTotalPaise),
      provider: b.provider
        ? {
            id: b.provider.id,
            business_name: b.provider.businessName,
            contact_name: b.provider.contactName,
          }
        : null,
      // The provider and the office need to know where to go; the resident already knows.
      resident: actor === 'RESIDENT' ? null : { name: b.resident.user.name, flat },
    };
  }

  /** What this caller may do right now. The server decides; the UI only mirrors it. */
  private allowedActions(t: TenantContext, b: BookingRow, pending: { expired: boolean } | null) {
    const ok = (to: BookingStatus, reason = 'x') =>
      checkBookingTransition(b.status, to, { actor: actorOf(t), reason }).ok;
    const actor = actorOf(t);
    const open = !FINISHED.includes(b.status);
    return {
      can_assign: actor === 'ADMIN' && (b.status === S.REQUESTED || b.status === S.ASSIGNED),
      can_accept: ok(S.ACCEPTED),
      can_reject: ok(S.REQUESTED),
      can_submit_quotation: ok(S.AWAITING_APPROVAL),
      can_approve_quotation: !!pending && !pending.expired && ok(S.CONFIRMED),
      can_reject_quotation: !!pending && ok(b.approvedQuotationId ? S.CONFIRMED : S.ACCEPTED),
      can_start: ok(S.IN_PROGRESS),
      can_complete: ok(S.COMPLETED),
      can_close: b.status === S.COMPLETED && ok(S.CLOSED),
      can_dispute: ok(S.DISPUTED),
      can_resolve_dispute: actor === 'ADMIN' && b.status === S.DISPUTED,
      can_cancel: ok(S.CANCELLED),
      can_rate:
        actor === 'RESIDENT' && b.status === S.CLOSED && !!b.provider && b.feedbackRating === null,
      can_message: open,
      can_add_attachments: open,
    };
  }
}

/** Today's date (YYYY-MM-DD) in the society's own timezone. */
function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
