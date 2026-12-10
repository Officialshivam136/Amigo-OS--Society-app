import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { MembershipRole } from '@amigo/shared';
import { InSociety, Roles, Tenant } from '../common/decorators';
import type { TenantContext } from '../common/types';
import { ActivityQuery } from './activity.dto';
import { ActivityService } from './activity.service';

@ApiTags('activity')
@ApiBearerAuth()
@InSociety()
@Controller()
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  /** The society office's feed of everything that happened, newest first. Admins only. */
  @Get('admin/activity')
  @Roles(MembershipRole.SOCIETY_ADMIN)
  list(@Tenant() t: TenantContext, @Query() q: ActivityQuery) {
    return this.activity.list(t, q);
  }
}
