import { Injectable, NotFoundException } from '@nestjs/common';
import type { Tx } from '@amigo/db';
import {
  BookingStatus,
  COMPLAINT_PRIORITY_LABEL,
  COMPLAINT_STATUS_LABEL,
  ComplaintPriority,
  ComplaintStatus,
  MembershipRole,
  PARKING_CATEGORY_LABEL,
  PARKING_TABS,
  ParkingCategory,
} from '@amigo/shared';
import type { TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import type { ReportQuery } from './reports.dto';
import {
  average,
  dayKey,
  hoursBetween,
  median,
  resolveRange,
  round1,
  slotsFor,
  type ReportRange,
} from './range';

const OPEN_COMPLAINT: ComplaintStatus[] = [
  ComplaintStatus.SUBMITTED,
  ComplaintStatus.UNDER_REVIEW,
  ComplaintStatus.ASSIGNED,
  ComplaintStatus.IN_PROGRESS,
  ComplaintStatus.ON_HOLD,
  ComplaintStatus.REOPENED,
];
const OPEN_PARKING = [...PARKING_TABS.OPEN];
const FINISHED_BOOKING: BookingStatus[] = [
  BookingStatus.COMPLETED,
  BookingStatus.CLOSED,
  BookingStatus.CANCELLED,
];

/** A complaint counts towards the building its resident lives in, wherever the problem is. */
const NO_FLAT = 'No flat recorded';

/** Counts the items in each group, keeping the first-seen order. */
function tally<T>(items: T[], key: (x: T) => string): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of items) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return m;
}

const percent = (part: number, whole: number) => (whole ? round1((part / whole) * 100) : null);

