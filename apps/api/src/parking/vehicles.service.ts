import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@amigo/db';
import { MembershipRole, isPlausibleRegistration, normalizeRegistration } from '@amigo/shared';
import { writeAudit } from '../audit/audit';
import { clampLimit, decodeCursor, Page, toPage } from '../common/page';
import type { RequestMeta, TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import type { ListVehiclesQuery, RegisterVehicleDto, UpdateVehicleDto } from './parking.dto';

const MAX_VEHICLES_PER_PERSON = 10;

const include = {
  owner: { select: { id: true, user: { select: { name: true } } } },
  flat: { select: { flatNumber: true, building: { select: { name: true } } } },
  slot: { select: { id: true, slotNumber: true, building: { select: { name: true } } } },
} satisfies Prisma.VehicleInclude;
type VehicleRow = Prisma.VehicleGetPayload<{ include: typeof include }>;

const forbidden = () =>
  new ForbiddenException({ code: 'FORBIDDEN', message: 'You do not have permission to do that.' });
const notFound = () => new NotFoundException({ code: 'NOT_FOUND', message: 'Vehicle not found' });
export const flatLabel = (f: { flatNumber: string; building: { name: string } } | null) =>
  f ? `${f.building.name} ${f.flatNumber}` : null;

@Injectable()
export class VehiclesService {
  constructor(private readonly db: DatabaseService) {}

  private present(t: TenantContext, v: VehicleRow) {
    const staff = t.role !== MembershipRole.RESIDENT;
    return {
      id: v.id,
      registration_number: v.registrationNumber,
      vehicle_type: v.vehicleType,
      make_model: v.makeModel,
      colour: v.colour,
      status: v.status,
      flat: flatLabel(v.flat),
      ...(staff ? { flat_id: v.flatId } : {}),
      slot: v.slot
        ? { id: v.slot.id, label: `${v.slot.building.name} ${v.slot.slotNumber}` }
        : null,
      ...(staff ? { owner: { membership_id: v.owner.id, name: v.owner.user.name } } : {}),
    };
  }

  async register(t: TenantContext, dto: RegisterVehicleDto, meta: RequestMeta) {
    const isAdmin = t.role === MembershipRole.SOCIETY_ADMIN;
    if (!isAdmin && t.role !== MembershipRole.RESIDENT) throw forbidden();
    if (!isAdmin && dto.owner_membership_id) throw forbidden();
    const registration = normalizeRegistration(dto.registration_number);
    if (!isPlausibleRegistration(registration)) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'That does not look like a vehicle registration number (for example MH12AB1234).',
      });
    }

    return this.db.inSociety(t, async (tx) => {
      const ownerId = isAdmin ? dto.owner_membership_id : t.membershipId;
      if (!ownerId) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Choose which resident owns this vehicle.',
        });
      }
      const owner = await tx.membership.findFirst({
        where: { id: ownerId, role: 'RESIDENT', status: 'ACTIVE' },
        select: { id: true, flatId: true },
      });
      if (!owner) {
        throw new BadRequestException({
          code: 'INVALID_REFERENCE',
          message: 'That resident does not exist in this society.',
        });
      }
      if (!owner.flatId) {
        throw new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'A vehicle must belong to a resident who has a flat.',
        });
      }
      const count = await tx.vehicle.count({
        where: { ownerMembershipId: owner.id, status: 'ACTIVE' },
      });
      if (count >= MAX_VEHICLES_PER_PERSON) {
        throw new BadRequestException({
          code: 'LIMIT_REACHED',
          message: `You can register up to ${MAX_VEHICLES_PER_PERSON} vehicles.`,
        });
      }

      const existing = await tx.vehicle.findUnique({
        where: {
          societyId_registrationNumber: {
            societyId: t.societyId,
            registrationNumber: registration,
          },
        },
      });
      if (existing?.status === 'ACTIVE') {
        throw new ConflictException({
          code: 'DUPLICATE_VEHICLE',
          message: 'A vehicle with this registration number is already registered in this society.',
        });
      }
      const data = {
        ownerMembershipId: owner.id,
        flatId: owner.flatId,
        vehicleType: dto.vehicle_type,
        makeModel: dto.make_model?.trim() || null,
        colour: dto.colour?.trim() || null,
        status: 'ACTIVE' as const,
        assignedSlotId: null,
      };
      // A deactivated record (sold, moved out) is taken over by the new registration rather than blocking it.
      const row = existing
        ? await tx.vehicle.update({ where: { id: existing.id }, data, include })
        : await tx.vehicle.create({
            data: { societyId: t.societyId, registrationNumber: registration, ...data },
            include,
          });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'VEHICLE_REGISTERED',
        entityType: 'Vehicle',
        entityId: row.id,
        after: {
          registration_number: registration,
          flat: flatLabel(row.flat),
          reactivated: !!existing,
        },
        meta,
      });
      return this.present(t, row);
    });
  }

  async list(t: TenantContext, q: ListVehiclesQuery) {
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    const and: Prisma.VehicleWhereInput[] = [];
    if (t.role === MembershipRole.RESIDENT) and.push({ ownerMembershipId: t.membershipId });
    else if (t.role === MembershipRole.SECURITY) and.push({ status: 'ACTIVE' });
    else if (t.role !== MembershipRole.SOCIETY_ADMIN) throw forbidden();
    if (q.status && t.role !== MembershipRole.SECURITY) and.push({ status: q.status });
    if (q.flat_id) and.push({ flatId: q.flat_id });
    if (q.q?.trim()) {
      and.push({
        registrationNumber: { contains: normalizeRegistration(q.q), mode: 'insensitive' },
      });
    }
    const rows = await this.db.inSociety(t, (tx) =>
      tx.vehicle.findMany({
        where: { AND: and },
        include,
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      }),
    );
    const page = toPage(rows, limit);
    return new Page(
      page.items.map((v) => this.present(t, v)),
      page.nextCursor,
    );
  }

  async update(t: TenantContext, id: string, dto: UpdateVehicleDto, meta: RequestMeta) {
    const isAdmin = t.role === MembershipRole.SOCIETY_ADMIN;
    if (!isAdmin && t.role !== MembershipRole.RESIDENT) throw forbidden();
    if (!isAdmin && dto.assigned_slot_id !== undefined) throw forbidden(); // slots are the office's to allocate

    return this.db.inSociety(t, async (tx) => {
      const v = await tx.vehicle.findFirst({
        where: { id, ...(isAdmin ? {} : { ownerMembershipId: t.membershipId }) },
        include,
      });
      if (!v) throw notFound();

      const data: Prisma.VehicleUncheckedUpdateInput = {};
      if (dto.vehicle_type) data.vehicleType = dto.vehicle_type;
      if (dto.make_model !== undefined) data.makeModel = dto.make_model.trim() || null;
      if (dto.colour !== undefined) data.colour = dto.colour.trim() || null;
      if (dto.status) {
        data.status = dto.status;
        if (dto.status === 'INACTIVE') data.assignedSlotId = null; // a retired vehicle frees its slot
      }
      if (dto.assigned_slot_id !== undefined && dto.status !== 'INACTIVE') {
        if (v.status !== 'ACTIVE') {
          throw new ConflictException({
            code: 'VEHICLE_INACTIVE',
            message: 'This vehicle is not active.',
          });
        }
        if (dto.assigned_slot_id === null) {
          data.assignedSlotId = null;
        } else {
          const slot = await tx.parkingSlot.findFirst({
            where: { id: dto.assigned_slot_id },
            include: { vehicles: { select: { id: true } } },
          });
          if (!slot || slot.status !== 'ACTIVE') {
            throw new BadRequestException({
              code: 'INVALID_REFERENCE',
              message: 'That parking slot does not exist or is not in use.',
            });
          }
          if (!slot.assignedFlatId || slot.assignedFlatId !== v.flatId) {
            throw new BadRequestException({
              code: 'SLOT_NOT_ALLOWED',
              message:
                'That slot is not allocated to this vehicle’s flat. Allocate the slot to the flat first.',
            });
          }
          if (slot.vehicles.some((o) => o.id !== v.id)) {
            throw new ConflictException({
              code: 'SLOT_TAKEN',
              message: 'Another vehicle is already assigned to that slot.',
            });
          }
          data.assignedSlotId = slot.id;
        }
      }
      if (!Object.keys(data).length) return this.present(t, v);

      const row = await tx.vehicle.update({ where: { id }, data, include });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'VEHICLE_UPDATED',
        entityType: 'Vehicle',
        entityId: id,
        before: { status: v.status, slot: v.slot?.slotNumber ?? null },
        after: { status: row.status, slot: row.slot?.slotNumber ?? null },
        meta,
      });
      return this.present(t, row);
    });
  }
}
