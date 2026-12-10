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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { MembershipRole } from '@amigo/shared';
import { Meta, Roles, Tenant } from '../common/decorators';
import type { RequestMeta, TenantContext } from '../common/types';
import { InvitationsService } from './invitations.service';
import { MembershipsService } from './memberships.service';
import {
  CreateBuildingDto,
  CreateFlatDto,
  CreateInvitationDto,
  DecideMembershipDto,
  GenerateFlatsDto,
  ListFlatsQueryDto,
  ListMembershipsQueryDto,
  PageQueryDto,
} from './societies.dto';
import { StructureService } from './structure.service';

/**
 * Society administration. The society comes from the X-Society-Id header and is only honoured when the caller
 * is an ACTIVE SOCIETY_ADMIN there (see TenantGuard / RolesGuard).
 */
@ApiTags('admin')
@ApiBearerAuth()
@Roles(MembershipRole.SOCIETY_ADMIN)
@Controller()
export class AdminController {
  constructor(
    private readonly structure: StructureService,
    private readonly invitations: InvitationsService,
    private readonly memberships: MembershipsService,
  ) {}

  @Get('admin/dashboard')
  dashboard(@Tenant() t: TenantContext) {
    return this.structure.dashboard(t);
  }

  // ---- buildings & flats ----
  @Get('admin/buildings')
  buildings(@Tenant() t: TenantContext) {
    return this.structure.listBuildings(t);
  }

  @Post('admin/buildings')
  createBuilding(
    @Tenant() t: TenantContext,
    @Body() dto: CreateBuildingDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.structure.createBuilding(t, dto, meta);
  }

  @Get('admin/flats')
  flats(@Tenant() t: TenantContext, @Query() q: ListFlatsQueryDto) {
    return this.structure.listFlats(t, q);
  }

  @Post('admin/flats')
  createFlat(@Tenant() t: TenantContext, @Body() dto: CreateFlatDto, @Meta() meta: RequestMeta) {
    return this.structure.createFlat(t, dto, meta);
  }

  @Post('admin/buildings/:buildingId/flats/generate')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Create many flats at once (e.g. floors 1-10, 4 per floor). Safe to re-run.',
  })
  generateFlats(
    @Tenant() t: TenantContext,
    @Param('buildingId', ParseUUIDPipe) buildingId: string,
    @Body() dto: GenerateFlatsDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.structure.generateFlats(t, buildingId, dto, meta);
  }

  // ---- invitations ----
  @Get('admin/invitations')
  listInvitations(@Tenant() t: TenantContext, @Query() q: PageQueryDto) {
    return this.invitations.list(t, q);
  }

  @Post('admin/invitations')
  createInvitation(
    @Tenant() t: TenantContext,
    @Body() dto: CreateInvitationDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.invitations.create(t, dto, meta);
  }

  @Post('admin/invitations/:id/revoke')
  @HttpCode(200)
  revokeInvitation(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Meta() meta: RequestMeta,
  ) {
    return this.invitations.revoke(t, id, meta);
  }

  // ---- memberships ----
  @Get('memberships')
  @ApiOperation({ summary: 'Residents and staff of the society, filterable by status and role' })
  listMemberships(@Tenant() t: TenantContext, @Query() q: ListMembershipsQueryDto) {
    return this.memberships.list(t, q);
  }

  @Patch('memberships/:id')
  @ApiOperation({ summary: 'Approve or reject an applicant, or suspend / reinstate a member' })
  decide(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideMembershipDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.memberships.decide(t, id, dto.status, dto.reason, meta);
  }
}
