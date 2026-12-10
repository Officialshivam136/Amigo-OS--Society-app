import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import type { TenantContext } from '../common/types';

const flatSelect = {
  select: {
    id: true,
    flatNumber: true,
    floorNumber: true,
    building: { select: { id: true, name: true, code: true } },
  },
} as const;

export function presentFlat(
  f: {
    id: string;
    flatNumber: string;
    floorNumber: number;
    building: { id: string; name: string; code: string };
  } | null,
) {
  return f
    ? {
        id: f.id,
        flat_number: f.flatNumber,
        floor_number: f.floorNumber,
        building: { id: f.building.id, name: f.building.name, code: f.building.code },
      }
    : null;
}

@Injectable()
export class SocietiesService {
  constructor(private readonly db: DatabaseService) {}

  /** Every society the user belongs to or has applied to, with their membership status. */
  async listMine(userId: string) {
    const rows = await this.db.asUser(userId, (tx) =>
      tx.membership.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        include: { society: true, flat: flatSelect },
      }),
    );
    return rows.map((m) => ({
      society: {
        id: m.society.id,
        name: m.society.name,
        code: m.society.code,
        city: m.society.city,
        timezone: m.society.timezone,
        status: m.society.status,
      },
      membership: {
        id: m.id,
        role: m.role,
        status: m.status,
        relationship: m.relationship,
        flat: presentFlat(m.flat),
      },
    }));
  }

  async getOne(tenant: TenantContext) {
    const s = await this.db.inSociety(tenant, (tx) =>
      tx.society.findUnique({ where: { id: tenant.societyId } }),
    );
    if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Society not found' });
    return {
      id: s.id,
      name: s.name,
      code: s.code,
      address: s.address,
      city: s.city,
      state: s.state,
      pincode: s.pincode,
      timezone: s.timezone,
      reopen_window_days: s.reopenWindowDays,
    };
  }

  /** The caller's own membership in one society, in any status (so a pending applicant can see "awaiting approval"). */
  async myMembership(userId: string, societyId: string) {
    const m = await this.db.asUser(userId, (tx) =>
      tx.membership.findFirst({ where: { userId, societyId }, include: { flat: flatSelect } }),
    );
    if (!m) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Membership not found' });
    return {
      id: m.id,
      role: m.role,
      status: m.status,
      relationship: m.relationship,
      flat: presentFlat(m.flat),
    };
  }
}
