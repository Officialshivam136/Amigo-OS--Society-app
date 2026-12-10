import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@amigo/db';
import { MembershipRole } from '@amigo/shared';
import { writeAudit } from '../audit/audit';
import { clampLimit, decodeCursor, Page, toPage } from '../common/page';
import type { RequestMeta, TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import type { CreateSlotDto, GenerateSlotsDto, ListSlotsQuery, UpdateSlotDto } from './parking.dto';

const include = {
  building: { select: { id: true, name: true } },
  flat: { select: { id: true, flatNumber: true, building: { select: { name: true } } } },
  vehicles: { select: { id: true, registrationNumber: true, vehicleType: true } },
} satisfies Prisma.ParkingSlotInclude;
type SlotRow = Prisma.ParkingSlotGetPayload<{ include: typeof include }>;

const present = (s: SlotRow) => ({
  id: s.id,
  slot_number: s.slotNumber,
  label: `${s.building.name} ${s.slotNumber}`,
  building: s.building,
  status: s.status,
  flat: s.flat ? { id: s.flat.id, label: `${s.flat.building.name} ${s.flat.flatNumber}` } : null,
  vehicle: s.vehicles[0]
    ? {
        id: s.vehicles[0].id,
        registration_number: s.vehicles[0].registrationNumber,
        vehicle_type: s.vehicles[0].vehicleType,
      }
    : null,
});

@Injectable()
export class SlotsService {
  constructor(private readonly db: DatabaseService) {}

  async list(t: TenantContext, q: ListSlotsQuery) {
    if (t.role !== MembershipRole.SOCIETY_ADMIN && t.role !== MembershipRole.SECURITY) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You do not have permission to do that.',
      });
    }
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    const and: Prisma.ParkingSlotWhereInput[] = [];
    if (q.building_id) and.push({ buildingId: q.building_id });
    if (q.flat_id) and.push({ assignedFlatId: q.flat_id });
    if (q.allocated !== undefined)
      and.push(q.allocated ? { assignedFlatId: { not: null } } : { assignedFlatId: null });
    if (q.q?.trim()) and.push({ slotNumber: { contains: q.q.trim(), mode: 'insensitive' } });
    const rows = await this.db.inSociety(t, (tx) =>
      tx.parkingSlot.findMany({
        where: { AND: and },
        include,
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      }),
    );
    const page = toPage(rows, limit);
    return new Page(page.items.map(present), page.nextCursor);
  }

  /** Slots allocated to the resident's own flat, with the vehicle parked in each. */
  async mine(t: TenantContext) {
    const rows = await this.db.inSociety(t, async (tx) => {
      const me = await tx.membership.findUniqueOrThrow({
        where: { id: t.membershipId },
        select: { flatId: true },
      });
      if (!me.flatId) return [];
      return tx.parkingSlot.findMany({
        where: { assignedFlatId: me.flatId, status: 'ACTIVE' },
        include,
        orderBy: { slotNumber: 'asc' },
      });
    });
    return rows.map(present);
  }

  private async assertFlat(tx: Prisma.TransactionClient, flatId: string) {
    const flat = await tx.flat.findFirst({
      where: { id: flatId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!flat) {
      throw new BadRequestException({
        code: 'INVALID_REFERENCE',
        message: 'That flat does not exist in this society.',
      });
    }
  }

  async create(t: TenantContext, dto: CreateSlotDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      if (
        !(await tx.building.findFirst({ where: { id: dto.building_id }, select: { id: true } }))
      ) {
        throw new BadRequestException({
          code: 'INVALID_REFERENCE',
          message: 'That building does not exist in this society.',
        });
      }
      if (dto.assigned_flat_id) await this.assertFlat(tx, dto.assigned_flat_id);
      const slotNumber = dto.slot_number.trim().toUpperCase();
      if (await tx.parkingSlot.findFirst({ where: { buildingId: dto.building_id, slotNumber } })) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'That slot already exists in this building.',
        });
      }
      const s = await tx.parkingSlot.create({
        data: {
          societyId: t.societyId,
          buildingId: dto.building_id,
          slotNumber,
          assignedFlatId: dto.assigned_flat_id ?? null,
        },
        include,
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'SLOT_CREATED',
        entityType: 'ParkingSlot',
        entityId: s.id,
        after: { slot: slotNumber },
        meta,
      });
      return present(s);
    });
  }

  /** Creates PREFIX-from .. PREFIX-to in one go. Existing numbers are skipped, so it is safe to run twice. */
  async generate(t: TenantContext, dto: GenerateSlotsDto, meta: RequestMeta) {
    if (dto.to < dto.from) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: '“to” must not be smaller than “from”.',
      });
    }
    const count = dto.to - dto.from + 1;
    if (count > 500) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'You can create at most 500 slots at once.',
      });
    }
    return this.db.inSociety(t, async (tx) => {
      if (
        !(await tx.building.findFirst({ where: { id: dto.building_id }, select: { id: true } }))
      ) {
        throw new BadRequestException({
          code: 'INVALID_REFERENCE',
          message: 'That building does not exist in this society.',
        });
      }
      const prefix = (dto.prefix ?? '').toUpperCase();
      const data = Array.from({ length: count }, (_, i) => ({
        societyId: t.societyId,
        buildingId: dto.building_id,
        slotNumber: `${prefix}${dto.from + i}`,
      }));
      const res = await tx.parkingSlot.createMany({ data, skipDuplicates: true });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'SLOTS_GENERATED',
        entityType: 'ParkingSlot',
        after: { requested: count, created: res.count },
        meta,
      });
      return { requested: count, created: res.count, skipped: count - res.count };
    });
  }

  async update(t: TenantContext, id: string, dto: UpdateSlotDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const s = await tx.parkingSlot.findFirst({ where: { id }, include });
      if (!s) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Parking slot not found' });
      const flatChanges =
        dto.assigned_flat_id !== undefined && dto.assigned_flat_id !== s.assignedFlatId;
      const statusChanges = dto.status !== undefined && dto.status !== s.status;
      if ((flatChanges || statusChanges) && s.vehicles.length) {
        throw new ConflictException({
          code: 'SLOT_IN_USE',
          message: `Vehicle ${s.vehicles[0].registrationNumber} is assigned to this slot. Remove it from the slot first.`,
        });
      }
      if (dto.assigned_flat_id) await this.assertFlat(tx, dto.assigned_flat_id);
      const row = await tx.parkingSlot.update({
        where: { id },
        data: {
          ...(dto.assigned_flat_id !== undefined ? { assignedFlatId: dto.assigned_flat_id } : {}),
          ...(dto.status ? { status: dto.status } : {}),
        },
        include,
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'SLOT_UPDATED',
        entityType: 'ParkingSlot',
        entityId: id,
        before: { flat: s.flat?.flatNumber ?? null, status: s.status },
        after: { flat: row.flat?.flatNumber ?? null, status: row.status },
        meta,
      });
      return present(row);
    });
  }
}
