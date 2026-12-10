import { Transform } from 'class-transformer';
import { IsBoolean, IsISO8601, IsOptional, IsString, Length, ValidateIf } from 'class-validator';
import { PageQueryDto } from '../societies/societies.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateAnnouncementDto {
  @Transform(trim) @IsString() @Length(3, 120) title!: string;
  @Transform(trim) @IsString() @Length(1, 4000) body!: string;
  @IsOptional() @IsBoolean() important?: boolean;
  /** When it stops showing. Leave out to show it until withdrawn. */
  @IsOptional() @IsISO8601() expires_at?: string;
}

export class UpdateAnnouncementDto {
  @IsOptional() @Transform(trim) @IsString() @Length(3, 120) title?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(1, 4000) body?: string;
  @IsOptional() @IsBoolean() important?: boolean;
  /** null clears the end date. */
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsISO8601() expires_at?: string | null;
}

export class AdminAnnouncementsQuery extends PageQueryDto {}
