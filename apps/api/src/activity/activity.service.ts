import { Injectable } from '@nestjs/common';
import { PARKING_CATEGORY_LABEL, type ParkingCategory } from '@amigo/shared';
import type { Prisma } from '@amigo/db';
import { clampLimit, decodeCursor, Page, toPage } from '../common/page';
import type { TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import type { ActivityArea, ActivityQuery } from './activity.dto';

/** Which audit entities make up each area of the society feed. */
export const AREA_ENTITIES: Record<ActivityArea, string[]> = {
  complaints: ['Complaint'],
  parking: ['ParkingReport', 'ParkingSlot', 'Vehicle'],
  services: ['ServiceBooking', 'ServiceProvider'],
  members: ['Membership', 'Invitation'],
  society: ['Society', 'Announcement', 'Building', 'Flat', 'ComplaintCategory', 'ServiceCategory'],
};

/**
 * Never in the society feed:
 * - private neighbour cases: even "a case was raised" with its actor would say who complained.
 *   Handlers see each case's own history inside the case.
 * - sign-ins and token events: personal security records, and noise.
 */
export const HIDDEN: Prisma.AuditLogWhereInput = {
  OR: [
    { entityType: 'NeighbourCase' },
    { action: { startsWith: 'NEIGHBOUR_CASE' } },
    { action: { startsWith: 'NEIGHBOUR_ATTACHMENTS' } },
    { entityType: 'User' },
    { action: { startsWith: 'AUTH_' } },
  ],
};

export interface ActivityItem {
  id: string;
  area: ActivityArea | 'other';
  action: string;
  actor: string;
  entity_type: string;
  entity_id: string | null;
  /** Something a person recognises: a complaint number, a building name, a number plate. */
  ref: string | null;
  /** Short extra detail, such as a complaint title or a parking report kind. */
  detail: string | null;
  /** Admin app path that shows the thing, when there is one. */
  link: string | null;
  created_at: Date;
}

const areaOf = (entityType: string): ActivityItem['area'] =>
  (Object.entries(AREA_ENTITIES).find(([, types]) => types.includes(entityType))?.[0] as
    ActivityArea | undefined) ?? 'other';

@Injectable()
export class ActivityService {
  constructor(private readonly db: DatabaseService) {}

  /** Everything that happened in the society, newest first, as the office should see it. */
  async list(t: TenantContext, q: ActivityQuery) {
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    return this.db.inSociety(t, async (tx) => {
      const rows = await tx.auditLog.findMany({
        where: {
          societyId: t.societyId,
          NOT: HIDDEN,
          ...(q.area ? { entityType: { in: AREA_ENTITIES[q.area] } } : {}),
        },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      });
      const page = toPage(rows, limit);
      const idsOf = (type: string) =>
        [
          ...new Set(
            page.items
              .filter((r) => r.entityType === type && r.entityId)
              .map((r) => r.entityId as string),
          ),
        ].filter((id) => /^[0-9a-f-]{36}$/i.test(id));

      const [
        actors,
        complaints,
        reports,
        bookings,
        providers,
        members,
        buildings,
        slots,
        vehicles,
        notices,
      ] = await Promise.all([
        tx.user.findMany({
          where: {
            id: {
              in: [...new Set(page.items.map((r) => r.actorId).filter((x): x is string => !!x))],
            },
          },
          select: { id: true, name: true },
        }),
        tx.complaint.findMany({
          where: { id: { in: idsOf('Complaint') } },
          select: { id: true, complaintNumber: true, title: true },
        }),
        tx.parkingReport.findMany({
          where: { id: { in: idsOf('ParkingReport') } },
          select: { id: true, reportNumber: true, category: true },
        }),
        tx.serviceBooking.findMany({
          where: { id: { in: idsOf('ServiceBooking') } },
          select: { id: true, bookingNumber: true, category: { select: { name: true } } },
        }),
        tx.serviceProvider.findMany({
          where: { id: { in: idsOf('ServiceProvider') } },
          select: { id: true, businessName: true },
        }),
        tx.membership.findMany({
          where: { id: { in: idsOf('Membership') } },
          select: { id: true, user: { select: { name: true, mobile: true } } },
        }),
        tx.building.findMany({
          where: { id: { in: idsOf('Building') } },
          select: { id: true, name: true },
        }),
        tx.parkingSlot.findMany({
          where: { id: { in: idsOf('ParkingSlot') } },
          select: { id: true, slotNumber: true },
        }),
        tx.vehicle.findMany({
          where: { id: { in: idsOf('Vehicle') } },
          select: { id: true, registrationNumber: true },
        }),
        tx.announcement.findMany({
          where: { id: { in: idsOf('Announcement') } },
          select: { id: true, title: true },
        }),
      ]);

      const actor = new Map(actors.map((a) => [a.id, a.name]));
      const describe = (
        type: string,
        id: string | null,
      ): Pick<ActivityItem, 'ref' | 'detail' | 'link'> => {
        const none = { ref: null, detail: null };
        switch (type) {
          case 'Complaint': {
            const c = complaints.find((x) => x.id === id);
            return {
              ...(c ? { ref: c.complaintNumber, detail: c.title } : none),
              link: id ? `/complaints/${id}` : '/complaints',
            };
          }
          case 'ParkingReport': {
            const r = reports.find((x) => x.id === id);
            return {
              ...(r
                ? {
                    ref: r.reportNumber,
                    detail: PARKING_CATEGORY_LABEL[r.category as ParkingCategory],
                  }
                : none),
              link: id ? `/parking/${id}` : '/parking',
            };
          }
          case 'ServiceBooking': {
            const b = bookings.find((x) => x.id === id);
            return {
              ...(b ? { ref: b.bookingNumber, detail: b.category.name } : none),
              link: id ? `/services/bookings/${id}` : '/services',
            };
          }
          case 'ServiceProvider': {
            const p = providers.find((x) => x.id === id);
            return {
              ref: p?.businessName ?? null,
              detail: null,
              link: id ? `/services/providers/${id}` : '/services/providers',
            };
          }
          case 'Membership': {
            const m = members.find((x) => x.id === id);
            return {
              ref: m ? (m.user.name ?? m.user.mobile) : null,
              detail: null,
              link: '/members',
            };
          }
          case 'Invitation':
            return { ...none, link: '/invitations' };
          case 'Building': {
            const b = buildings.find((x) => x.id === id);
            return { ref: b?.name ?? null, detail: null, link: '/structure' };
          }
          case 'Flat':
            return { ...none, link: '/structure' };
          case 'ParkingSlot': {
            const s = slots.find((x) => x.id === id);
            return { ref: s?.slotNumber ?? null, detail: null, link: '/parking/slots' };
          }
          case 'Vehicle': {
            const v = vehicles.find((x) => x.id === id);
            return { ref: v?.registrationNumber ?? null, detail: null, link: '/parking/vehicles' };
          }
          case 'Announcement': {
            const a = notices.find((x) => x.id === id);
            return { ref: null, detail: a?.title ?? null, link: '/announcements' };
          }
          case 'Society':
          case 'ComplaintCategory':
            return { ...none, link: '/settings' };
          case 'ServiceCategory':
            return { ...none, link: '/services/providers' };
          default:
            return { ...none, link: null };
        }
      };

      return new Page<ActivityItem>(
        page.items.map((r) => ({
          id: r.id,
          area: areaOf(r.entityType),
          action: r.action,
          actor: r.actorId ? (actor.get(r.actorId) ?? 'Someone') : 'Automatic',
          entity_type: r.entityType,
          entity_id: r.entityId,
          ...describe(r.entityType, r.entityId),
          created_at: r.createdAt,
        })),
        page.nextCursor,
      );
    });
  }
}
