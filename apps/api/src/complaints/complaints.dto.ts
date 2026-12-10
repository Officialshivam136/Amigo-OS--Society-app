import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ComplaintPriority, ComplaintStatus, CommentVisibility } from '@amigo/shared';
import { PageQueryDto } from '../societies/societies.dto';

const LOCATIONS = [
  'INSIDE_FLAT',
  'COMMON_AREA',
  'LIFT',
  'PARKING_AREA',
  'GARDEN',
  'OTHER',
] as const;
const PRIORITIES = Object.values(ComplaintPriority);
const STATUSES = Object.values(ComplaintStatus);
const toBool = ({ value }: { value: unknown }) => value === 'true' || value === true;

export class CreateComplaintDto {
  @IsUUID() category_id!: string;
  @IsString() @Length(3, 120) title!: string;
  @IsString() @Length(5, 2000) description!: string;
  @IsIn(LOCATIONS) location_type!: (typeof LOCATIONS)[number];
  @IsOptional() @IsString() @Length(1, 120) location_reference?: string;
  @IsIn(PRIORITIES) priority!: ComplaintPriority;
  @IsOptional() @IsISO8601() preferred_access_at?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsUUID('all', { each: true })
  attachment_ids?: string[];
}

export class ListComplaintsQuery extends PageQueryDto {
  @IsOptional() @IsIn(STATUSES) status?: ComplaintStatus;
  /** Resident-facing tabs. */
  @IsOptional() @IsIn(['open', 'in_progress', 'resolved', 'closed']) tab?:
    'open' | 'in_progress' | 'resolved' | 'closed';
  @IsOptional() @IsUUID() category_id?: string;
  @IsOptional() @IsIn(PRIORITIES) priority?: ComplaintPriority;
  @IsOptional() @IsUUID() building_id?: string;
  @IsOptional() @IsUUID() assignee_membership_id?: string;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @Transform(toBool) @IsBoolean() overdue?: boolean;
  @IsOptional() @Transform(toBool) @IsBoolean() unassigned?: boolean;
}

export class AddCommentDto {
  @IsString() @Length(1, 2000) body!: string;
  @IsOptional() @IsIn(Object.values(CommentVisibility)) visibility?: CommentVisibility;
}

export class AssignDto {
  @IsUUID() assignee_membership_id!: string;
}

export class ChangeStatusDto {
  @IsIn(STATUSES) status!: ComplaintStatus;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class ChangePriorityDto {
  @IsIn(PRIORITIES) priority!: ComplaintPriority;
}

export class ReopenDto {
  @IsString() @Length(3, 500) reason!: string;
}

export class FeedbackDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @IsString() @MaxLength(500) comment?: string;
}

export class AttachDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @IsUUID('all', { each: true })
  attachment_ids!: string[];
}

export class PresignDto {
  @IsString() @Length(1, 150) file_name!: string;
  @IsString() @MaxLength(60) content_type!: string;
  @Type(() => Number) @IsInt() @Min(1) size_bytes!: number;
}

export class CreateCategoryDto {
  @IsString() @Length(2, 60) name!: string;
}

export class UpdateCategoryDto {
  @IsOptional() @IsString() @Length(2, 60) name?: string;
  @IsOptional() @IsBoolean() is_active?: boolean;
}

export class UpdateSettingsDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(90) reopen_window_days?: number;
  @IsOptional() sla?: Record<string, unknown>;
  /** Days after RESOLVED before an unanswered complaint closes itself. null turns auto-close off. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) auto_close_days?: number | null;
}

export class AuditQuery extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(40) entity_type?: string;
  @IsOptional() @IsString() @MaxLength(60) entity_id?: string;
}
