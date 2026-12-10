import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Auth, Meta, PlatformAdminOnly } from '../common/decorators';
import type { AuthContext, RequestMeta } from '../common/types';
import {
  AddPersonDto,
  CreateSocietyDto,
  SetAdminStatusDto,
  UpdateSocietyDetailsDto,
  UpdateSocietyStatusDto,
} from './platform.dto';
import { PlatformService } from './platform.service';

/** Amigo staff only. Deliberately has no endpoint that reads complaint, case or booking content. */
@ApiTags('platform')
@ApiBearerAuth()
@PlatformAdminOnly()
@Controller('platform')
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get('overview')
  overview() {
    return this.platform.overview();
  }

  @Get('societies')
  list() {
    return this.platform.list();
  }

  @Post('societies')
  create(@Auth() auth: AuthContext, @Body() dto: CreateSocietyDto, @Meta() meta: RequestMeta) {
    return this.platform.createSociety(dto, auth.userId, meta);
  }

  @Get('societies/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.platform.getSociety(id);
  }

  @Patch('societies/:id')
  setStatus(
    @Auth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSocietyStatusDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.platform.setStatus(id, dto.status, auth.userId, meta);
  }

  @Patch('societies/:id/details')
  details(
    @Auth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSocietyDetailsDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.platform.updateDetails(id, dto, auth.userId, meta);
  }

  @Post('societies/:id/admins')
  addAdmin(
    @Auth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddPersonDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.platform.addAdmin(id, dto, auth.userId, meta);
  }

  @Patch('societies/:id/admins/:membershipId')
  setAdminStatus(
    @Auth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @Body() dto: SetAdminStatusDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.platform.setAdminStatus(id, membershipId, dto.status, auth.userId, meta);
  }

  @Get('admins')
  admins(@Auth() auth: AuthContext) {
    return this.platform.listPlatformAdmins(auth.userId);
  }

  @Post('admins')
  addPlatformAdmin(
    @Auth() auth: AuthContext,
    @Body() dto: AddPersonDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.platform.addPlatformAdmin(dto, auth.userId, meta);
  }

  @Delete('admins/:userId')
  removePlatformAdmin(
    @Auth() auth: AuthContext,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Meta() meta: RequestMeta,
  ) {
    return this.platform.removePlatformAdmin(userId, auth.userId, meta);
  }
}
