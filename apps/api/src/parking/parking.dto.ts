import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  CommentVisibility,
  ContactPreference,
  ParkingCategory,
  ParkingReportStatus,
  VehicleType,
} from '@amigo/shared';
import { PageQueryDto } from '../societies/societies.dto';

const toBool = ({ value }: { value: unknown }) => value === 'true' || value === true;
const CATEGORIES = Object.values(ParkingCategory);
const STATUSES = Object.values(ParkingReportStatus);
const SLOT_NUMBER = /^[A-Za-z0-9][A-Za-z0-9 ./-]{0,19}$/;

// ───── vehicles ─────

export class RegisterVehicleDto {
  @IsString() @Length(4, 20) registration_number!: string;
  @IsIn(Object.values(VehicleType)) vehicle_type!: VehicleType;
  @IsOptional() @IsString() @Length(1, 60) make_model?: string;
  @IsOptional() @IsString() @Length(1, 30) colour?: string;
  /** Admins only: register on behalf of this resident. */
  @IsOptional() @IsUUID() owner_membership_id?: string;
}

export class UpdateVehicleDto {
  @IsOptional() @IsIn(Object.values(VehicleType)) vehicle_type?: VehicleType;
  @IsOptional() @IsString() @Length(1, 60) make_model?: string;
  @IsOptional() @IsString() @Length(1, 30) colour?: string;
  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?: 'ACTIVE' | 'INACTIVE';
  /** Admins only. null removes the vehicle from its slot. */
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() assigned_slot_id?: string | null;
}

export class ListVehiclesQuery extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(20) q?: string;
  @IsOptional() @IsUUID() flat_id?: string;
  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?: 'ACTIVE' | 'INACTIVE';
}

// ───── slots ─────

export class CreateSlotDto {
  @IsUUID() building_id!: string;
  @Matches(SLOT_NUMBER, { message: 'slot_number must be 1-20 letters, digits, space, . / or -' })
  slot_number!: string;
  @IsOptional() @IsUUID() assigned_flat_id?: string;
}

export class GenerateSlotsDto {
  @IsUUID() building_id!: string;
  @IsOptional() @Matches(/^[A-Za-z0-9-]{0,10}$/) prefix?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(9999) from!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(9999) to!: number;
}

export class UpdateSlotDto {
  /** null = unallocate. */
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() assigned_flat_id?: string | null;
  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?: 'ACTIVE' | 'INACTIVE';
}

export class ListSlotsQuery extends PageQueryDto {
  @IsOptional() @IsUUID() building_id?: string;
  @IsOptional() @IsUUID() flat_id?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() allocated?: boolean;
  @IsOptional() @IsString() @MaxLength(20) q?: string;
}

// ───── reports ─────

export class CreateParkingReportDto {
  @IsIn(CATEGORIES) category!: ParkingCategory;
  @IsString() @Length(3, 200) location!: string;
  @IsString() @Length(5, 2000) description!: string;
  /** Plate of the vehicle involved, if known. Matched to registered vehicles by the server. */
  @IsOptional() @IsString() @Length(4, 20) vehicle_registration?: string;
  @IsOptional() @IsIn(Object.values(ContactPreference)) contact_preference?: ContactPreference;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsUUID('all', { each: true })
  attachment_ids?: string[];
}

export class ListParkingReportsQuery extends PageQueryDto {
  @IsOptional() @IsIn(['open', 'resolved', 'closed']) tab?: 'open' | 'resolved' | 'closed';
  @IsOptional() @IsIn(STATUSES) status?: ParkingReportStatus;
  @IsOptional() @IsIn(CATEGORIES) category?: ParkingCategory;
  @IsOptional() @IsString() @MaxLength(40) q?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() unassigned?: boolean;
  @IsOptional() @IsUUID() assignee_membership_id?: string;
}

export class AssignReportDto {
  @IsUUID() assignee_membership_id!: string;
}

export class ChangeReportStatusDto {
  @IsIn(STATUSES) status!: ParkingReportStatus;
  /** Required for reject, resolve (the findings) and sending a resolved report back. */
  @IsOptional() @IsString() @MaxLength(1000) reason?: string;
}

export class AddReportCommentDto {
  @IsString() @Length(1, 2000) body!: string;
  @IsOptional() @IsIn(Object.values(CommentVisibility)) visibility?: CommentVisibility;
}

export class AttachToReportDto {
  @IsArray() @ArrayMaxSize(8) @IsUUID('all', { each: true }) attachment_ids!: string[];
}
