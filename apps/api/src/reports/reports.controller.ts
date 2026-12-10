import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { MembershipRole } from '@amigo/shared';
import { InSociety, Roles, Tenant } from '../common/decorators';
import type { TenantContext } from '../common/types';
import { ReportQuery } from './reports.dto';
import { ReportsService } from './reports.service';

/** Society reports for the office. `from` and `to` are days (YYYY-MM-DD) in the society's time zone. */
@ApiTags('reports')
@ApiBearerAuth()
@InSociety()
@Roles(MembershipRole.SOCIETY_ADMIN)
@Controller('admin/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('complaints')
  complaints(@Tenant() t: TenantContext, @Query() q: ReportQuery) {
    return this.reports.complaints(t, q);
  }

  @Get('providers')
  providers(@Tenant() t: TenantContext, @Query() q: ReportQuery) {
    return this.reports.providers(t, q);
  }

  @Get('parking')
  parking(@Tenant() t: TenantContext, @Query() q: ReportQuery) {
    return this.reports.parking(t, q);
  }

  @Get('participation')
  participation(@Tenant() t: TenantContext, @Query() q: ReportQuery) {
    return this.reports.participation(t, q);
  }
}
