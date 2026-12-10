import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, Tx } from '@amigo/db';
import { BookingStatus, MembershipRole, VerificationStatus } from '@amigo/shared';
import { writeAudit } from '../audit/audit';
import type { RequestMeta, TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import type {
  CreateProviderDto,
  CreateServiceCategoryDto,
  SetAvailabilityDto,
  UpdateProviderDto,
  UpdateServiceCategoryDto,
  VerifyProviderDto,
} from './services.dto';
import { providerIdFor } from './scope';

const include = {
  membership: {
    select: { userId: true, status: true, user: { select: { name: true, mobile: true } } },
  },
  categories: { select: { category: { select: { id: true, name: true } } } },
} satisfies Prisma.ServiceProviderInclude;
type ProviderRow = Prisma.ServiceProviderGetPayload<{ include: typeof include }>;

interface Stats {
  jobs_completed: number;
  jobs_open: number;
  rating_average: number | null;
  rating_count: number;
}

const notFound = (what = 'Provider') =>
  new NotFoundException({ code: 'NOT_FOUND', message: `${what} not found` });
const OPEN: BookingStatus[] = [
  BookingStatus.ASSIGNED,
  BookingStatus.ACCEPTED,
  BookingStatus.AWAITING_APPROVAL,
  BookingStatus.CONFIRMED,
  BookingStatus.IN_PROGRESS,
  BookingStatus.DISPUTED,
];
const DONE: BookingStatus[] = [BookingStatus.COMPLETED, BookingStatus.CLOSED];

@Injectable()
export class ProvidersService {
  constructor(private readonly db: DatabaseService) {}

  // ───────────────────────── categories ─────────────────────────

  async listCategories(t: TenantContext, all: boolean) {
    const rows = await this.db.inSociety(t, (tx) =>
      tx.serviceCategory.findMany({
        where: all ? {} : { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
    );
    return rows.map((c) => ({ id: c.id, name: c.name, is_active: c.isActive }));
  }

  async createCategory(t: TenantContext, dto: CreateServiceCategoryDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const name = dto.name.trim();
      if (
        await tx.serviceCategory.findFirst({
          where: { name: { equals: name, mode: 'insensitive' } },
        })
      ) {
        throw new ConflictException({ code: 'CONFLICT', message: 'That category already exists.' });
      }
      const max = await tx.serviceCategory.aggregate({ _max: { sortOrder: true } });
      const c = await tx.serviceCategory.create({
        data: { societyId: t.societyId, name, sortOrder: (max._max.sortOrder ?? -1) + 1 },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'SERVICE_CATEGORY_CREATED',
        entityType: 'ServiceCategory',
        entityId: c.id,
        after: { name },
        meta,
      });
      return { id: c.id, name: c.name, is_active: c.isActive };
    });
  }

  async updateCategory(
    t: TenantContext,
    id: string,
    dto: UpdateServiceCategoryDto,
    meta: RequestMeta,
  ) {
    return this.db.inSociety(t, async (tx) => {
      const c = await tx.serviceCategory.findUnique({ where: { id } });
      if (!c) throw notFound('Category');
      const name = dto.name?.trim();
      if (name && name.toLowerCase() !== c.name.toLowerCase()) {
        if (
          await tx.serviceCategory.findFirst({
            where: { name: { equals: name, mode: 'insensitive' } },
          })
        ) {
          throw new ConflictException({
            code: 'CONFLICT',
            message: 'That category already exists.',
          });
        }
      }
      const u = await tx.serviceCategory.update({
        where: { id },
        data: {
          ...(name ? { name } : {}),
          ...(dto.is_active !== undefined ? { isActive: dto.is_active } : {}),
        },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'SERVICE_CATEGORY_UPDATED',
        entityType: 'ServiceCategory',
        entityId: id,
        before: { name: c.name, is_active: c.isActive },
        after: { name: u.name, is_active: u.isActive },
        meta,
      });
      return { id: u.id, name: u.name, is_active: u.isActive };
    });
  }

  // ───────────────────────── residents: who can I book ─────────────────────────

  /** Approved providers a resident may choose from. No phone numbers: contact opens only once a job is confirmed. */
  async directory(t: TenantContext, categoryId?: string) {
    return this.db.inSociety(t, async (tx) => {
      const rows = await tx.serviceProvider.findMany({
        where: {
          activeStatus: 'ACTIVE',
          verificationStatus: VerificationStatus.VERIFIED,
          ...(categoryId ? { categories: { some: { categoryId } } } : {}),
        },
        include,
        orderBy: { businessName: 'asc' },
        take: 100,
      });
      const stats = await this.statsFor(
        tx,
        rows.map((r) => r.id),
      );
      return rows.map((r) => ({
        id: r.id,
        business_name: r.businessName,
        coverage_note: r.coverageNote,
        is_available: r.isAvailable,
        availability_note: r.availabilityNote,
        categories: r.categories.map((c) => c.category),
        ...stats.get(r.id)!,
      }));
    });
  }

  // ───────────────────────── office ─────────────────────────

  async adminList(t: TenantContext, q: { status?: string; q?: string }) {
    return this.db.inSociety(t, async (tx) => {
      const term = q.q?.trim();
      const rows = await tx.serviceProvider.findMany({
        where: {
          ...(q.status === 'ACTIVE' || q.status === 'INACTIVE' ? { activeStatus: q.status } : {}),
          ...(q.status === 'PENDING' || q.status === 'VERIFIED' || q.status === 'REJECTED'
            ? { verificationStatus: q.status }
            : {}),
          ...(term ? { businessName: { contains: term, mode: 'insensitive' as const } } : {}),
        },
        include,
        orderBy: { id: 'desc' },
        take: 200,
      });
      const stats = await this.statsFor(
        tx,
        rows.map((r) => r.id),
      );
      return rows.map((r) => ({ ...this.present(r, true), ...stats.get(r.id)! }));
    });
  }

  async adminGet(t: TenantContext, id: string) {
    return this.db.inSociety(t, async (tx) => {
      const r = await tx.serviceProvider.findUnique({ where: { id }, include });
      if (!r) throw notFound();
      const stats = await this.statsFor(tx, [r.id]);
      const recent = await tx.serviceBooking.findMany({
        where: { providerId: r.id },
        orderBy: { id: 'desc' },
        take: 10,
        select: {
          id: true,
          bookingNumber: true,
          status: true,
          feedbackRating: true,
          createdAt: true,
          category: { select: { name: true } },
        },
      });
      return {
        ...this.present(r, true),
        ...stats.get(r.id)!,
        recent_jobs: recent.map((b) => ({
          id: b.id,
          booking_number: b.bookingNumber,
          status: b.status,
          category: b.category.name,
          rating: b.feedbackRating,
          created_at: b.createdAt,
        })),
      };
    });
  }

  async create(t: TenantContext, dto: CreateProviderDto, meta: RequestMeta) {
    // Users are global (one person, many societies), so creating one is a platform-level write.
    const user = await this.db.system((tx) =>
      tx.user.upsert({
        where: { mobile: dto.mobile },
        create: { mobile: dto.mobile, name: dto.contact_name.trim() },
        update: {},
        select: { id: true, name: true },
      }),
    );
    return this.db.inSociety(t, async (tx) => {
      const existing = await tx.membership.findUnique({
        where: { societyId_userId: { societyId: t.societyId, userId: user.id } },
        select: { id: true, role: true },
      });
      if (existing) {
        throw new ConflictException({
          code: 'ALREADY_A_MEMBER',
          message:
            existing.role === MembershipRole.PROVIDER
              ? 'That mobile number is already registered as a provider here.'
              : 'That mobile number already belongs to a member of this society.',
        });
      }
      await this.assertCategories(tx, dto.category_ids);
      const membership = await tx.membership.create({
        data: {
          societyId: t.societyId,
          userId: user.id,
          role: 'PROVIDER',
          status: 'ACTIVE',
          approvedById: t.userId,
          approvedAt: new Date(),
        },
      });
      const created = await tx.serviceProvider.create({
        data: {
          societyId: t.societyId,
          membershipId: membership.id,
          businessName: dto.business_name.trim(),
          contactName: dto.contact_name.trim(),
          coverageNote: dto.coverage_note?.trim() || null,
        },
      });
      await tx.providerCategory.createMany({
        data: [...new Set(dto.category_ids)].map((categoryId) => ({
          societyId: t.societyId,
          providerId: created.id,
          categoryId,
        })),
      });
      const p = await tx.serviceProvider.findUniqueOrThrow({ where: { id: created.id }, include });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'PROVIDER_CREATED',
        entityType: 'ServiceProvider',
        entityId: p.id,
        after: { business_name: p.businessName },
        meta,
      });
      return this.present(p, true);
    });
  }

  async update(t: TenantContext, id: string, dto: UpdateProviderDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const before = await tx.serviceProvider.findUnique({ where: { id }, include });
      if (!before) throw notFound();
      if (dto.category_ids) {
        await this.assertCategories(tx, dto.category_ids);
        const keep = [...new Set(dto.category_ids)];
        await tx.providerCategory.deleteMany({
          where: { providerId: id, categoryId: { notIn: keep } },
        });
        const have = new Set(before.categories.map((c) => c.category.id));
        await tx.providerCategory.createMany({
          data: keep
            .filter((c) => !have.has(c))
            .map((categoryId) => ({ societyId: t.societyId, providerId: id, categoryId })),
        });
      }
      const p = await tx.serviceProvider.update({
        where: { id },
        data: {
          ...(dto.business_name ? { businessName: dto.business_name.trim() } : {}),
          ...(dto.contact_name ? { contactName: dto.contact_name.trim() } : {}),
          ...(dto.coverage_note !== undefined
            ? { coverageNote: dto.coverage_note.trim() || null }
            : {}),
        },
        include,
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'PROVIDER_UPDATED',
        entityType: 'ServiceProvider',
        entityId: id,
        after: { categories: dto.category_ids?.length ?? undefined },
        meta,
      });
      return this.present(p, true);
    });
  }

  /** The office's attestation that it has checked this provider. Rejection and re-verification both clear the active flag. */
  async verify(t: TenantContext, id: string, dto: VerifyProviderDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const p = await tx.serviceProvider.findUnique({ where: { id }, include });
      if (!p) throw notFound();
      const verified = dto.status === VerificationStatus.VERIFIED;
      const u = await tx.serviceProvider.update({
        where: { id },
        data: {
          verificationStatus: dto.status,
          verificationNote: dto.note.trim(),
          verifiedAt: verified ? new Date() : null,
          verifiedById: t.userId,
          // Only verified providers can be active. Rejecting one takes them off the list straight away.
          ...(verified ? {} : { activeStatus: 'INACTIVE' as const }),
        },
        include,
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: verified ? 'PROVIDER_VERIFIED' : 'PROVIDER_REJECTED',
        entityType: 'ServiceProvider',
        entityId: id,
        before: { verification: p.verificationStatus, active: p.activeStatus },
        after: { verification: u.verificationStatus, active: u.activeStatus },
        meta,
      });
      return this.present(u, true);
    });
  }

  async setActive(t: TenantContext, id: string, active: boolean, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const p = await tx.serviceProvider.findUnique({ where: { id }, include });
      if (!p) throw notFound();
      if (active && p.verificationStatus !== VerificationStatus.VERIFIED) {
        throw new BadRequestException({
          code: 'NOT_VERIFIED',
          message: 'Only a verified provider can be made active.',
        });
      }
      const u = await tx.serviceProvider.update({
        where: { id },
        data: { activeStatus: active ? 'ACTIVE' : 'INACTIVE' },
        include,
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: active ? 'PROVIDER_ACTIVATED' : 'PROVIDER_DEACTIVATED',
        entityType: 'ServiceProvider',
        entityId: id,
        before: { active: p.activeStatus },
        after: { active: u.activeStatus },
        meta,
      });
      return this.present(u, true);
    });
  }

  // ───────────────────────── the provider themself ─────────────────────────

  async me(t: TenantContext) {
    return this.db.inSociety(t, async (tx) => {
      const id = await providerIdFor(tx, t);
      const p = id ? await tx.serviceProvider.findUnique({ where: { id }, include }) : null;
      if (!p) throw notFound('Provider profile');
      const stats = await this.statsFor(tx, [p.id]);
      return { ...this.present(p, false), ...stats.get(p.id)! };
    });
  }

  async setAvailability(t: TenantContext, dto: SetAvailabilityDto) {
    return this.db.inSociety(t, async (tx) => {
      const id = await providerIdFor(tx, t);
      if (!id) throw notFound('Provider profile');
      const p = await tx.serviceProvider.update({
        where: { id },
        data: { isAvailable: dto.is_available, availabilityNote: dto.note?.trim() || null },
        include,
      });
      return this.present(p, false);
    });
  }

  // ───────────────────────── internals ─────────────────────────

  private async assertCategories(tx: Tx, ids: string[]) {
    const unique = [...new Set(ids)];
    if (unique.length === 0) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Choose at least one service category.',
      });
    }
    const found = await tx.serviceCategory.count({ where: { id: { in: unique }, isActive: true } });
    if (found !== unique.length) {
      throw new BadRequestException({
        code: 'INVALID_REFERENCE',
        message: 'One of the service categories does not exist in this society.',
      });
    }
  }

  private async statsFor(tx: Tx, ids: string[]): Promise<Map<string, Stats>> {
    const out = new Map<string, Stats>(
      ids.map((id) => [
        id,
        { jobs_completed: 0, jobs_open: 0, rating_average: null, rating_count: 0 },
      ]),
    );
    if (!ids.length) return out;
    const byStatus = await tx.serviceBooking.groupBy({
      by: ['providerId', 'status'],
      where: { providerId: { in: ids } },
      _count: { _all: true },
    });
    for (const g of byStatus) {
      const s = out.get(g.providerId!);
      if (!s) continue;
      if (DONE.includes(g.status)) s.jobs_completed += g._count._all;
      if (OPEN.includes(g.status)) s.jobs_open += g._count._all;
    }
    const ratings = await tx.serviceBooking.groupBy({
      by: ['providerId'],
      where: { providerId: { in: ids }, feedbackRating: { not: null } },
      _avg: { feedbackRating: true },
      _count: { feedbackRating: true },
    });
    for (const g of ratings) {
      const s = out.get(g.providerId!);
      if (!s) continue;
      s.rating_count = g._count.feedbackRating;
      s.rating_average =
        g._avg.feedbackRating === null ? null : Math.round(g._avg.feedbackRating * 10) / 10;
    }
    return out;
  }

  private present(r: ProviderRow, forOffice: boolean) {
    return {
      id: r.id,
      business_name: r.businessName,
      contact_name: r.contactName,
      coverage_note: r.coverageNote,
      categories: r.categories.map((c) => c.category),
      verification_status: r.verificationStatus,
      verification_note: r.verificationNote,
      verified_at: r.verifiedAt,
      active_status: r.activeStatus,
      is_available: r.isAvailable,
      availability_note: r.availabilityNote,
      // The office needs a number to reach its own providers; residents never get this endpoint.
      ...(forOffice
        ? { mobile: r.membership.user.mobile, membership_status: r.membership.status }
        : {}),
    };
  }
}
