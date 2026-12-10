import { Type } from 'class-transformer';
import {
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
} from 'class-validator';

export class PageQueryDto {
  @IsOptional() @IsString() @MaxLength(100) cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class ValidateInvitationDto {
  @IsString() @Length(4, 20) code!: string;
}

export class JoinSocietyDto {
  @IsString() @Length(4, 20) code!: string;
  /** Required only when the invitation is not tied to a specific flat. */
  @IsOptional() @IsUUID() flat_id?: string;
  @IsOptional() @IsIn(['OWNER', 'TENANT', 'FAMILY_MEMBER']) relationship?: string;
  @IsOptional() @IsString() @Length(2, 80) name?: string;
}

export class ListMembershipsQueryDto extends PageQueryDto {
  @IsOptional() @IsIn(['PENDING', 'ACTIVE', 'REJECTED', 'SUSPENDED']) status?: string;
  @IsOptional()
  @IsIn(['RESIDENT', 'MAINTENANCE_STAFF', 'SECURITY', 'SOCIETY_ADMIN', 'PROVIDER'])
  role?: string;
}

export class DecideMembershipDto {
  @IsIn(['ACTIVE', 'REJECTED', 'SUSPENDED']) status!: 'ACTIVE' | 'REJECTED' | 'SUSPENDED';
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

export class CreateBuildingDto {
  @IsString() @Length(1, 60) name!: string;
  @Matches(/^[A-Za-z0-9-]{1,12}$/, { message: 'code must be 1-12 letters, digits or dashes' })
  code!: string;
}

export class CreateFlatDto {
  @IsUUID() building_id!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(200) floor_number!: number;
  @IsString() @Length(1, 12) flat_number!: string;
}

export class GenerateFlatsDto {
  @Type(() => Number) @IsInt() @Min(0) @Max(200) from_floor!: number;
  @Type(() => Number) @IsInt() @Min(0) @Max(200) to_floor!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(50) flats_per_floor!: number;
}

export class ListFlatsQueryDto extends PageQueryDto {
  @IsOptional() @IsUUID() building_id?: string;
}

export class CreateInvitationDto {
  @IsIn(['RESIDENT', 'MAINTENANCE_STAFF', 'SECURITY']) role!:
    'RESIDENT' | 'MAINTENANCE_STAFF' | 'SECURITY';
  @IsOptional() @IsUUID() flat_id?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(500) max_uses!: number;
  @Type(() => Number) @IsInt() @Min(1) @Max(90) expires_in_days!: number;
}
