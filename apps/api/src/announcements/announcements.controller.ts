import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { MembershipRole } from '@amigo/shared';
import { InSociety, Meta, Roles, Tenant } from '../common/decorators';
import type { RequestMeta, TenantContext } from '../common/types';
import { PageQueryDto } from '../societies/societies.dto';
import {
  AdminAnnouncementsQuery,
  CreateAnnouncementDto,
  UpdateAnnouncementDto,
} from './announcements.dto';
import { AnnouncementsService } from './announcements.service';

const { SOCIETY_ADMIN } = MembershipRole;

@ApiTags('announcements')
@ApiBearerAuth()
@InSociety()
@Controller()
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  /** The society notice board: current announcements, important ones first. Any member. */
  @Get('announcements')
  list(@Tenant() t: TenantContext, @Query() q: PageQueryDto) {
    return this.announcements.listLive(t, q);
  }

  @Get('announcements/:id')
  get(@Tenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.announcements.getLive(t, id);
  }

  @Get('admin/announcements')
  @Roles(SOCIETY_ADMIN)
  listAll(@Tenant() t: TenantContext, @Query() q: AdminAnnouncementsQuery) {
    return this.announcements.listAll(t, q);
  }

  /** Publishes now and sends an alert to every resident. */
  @Post('admin/announcements')
  @Roles(SOCIETY_ADMIN)
  create(
    @Tenant() t: TenantContext,
    @Body() dto: CreateAnnouncementDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.announcements.create(t, dto, meta);
  }

  /** Corrects the text or end date. Does not send a second alert. */
  @Patch('admin/announcements/:id')
  @Roles(SOCIETY_ADMIN)
  update(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAnnouncementDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.announcements.update(t, id, dto, meta);
  }

  @Post('admin/announcements/:id/withdraw')
  @HttpCode(200)
  @Roles(SOCIETY_ADMIN)
  withdraw(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Meta() meta: RequestMeta,
  ) {
    return this.announcements.withdraw(t, id, meta);
  }
}
