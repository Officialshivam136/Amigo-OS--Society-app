import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth, InSociety, Meta, Tenant } from '../common/decorators';
import type { AuthContext, RequestMeta, TenantContext } from '../common/types';
import { InvitationsService } from './invitations.service';
import { MembershipsService } from './memberships.service';
import { JoinSocietyDto, ListFlatsQueryDto, ValidateInvitationDto } from './societies.dto';
import { SocietiesService } from './societies.service';
import { StructureService } from './structure.service';

@ApiTags('societies')
@ApiBearerAuth()
@Controller()
export class SocietiesController {
  constructor(
    private readonly societies: SocietiesService,
    private readonly memberships: MembershipsService,
    private readonly invitations: InvitationsService,
    private readonly structure: StructureService,
  ) {}

  @Get('societies')
  @ApiOperation({ summary: 'Societies the signed-in user belongs to or has applied to' })
  list(@Auth() auth: AuthContext) {
    return this.societies.listMine(auth.userId);
  }

  @Post('invitations/validate')
  @HttpCode(200)
  @ApiOperation({ summary: 'Check an invitation code and preview the society it opens' })
  validate(@Auth() auth: AuthContext, @Body() dto: ValidateInvitationDto) {
    return this.invitations.preview(auth.userId, dto.code);
  }

  @Get('societies/:societyId')
  @InSociety()
  @ApiOperation({ summary: 'Society details (members only)' })
  getOne(@Tenant() t: TenantContext) {
    return this.societies.getOne(t);
  }

  @Get('societies/:societyId/memberships/me')
  @ApiOperation({ summary: "The caller's own membership, including while pending approval" })
  mine(@Auth() auth: AuthContext, @Param('societyId', ParseUUIDPipe) societyId: string) {
    return this.societies.myMembership(auth.userId, societyId);
  }

  @Post('societies/:societyId/memberships')
  @ApiOperation({ summary: 'Apply to join a society with an invitation code' })
  join(
    @Auth() auth: AuthContext,
    @Param('societyId', ParseUUIDPipe) societyId: string,
    @Body() dto: JoinSocietyDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.memberships.requestJoin(auth.userId, societyId, dto, meta);
  }

  @Get('societies/:societyId/buildings')
  @InSociety()
  buildings(@Tenant() t: TenantContext) {
    return this.structure.listBuildings(t);
  }

  @Get('societies/:societyId/flats')
  @InSociety()
  @ApiOperation({ summary: 'Flats the caller may see: all for admins, own flat for everyone else' })
  flats(@Tenant() t: TenantContext, @Query() q: ListFlatsQueryDto) {
    return this.structure.listFlats(t, q);
  }
}
