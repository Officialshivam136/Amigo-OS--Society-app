import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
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
import { BookingStatus, MAX_AMOUNT_PAISE, TIME_WINDOWS, VerificationStatus } from '@amigo/shared';
import { INDIAN_MOBILE } from '../auth/auth.dto';
import { PageQueryDto } from '../societies/societies.dto';

const toBool = ({ value }: { value: unknown }) => value === 'true' || value === true;

// ───────────── residents ─────────────

export class CreateBookingDto {
  @IsUUID() category_id!: string;
  @IsString() @Length(10, 2000) description!: string;
  /** YYYY-MM-DD */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'preferred_date must be YYYY-MM-DD' })
  preferred_date?: string;
  @IsOptional() @IsIn([...TIME_WINDOWS]) preferred_window?: string;
  @IsOptional() @IsString() @Length(2, 500) access_instructions?: string;
  /** Ask a specific approved provider. Without it, the office picks one. */
  @IsOptional() @IsUUID() provider_id?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsUUID('all', { each: true })
  attachment_ids?: string[];
}

export class ListBookingsQuery extends PageQueryDto {
  @IsOptional() @IsIn(['active', 'completed', 'past']) tab?: 'active' | 'completed' | 'past';
  @IsOptional() @IsIn(Object.values(BookingStatus)) status?: BookingStatus;
  @IsOptional() @IsString() @MaxLength(20) q?: string;
  /** Office: only requests nobody holds yet. */
  @IsOptional() @Transform(toBool) @IsBoolean() unassigned?: boolean;
}

export class DirectoryQuery {
  @IsOptional() @IsUUID() category_id?: string;
}

export class ReasonDto {
  @IsString() @Length(3, 1000) reason!: string;
}

export class AssignBookingDto {
  @IsUUID() provider_id!: string;
}

export class SubmitQuotationDto {
  // Whole paise only: no fractions can ever be submitted.
  @IsInt() @Min(0) @Max(MAX_AMOUNT_PAISE) labour_paise!: number;
  @IsInt() @Min(0) @Max(MAX_AMOUNT_PAISE) material_paise!: number;
  @IsInt() @Min(0) @Max(MAX_AMOUNT_PAISE) tax_paise!: number;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsDateString() valid_until!: string;
}

export class CompleteBookingDto {
  @IsString() @Length(5, 2000) completion_notes!: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsUUID('all', { each: true })
  attachment_ids?: string[];
}

export class ResolveDisputeDto {
  @IsIn(['CLOSE', 'REWORK']) outcome!: 'CLOSE' | 'REWORK';
  @IsString() @Length(3, 1000) note!: string;
}

export class FeedbackDto {
  @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

export class BookingMessageDto {
  @IsString() @Length(1, 1000) body!: string;
}

export class AttachToBookingDto {
  @IsArray() @ArrayMaxSize(8) @IsUUID('all', { each: true }) attachment_ids!: string[];
}

// ───────────── office: providers and categories ─────────────

export class CreateProviderDto {
  @Matches(INDIAN_MOBILE, { message: 'mobile must be a valid Indian mobile number' })
  mobile!: string;
  @IsString() @Length(2, 100) contact_name!: string;
  @IsString() @Length(2, 120) business_name!: string;
  @IsOptional() @IsString() @MaxLength(300) coverage_note?: string;
  @IsArray() @ArrayMaxSize(20) @IsUUID('all', { each: true }) category_ids!: string[];
}

export class UpdateProviderDto {
  @IsOptional() @IsString() @Length(2, 120) business_name?: string;
  @IsOptional() @IsString() @Length(2, 100) contact_name?: string;
  @IsOptional() @IsString() @MaxLength(300) coverage_note?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsUUID('all', { each: true }) category_ids?: string[];
}

export class VerifyProviderDto {
  @IsIn([VerificationStatus.VERIFIED, VerificationStatus.REJECTED]) status!:
    'VERIFIED' | 'REJECTED';
  @IsString() @Length(3, 500) note!: string;
}

export class SetActiveDto {
  @IsBoolean() active!: boolean;
}

export class SetAvailabilityDto {
  @IsBoolean() is_available!: boolean;
  @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class CreateServiceCategoryDto {
  @IsString() @Length(2, 60) name!: string;
}

export class UpdateServiceCategoryDto {
  @IsOptional() @IsString() @Length(2, 60) name?: string;
  @IsOptional() @IsBoolean() is_active?: boolean;
}

export class ReasonOptionalDto {
  @IsOptional() @IsString() @MaxLength(1000) reason?: string;
}

export class AdminProviderQuery {
  @IsOptional() @IsIn(['ACTIVE', 'INACTIVE', 'PENDING', 'VERIFIED', 'REJECTED']) status?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
}
