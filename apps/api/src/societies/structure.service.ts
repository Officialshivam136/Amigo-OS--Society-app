import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { MembershipRole } from '@amigo/shared';
import { writeAudit } from '../audit/audit';
import { clampLimit, decodeCursor, Page, toPage } from '../common/page';
import type { RequestMeta, TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import type {
  CreateBuildingDto,
  CreateFlatDto,
  GenerateFlatsDto,
  ListFlatsQueryDto,
} from './societies.dto';

const MAX_GENERATED = 500;

@Injectable()
export class StructureService {
  constructor(private readonly db: DatabaseService) {}

  listBuildings(t: TenantContext) {
    return this.db
      .inSociety(t, (tx) =>
        tx.building.findMany({
          orderBy: { name: 'asc' },
          include: { _count: { select: { flats: true } } },
        }),
      )
      .then((rows) =>
        rows.map((b) => ({ id: b.id, name: b.name, code: b.code, flat_count: b._count.flats })),
      );
  }

  async createBuilding(t: TenantContext, dto: CreateBuildingDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const b = await tx.building.create({
        data: { societyId: t.societyId, name: dto.name.trim(), code: dto.code.toUpperCase() },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'BUILDING_CREATED',
        entityType: 'Building',
        entityId: b.id,
        after: { name: b.name, code: b.code },
        meta,
      });
      return { id: b.id, name: b.name, code: b.code, flat_count: 0 };
    });
  }

  async createFlat(t: TenantContext, dto: CreateFlatDto, meta: RequestMeta) {
    return this.db.inSociety(t, async (tx) => {
      const building = await tx.building.findFirst({ where: { id: dto.building_id } });
      if (!building)
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Building not found' });
      const f = await tx.flat.create({
        data: {
          societyId: t.societyId,
          buildingId: building.id,
          floorNumber: dto.floor_number,
          flatNumber: dto.flat_number.trim(),
        },
      });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'FLAT_CREATED',
        entityType: 'Flat',
        entityId: f.id,
        after: { building: building.code, flat: f.flatNumber },
        meta,
      });
      return {
        id: f.id,
        building_id: f.buildingId,
        floor_number: f.floorNumber,
        flat_number: f.flatNumber,
      };
    });
  }

  /** Creates e.g. floors 1-10 x 4 flats = 101..104, 201..204 ... Existing flat numbers are skipped, so it is safe to re-run. */
  async generateFlats(
    t: TenantContext,
    buildingId: string,
    dto: GenerateFlatsDto,
    meta: RequestMeta,
  ) {
    if (dto.to_floor < dto.from_floor) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'to_floor must be at least from_floor',
      });
    }
    const total = (dto.to_floor - dto.from_floor + 1) * dto.flats_per_floor;
    if (total > MAX_GENERATED) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: `That would create ${total} flats. The limit is ${MAX_GENERATED} per request.`,
      });
    }
    return this.db.inSociety(t, async (tx) => {
      const building = await tx.building.findFirst({ where: { id: buildingId } });
      if (!building)
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Building not found' });

      const data: {
        societyId: string;
        buildingId: string;
        floorNumber: number;
        flatNumber: string;
      }[] = [];
      for (let floor = dto.from_floor; floor <= dto.to_floor; floor++) {
        for (let i = 1; i <= dto.flats_per_floor; i++) {
          const n = String(i).padStart(2, '0');
          data.push({
            societyId: t.societyId,
            buildingId,
            floorNumber: floor,
            flatNumber: floor === 0 ? `G${n}` : `${floor}${n}`,
          });
        }
      }
      const res = await tx.flat.createMany({ data, skipDuplicates: true });
      await writeAudit(tx, {
        societyId: t.societyId,
        actorId: t.userId,
        action: 'FLATS_GENERATED',
        entityType: 'Building',
        entityId: buildingId,
        after: { requested: data.length, created: res.count, ...dto },
        meta,
      });
      return { requested: data.length, created: res.count, skipped: data.length - res.count };
    });
  }

  /** Admins see every flat; everyone else sees only the flat attached to their own membership. */
  async listFlats(t: TenantContext, q: ListFlatsQueryDto) {
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    const rows = await this.db.inSociety(t, async (tx) => {
      const own =
        t.role === MembershipRole.SOCIETY_ADMIN
          ? undefined
          : ((
              await tx.membership.findUnique({
                where: { id: t.membershipId },
                select: { flatId: true },
              })
            )?.flatId ?? 'none');
      return tx.flat.findMany({
        where: {
          buildingId: q.building_id,
          ...(own === undefined ? {} : { id: own }),
        },
        orderBy: { id: 'asc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        include: { building: { select: { id: true, name: true, code: true } } },
      });
    });
    const page = toPage(rows, limit);
    return new Page(
      page.items.map((f) => ({
        id: f.id,
        floor_number: f.floorNumber,
        flat_number: f.flatNumber,
        status: f.status,
        building: f.building,
      })),
      page.nextCursor,
    );
  }

  async dashboard(t: TenantContext) {
    return this.db.inSociety(t, async (tx) => {
      const [buildings, flats, activeResidents, pending] = await Promise.all([
        tx.building.count(),
        tx.flat.count({ where: { status: 'ACTIVE' } }),
        tx.membership.count({ where: { role: 'RESIDENT', status: 'ACTIVE' } }),
        tx.membership.count({ where: { status: 'PENDING' } }),
      ]);
      return {
        buildings,
        total_flats: flats,
        registered_residents: activeResidents,
        pending_memberships: pending,
      };
    });
  }
}
