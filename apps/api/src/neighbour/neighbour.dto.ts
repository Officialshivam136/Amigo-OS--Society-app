import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from 'class-validator';
import {
  CommentVisibility,
  Confidentiality,
  NeighbourCaseStatus,
  NeighbourCategory,
} from '@amigo/shared';
import { PageQueryDto } from '../societies/societies.dto';

const toBool = ({ value }: { value: unknown }) => value === 'true' || value === true;

export class CreateNeighbourCaseDto {
  @IsIn(Object.values(NeighbourCategory)) category!: NeighbourCategory;
  @IsString() @Length(10, 3000) description!: string;
  /** The flat the concern is about, where known. */
  @IsOptional() @IsUUID() subject_flat_id?: string;
  @IsOptional() @IsString() @Length(2, 200) location_note?: string;
  @IsOptional() @IsIn(Object.values(Confidentiality)) confidentiality?: Confidentiality;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsUUID('all', { each: true })
  attachment_ids?: string[];
}

export class ListNeighbourCasesQuery extends PageQueryDto {
  @IsOptional() @IsIn(['open', 'resolved', 'closed']) tab?: 'open' | 'resolved' | 'closed';
  @IsOptional() @IsIn(Object.values(NeighbourCaseStatus)) status?: NeighbourCaseStatus;
  /** Matches the case number only. Case text is never searchable. */
  @IsOptional() @IsString() @MaxLength(20) q?: string;
  /** Handlers: only the intake queue. */
  @IsOptional() @Transform(toBool) @IsBoolean() unassigned?: boolean;
  /** Handlers: only cases assigned to me. */
  @IsOptional() @Transform(toBool) @IsBoolean() mine?: boolean;
}

export class AssignNeighbourCaseDto {
  @IsUUID() assignee_membership_id!: string;
}

export class ChangeNeighbourStatusDto {
  @IsIn(Object.values(NeighbourCaseStatus)) status!: NeighbourCaseStatus;
  @IsOptional() @IsString() @MaxLength(1000) reason?: string;
}

export class ResolveNeighbourCaseDto {
  @IsString() @Length(5, 2000) resolution!: string;
}

export class AddNeighbourCommentDto {
  @IsString() @Length(1, 2000) body!: string;
  @IsOptional() @IsIn(Object.values(CommentVisibility)) visibility?: CommentVisibility;
}

export class AttachToNeighbourCaseDto {
  @IsArray() @ArrayMaxSize(8) @IsUUID('all', { each: true }) attachment_ids!: string[];
}

export class FlatOptionsQuery {
  @IsString() @Length(1, 20) q!: string;
}

export class SetHandlerDto {
  @IsBoolean() enabled!: boolean;
}
