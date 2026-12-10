import { IsIn, IsOptional } from 'class-validator';
import { PageQueryDto } from '../societies/societies.dto';

export const ACTIVITY_AREAS = ['complaints', 'parking', 'services', 'members', 'society'] as const;
export type ActivityArea = (typeof ACTIVITY_AREAS)[number];

export class ActivityQuery extends PageQueryDto {
  @IsOptional() @IsIn(ACTIVITY_AREAS) area?: ActivityArea;
}