/**
 * The society office's reports. Everything is read inside the society's row-level security context.
 * Private neighbour cases are never counted or listed here: even totals by building could point at people.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly db: DatabaseService) {}

  private async range(tx: Tx, t: TenantContext, q: ReportQuery): Promise<ReportRange> {
    const s = await tx.society.findFirst({
      where: { id: t.societyId },
      select: { timezone: true },
    });
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Society not found' });
    return resolveRange(s.timezone, q.from, q.to);
  }

  private head(r: ReportRange) {
    return { from: r.from, to: r.to, days: r.days, timezone: r.timezone };
  }

  // ───────────── Complaints ─────────────

  complaints(t: TenantContext, q: ReportQuery) {
    return this.db.inSociety(t, async (tx) => {
      const r = await this.range(tx, t, q);
      const inRange = { gte: r.start, lt: r.end };
      const now = new Date();
      const overdueWhere = { status: { in: OPEN_COMPLAINT }, dueAt: { lt: now } };

      const [
        raised,
        resolved,
        closed,
        reopened,
        rejected,
        ratings,
        openNow,
        overdueCount,
        overdue,
        categories,
        buildings,
      ] = await Promise.all([
        tx.complaint.findMany({
          where: { createdAt: inRange },
          select: {
            status: true,
            priority: true,
            categoryId: true,
            createdAt: true,
            flat: { select: { buildingId: true } },
          },
        }),
        tx.complaint.findMany({
          where: { resolvedAt: inRange },
          select: { categoryId: true, createdAt: true, resolvedAt: true, dueAt: true },
        }),
        tx.complaint.count({ where: { closedAt: inRange } }),
        tx.complaintStatusHistory.count({
          where: { toStatus: ComplaintStatus.REOPENED, createdAt: inRange },
        }),
        tx.complaintStatusHistory.count({
          where: { toStatus: ComplaintStatus.REJECTED, createdAt: inRange },
        }),
        tx.complaint.aggregate({
          where: { feedbackAt: inRange },
          _avg: { feedbackRating: true },
          _count: { feedbackRating: true },
        }),
        tx.complaint.groupBy({
          by: ['categoryId'],
          where: { status: { in: OPEN_COMPLAINT } },
          _count: { _all: true },
        }),
        tx.complaint.count({ where: overdueWhere }),
        tx.complaint.findMany({
          where: overdueWhere,
          orderBy: { dueAt: 'asc' },
          take: 50,
          select: {
            id: true,
            complaintNumber: true,
            title: true,
            status: true,
            priority: true,
            dueAt: true,
            createdAt: true,
            locationType: true,
            locationReference: true,
            category: { select: { name: true } },
            flat: { select: { flatNumber: true, building: { select: { name: true } } } },
            assignee: { select: { user: { select: { name: true } } } },
          },
        }),
        tx.complaintCategory.findMany({ select: { id: true, name: true } }),
        tx.building.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      ]);

      const hours = resolved.map((c) => hoursBetween(c.createdAt, c.resolvedAt!));
      const withTarget = resolved.filter((c) => c.dueAt);
      const onTime = withTarget.filter((c) => c.resolvedAt! <= c.dueAt!).length;

      const catName = new Map(categories.map((c) => [c.id, c.name]));
      const openByCat = new Map(openNow.map((g) => [g.categoryId, g._count._all]));
      const raisedByCat = tally(raised, (c) => c.categoryId);
      const resolvedByCat = new Map<string, number[]>();
      for (const c of resolved) {
        const xs = resolvedByCat.get(c.categoryId) ?? [];
        xs.push(hoursBetween(c.createdAt, c.resolvedAt!));
        resolvedByCat.set(c.categoryId, xs);
      }
      const catIds = new Set([...raisedByCat.keys(), ...resolvedByCat.keys(), ...openByCat.keys()]);
      const byCategory = [...catIds]
        .map((id) => ({
          id,
          name: catName.get(id) ?? 'Removed category',
          raised: raisedByCat.get(id) ?? 0,
          resolved: resolvedByCat.get(id)?.length ?? 0,
          open_now: openByCat.get(id) ?? 0,
          average_hours: average(resolvedByCat.get(id) ?? []),
        }))
        .sort(
          (a, b) => b.raised - a.raised || b.open_now - a.open_now || a.name.localeCompare(b.name),
        );

      const statusCount = tally(raised, (c) => c.status);
      const byStatus = (Object.keys(COMPLAINT_STATUS_LABEL) as ComplaintStatus[])
        .filter((s) => statusCount.get(s))
        .map((s) => ({ status: s, label: COMPLAINT_STATUS_LABEL[s], count: statusCount.get(s)! }));

      const priorityCount = tally(raised, (c) => c.priority);
      const byPriority = (Object.keys(COMPLAINT_PRIORITY_LABEL) as ComplaintPriority[]).map(
        (p) => ({
          priority: p,
          label: COMPLAINT_PRIORITY_LABEL[p],
          count: priorityCount.get(p) ?? 0,
        }),
      );

      const buildingCount = tally(raised, (c) => c.flat?.buildingId ?? '');
      const byBuilding = [
        ...buildings.map((b) => ({ id: b.id, name: b.name, raised: buildingCount.get(b.id) ?? 0 })),
        { id: null, name: NO_FLAT, raised: buildingCount.get('') ?? 0 },
      ].filter((b) => b.raised > 0);

      const { bucket, slots, slotOf } = slotsFor(r);
      const trend = slots.map((s) => ({ ...s, raised: 0, resolved: 0 }));
      for (const c of raised) {
        const i = slotOf(dayKey(c.createdAt, r.timezone));
        if (i >= 0) trend[i].raised++;
      }
      for (const c of resolved) {
        const i = slotOf(dayKey(c.resolvedAt!, r.timezone));
        if (i >= 0) trend[i].resolved++;
      }

      return {
        ...this.head(r),
        totals: {
          raised: raised.length,
          resolved: resolved.length,
          closed,
          reopened,
          rejected,
          open_now: openNow.reduce((n, g) => n + g._count._all, 0),
          overdue_now: overdueCount,
        },
        resolution: {
          average_hours: average(hours),
          median_hours: median(hours),
          within_target_percent: percent(onTime, withTarget.length),
          with_target: withTarget.length,
        },
        rating: {
          average:
            ratings._avg.feedbackRating === null ? null : round1(ratings._avg.feedbackRating),
          count: ratings._count.feedbackRating,
        },
        by_category: byCategory,
        by_status: byStatus,
        by_priority: byPriority,
        by_building: byBuilding,
        trend: { bucket, points: trend },
        overdue: overdue.map((c) => ({
          id: c.id,
          number: c.complaintNumber,
          title: c.title,
          status: c.status,
          priority: c.priority,
          category: c.category.name,
          flat: c.flat ? `${c.flat.building.name} ${c.flat.flatNumber}` : null,
          location_type: c.locationType,
          location_reference: c.locationReference,
          assignee: c.assignee?.user.name ?? null,
          due_at: c.dueAt,
          created_at: c.createdAt,
          hours_late: round1(hoursBetween(c.dueAt!, now)),
        })),
      };
    });
  }

  // ───────────── Service providers ─────────────

  providers(t: TenantContext, q: ReportQuery) {
    return this.db.inSociety(t, async (tx) => {
      const r = await this.range(tx, t, q);
      const inRange = { gte: r.start, lt: r.end };
      const [providers, bookings, activeNow, unassignedNow, byCategoryRows, categories] =
        await Promise.all([
          tx.serviceProvider.findMany({
            select: {
              id: true,
              businessName: true,
              verificationStatus: true,
              activeStatus: true,
              isAvailable: true,
              categories: { select: { category: { select: { name: true } } } },
            },
            orderBy: { businessName: 'asc' },
          }),
          tx.serviceBooking.findMany({
            where: { createdAt: inRange },
            select: {
              providerId: true,
              status: true,
              createdAt: true,
              completedAt: true,
              feedbackRating: true,
            },
          }),
          tx.serviceBooking.count({ where: { status: { notIn: FINISHED_BOOKING } } }),
          tx.serviceBooking.count({
            where: { status: { notIn: FINISHED_BOOKING }, providerId: null },
          }),
          tx.serviceBooking.groupBy({
            by: ['categoryId'],
            where: { createdAt: inRange },
            _count: { _all: true },
          }),
          tx.serviceCategory.findMany({ select: { id: true, name: true } }),
        ]);

      const rows = providers.map((p) => {
        const mine = bookings.filter((b) => b.providerId === p.id);
        const done = mine.filter((b) => b.completedAt);
        const rated = mine.filter((b) => b.feedbackRating !== null).map((b) => b.feedbackRating!);
        return {
          id: p.id,
          business_name: p.businessName,
          categories: p.categories.map((c) => c.category.name),
          verification_status: p.verificationStatus,
          active: p.activeStatus === 'ACTIVE',
          available: p.isAvailable,
          jobs: mine.length,
          completed: done.length,
          cancelled: mine.filter((b) => b.status === BookingStatus.CANCELLED).length,
          disputed: mine.filter((b) => b.status === BookingStatus.DISPUTED).length,
          in_hand: mine.filter((b) => !FINISHED_BOOKING.includes(b.status as BookingStatus)).length,
          completion_percent: percent(done.length, mine.length),
          average_completion_hours: average(
            done.map((b) => hoursBetween(b.createdAt, b.completedAt!)),
          ),
          average_rating: average(rated),
          rating_count: rated.length,
        };
      });
      rows.sort((a, b) => b.jobs - a.jobs || a.business_name.localeCompare(b.business_name));

      const catName = new Map(categories.map((c) => [c.id, c.name]));
      return {
        ...this.head(r),
        totals: {
          requested: bookings.length,
          completed: bookings.filter((b) => b.completedAt).length,
          cancelled: bookings.filter((b) => b.status === BookingStatus.CANCELLED).length,
          disputed: bookings.filter((b) => b.status === BookingStatus.DISPUTED).length,
          active_now: activeNow,
          waiting_for_provider_now: unassignedNow,
          providers_active: providers.filter(
            (p) => p.activeStatus === 'ACTIVE' && p.verificationStatus === 'VERIFIED',
          ).length,
          pending_approvals: providers.filter((p) => p.verificationStatus === 'PENDING').length,
        },
        by_category: byCategoryRows
          .map((g) => ({
            id: g.categoryId,
            name: catName.get(g.categoryId) ?? 'Removed category',
            requested: g._count._all,
          }))
          .sort((a, b) => b.requested - a.requested),
        providers: rows,
      };
    });
  }

  // ───────────── Parking ─────────────

  parking(t: TenantContext, q: ReportQuery) {
    return this.db.inSociety(t, async (tx) => {
      const r = await this.range(tx, t, q);
      const inRange = { gte: r.start, lt: r.end };
      const [raised, resolved, openNow] = await Promise.all([
        tx.parkingReport.findMany({
          where: { createdAt: inRange },
          select: { category: true, createdAt: true },
        }),
        tx.parkingReport.findMany({
          where: { resolvedAt: inRange },
          select: { category: true, createdAt: true, resolvedAt: true },
        }),
        tx.parkingReport.groupBy({
          by: ['category'],
          where: { status: { in: OPEN_PARKING } },
          _count: { _all: true },
        }),
      ]);
      const raisedBy = tally(raised, (p) => p.category);
      const openBy = new Map(openNow.map((g) => [g.category as string, g._count._all]));
      const byCategory = (Object.keys(PARKING_CATEGORY_LABEL) as ParkingCategory[])
        .map((c) => {
          const done = resolved.filter((p) => p.category === c);
          return {
            category: c,
            label: PARKING_CATEGORY_LABEL[c],
            raised: raisedBy.get(c) ?? 0,
            resolved: done.length,
            open_now: openBy.get(c) ?? 0,
            average_hours: average(done.map((p) => hoursBetween(p.createdAt, p.resolvedAt!))),
          };
        })
        .filter((c) => c.raised || c.resolved || c.open_now)
        .sort((a, b) => b.raised - a.raised || b.open_now - a.open_now);

      const { bucket, slots, slotOf } = slotsFor(r);
      const trend = slots.map((s) => ({ ...s, raised: 0, resolved: 0 }));
      for (const p of raised) {
        const i = slotOf(dayKey(p.createdAt, r.timezone));
        if (i >= 0) trend[i].raised++;
      }
      for (const p of resolved) {
        const i = slotOf(dayKey(p.resolvedAt!, r.timezone));
        if (i >= 0) trend[i].resolved++;
      }
      return {
        ...this.head(r),
        totals: {
          raised: raised.length,
          resolved: resolved.length,
          open_now: openNow.reduce((n, g) => n + g._count._all, 0),
          disputes:
            (raisedBy.get(ParkingCategory.SLOT_DISPUTE) ?? 0) +
            (raisedBy.get(ParkingCategory.VEHICLE_DAMAGE) ?? 0),
          average_hours: average(resolved.map((p) => hoursBetween(p.createdAt, p.resolvedAt!))),
        },
        by_category: byCategory,
        trend: { bucket, points: trend },
      };
    });
  }

  // ───────────── Resident participation ─────────────

  participation(t: TenantContext, q: ReportQuery) {
    return this.db.inSociety(t, async (tx) => {
      const r = await this.range(tx, t, q);
      const inRange = { gte: r.start, lt: r.end };
      const [residents, flats, joined, pending, complaintBy, parkingBy, bookingBy, buildings] =
        await Promise.all([
          tx.membership.findMany({
            where: { role: MembershipRole.RESIDENT, status: 'ACTIVE' },
            select: { id: true, flatId: true, flat: { select: { buildingId: true } } },
          }),
          tx.flat.findMany({
            where: { status: 'ACTIVE' },
            select: { id: true, buildingId: true },
          }),
          tx.membership.count({
            where: { role: MembershipRole.RESIDENT, approvedAt: inRange },
          }),
          tx.membership.count({ where: { role: MembershipRole.RESIDENT, status: 'PENDING' } }),
          tx.complaint.findMany({
            where: { createdAt: inRange },
            select: { residentMembershipId: true },
            distinct: ['residentMembershipId'],
          }),
          tx.parkingReport.findMany({
            where: { createdAt: inRange },
            select: { reporterMembershipId: true },
            distinct: ['reporterMembershipId'],
          }),
          tx.serviceBooking.findMany({
            where: { createdAt: inRange },
            select: { residentMembershipId: true },
            distinct: ['residentMembershipId'],
          }),
          tx.building.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
        ]);

      const residentIds = new Set(residents.map((m) => m.id));
      // Only people who are residents today count towards participation.
      const keep = (ids: string[]) => ids.filter((id) => residentIds.has(id));
      const usedComplaints = keep(complaintBy.map((c) => c.residentMembershipId));
      const usedParking = keep(parkingBy.map((p) => p.reporterMembershipId));
      const usedServices = keep(bookingBy.map((b) => b.residentMembershipId));
      const anyUse = new Set([...usedComplaints, ...usedParking, ...usedServices]);

      const occupied = new Set(residents.map((m) => m.flatId).filter((x): x is string => !!x));
      const byBuilding = buildings.map((b) => {
        const bFlats = flats.filter((f) => f.buildingId === b.id);
        const bResidents = residents.filter((m) => m.flat?.buildingId === b.id);
        const active = bResidents.filter((m) => anyUse.has(m.id)).length;
        return {
          id: b.id,
          name: b.name,
          flats: bFlats.length,
          flats_registered: bFlats.filter((f) => occupied.has(f.id)).length,
          residents: bResidents.length,
          residents_active: active,
          active_percent: percent(active, bResidents.length),
        };
      });

      return {
        ...this.head(r),
        totals: {
          residents: residents.length,
          flats: flats.length,
          flats_registered: flats.filter((f) => occupied.has(f.id)).length,
          flats_registered_percent: percent(
            flats.filter((f) => occupied.has(f.id)).length,
            flats.length,
          ),
          joined,
          waiting_for_approval: pending,
          residents_active: anyUse.size,
          residents_active_percent: percent(anyUse.size, residents.length),
        },
        used: {
          complaints: usedComplaints.length,
          parking: usedParking.length,
          services: usedServices.length,
        },
        by_building: byBuilding,
      };
    });
  }
}
