import { IsOptional, IsString, Matches } from 'class-validator';

export class ReportQuery {
  /** First day, YYYY-MM-DD in the society's time zone. Defaults to 29 days before `to`. */
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  /** Last day, included. Defaults to today. */
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
}
