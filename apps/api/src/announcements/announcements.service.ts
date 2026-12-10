import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Announcement, Prisma, Tx } from '@amigo/db';
import { MembershipRole } from '@amigo/shared';
import { writeAudit } from '../audit/audit';
import { clampLimit, decodeCursor, Page, toPage } from '../common/page';
import type { RequestMeta, TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import { RateLimiterService } from '../rate-limit/rate-limiter.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { PageQueryDto } from '../societies/societies.dto';
import type { CreateAnnouncementDto, UpdateAnnouncementDto } from './announcements.dto';

type WithAuthor = Announcement & { author: { name: string | null } };

/** The lock-screen preview is the title only; the full text is read in the app. */
const PREVIEW = 'New notice from your society office';

const notFound = () =>
  new NotFoundException({ code: 'NOT_FOUND', message: 'Announcement not found' });

/** Shown to residents now: not withdrawn and not past its end date. */
const live = (now: Date): Prisma.AnnouncementWhereInput => ({
  withdrawnAt: null,
  OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
});

const futureOrNull = (iso: string | null | undefined) => {
  if (iso === undefined || iso === null) return iso;
  const d = new Date(iso);
  if (d.getTime() <= Date.now())
    throw new BadRequestException({
      code: 'VALIDATION_FAILED',
      message: 'The end date must be in the future',
    });
  return d;
};

@Injectable()
export class AnnouncementsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly limiter: RateLimiterService,
  ) {}

  private view(a: WithAuthor, now = new Date()) {
    return {
      id: a.id,
      title: a.title,
      body: a.body,
      important: a.important,
      posted_by: a.author.name ?? 'Society office',
      expires_at: a.expiresAt,
      withdrawn_at: a.withdrawnAt,
      is_live: a.withdrawnAt === null && (a.expiresAt === null || a.expiresAt > now),
      created_at: a.createdAt,
      updated_at: a.updatedAt,
    };
  }

  private async find(tx: Tx, id: string) {
    const a = await tx.announcement.findFirst({
      where: { id },
      include: { author: { select: { name: true } } },
    });
    if (!a) throw notFound();
    return a;
  }

  async create(t: TenantContext, dto: CreateAnnouncementDto, meta: RequestMeta) {
    // Every notice alerts the whole society, so a runaway or shared (demo) account cannot flood residents.
    await this.limiter.hit('announcement_create:user', t.userId, 20, 86_400);
    const expiresAt = futureOrNull(dto.expires_at);
    return this.db.inSociety(t, async (tx) => {
      const a = await tx.announcement.create({
        data: {
          societyId: t.societyId,
          authorId: t.userId,
          title: dto.title,
          body: dto.body,
          important: dto.important ?? false,
          expiresAt: expiresAt ?? null,
        },
        include: { author: { select: { name: true } } },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'ANNOUNCEMENT_PUBLISHED',
        entityType: 'Announcement',
        entityId: a.id,
        after: { title: a.title, important: a.important, expires_at: a.expiresAt },
        meta,
      });
      // Everyone who lives in the society hears about it, once.
      const residents = await tx.membership.findMany({
        where: { role: MembershipRole.RESIDENT, status: 'ACTIVE', userId: { not: t.userId } },
        select: { userId: true },
      });
      await NotificationsService.create(
        tx,
        residents.map((r) => ({
          societyId: t.societyId,
          userId: r.userId,
          type: 'ANNOUNCEMENT',
          title: a.important ? `Important: ${a.title}` : a.title,
          message: PREVIEW,
          referenceType: 'Announcement',
          referenceId: a.id,
          dedupeKey: `ANNOUNCEMENT:${a.id}`,
        })),
      );
      return { ...this.view(a), notified: residents.length };
    });
  }

  async update(t: TenantContext, id: string, dto: UpdateAnnouncementDto, meta: RequestMeta) {
    const expiresAt = futureOrNull(dto.expires_at);
    return this.db.inSociety(t, async (tx) => {
      const before = await this.find(tx, id);
      if (before.withdrawnAt)
        throw new ConflictException({
          code: 'ANNOUNCEMENT_WITHDRAWN',
          message: 'A withdrawn announcement cannot be changed. Post a new one instead.',
        });
      const a = await tx.announcement.update({
        where: { id },
        data: {
          ...(dto.title !== undefined ? { title: dto.title } : {}),
          ...(dto.body !== undefined ? { body: dto.body } : {}),
          ...(dto.important !== undefined ? { important: dto.important } : {}),
          ...(expiresAt !== undefined ? { expiresAt } : {}),
        },
        include: { author: { select: { name: true } } },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'ANNOUNCEMENT_UPDATED',
        entityType: 'Announcement',
        entityId: id,
        before: { title: before.title, important: before.important, expires_at: before.expiresAt },
        after: { title: a.title, important: a.important, expires_at: a.expiresAt },
        meta,
      });
      return this.view(a);
    });
  }

  async withdraw(t: TenantContext, id: string, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const before = await this.find(tx, id);
      if (before.withdrawnAt) return this.view(before);
      const a = await tx.announcement.update({
        where: { id },
        data: { withdrawnAt: new Date() },
        include: { author: { select: { name: true } } },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'ANNOUNCEMENT_WITHDRAWN',
        entityType: 'Announcement',
        entityId: id,
        after: { title: a.title },
        meta,
      });
      return this.view(a);
    });
  }

  /** The office's list: every announcement, including ended and withdrawn ones. */
  async listAll(t: TenantContext, q: PageQueryDto) {
    return this.page(t, q, {});
  }

  /** What members see: live announcements, important ones first. */
  async listLive(t: TenantContext, q: PageQueryDto) {
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    const now = new Date();
    return this.db.inSociety(t, async (tx) => {
      // Important notices are few and always shown on the first page, above the rest.
      const pinned = after
        ? []
        : await tx.announcement.findMany({
            where: { ...live(now), important: true },
            orderBy: { id: 'desc' },
            take: 10,
            include: { author: { select: { name: true } } },
          });
      const rows = await tx.announcement.findMany({
        where: { ...live(now), important: false },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        include: { author: { select: { name: true } } },
      });
      const page = toPage(rows, limit);
      return new Page(
        [...pinned, ...page.items].map((a) => this.view(a, now)),
        page.nextCursor,
      );
    });
  }

  async getLive(t: TenantContext, id: string) {
    return this.db.inSociety(t, async (tx) => {
      const a = await this.find(tx, id);
      const v = this.view(a);
      // Residents can still open an ended notice from an old alert, but not a withdrawn one.
      if (a.withdrawnAt && t.role !== MembershipRole.SOCIETY_ADMIN) throw notFound();
      return v;
    });
  }

  private async page(t: TenantContext, q: PageQueryDto, where: Prisma.AnnouncementWhereInput) {
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    return this.db.inSociety(t, async (tx) => {
      const rows = await tx.announcement.findMany({
        where,
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        include: { author: { select: { name: true } } },
      });
      const page = toPage(rows, limit);
      const now = new Date();
      return new Page(
        page.items.map((a) => this.view(a, now)),
        page.nextCursor,
      );
    });
  }
}
