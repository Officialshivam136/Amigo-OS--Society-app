import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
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
import { NeighbourHandlersService } from './handlers.service';
import {
  AddNeighbourCommentDto,
  AssignNeighbourCaseDto,
  AttachToNeighbourCaseDto,
  ChangeNeighbourStatusDto,
  CreateNeighbourCaseDto,
  FlatOptionsQuery,
  ListNeighbourCasesQuery,
  ResolveNeighbourCaseDto,
  SetHandlerDto,
} from './neighbour.dto';
import { NeighbourService } from './neighbour.service';

// Only residents (who raise cases) and society admins (who may be authorised handlers) can even reach these routes.
// Security, maintenance staff and providers are refused by role; admins who are not authorised handlers are refused by policy.
const { SOCIETY_ADMIN, RESIDENT } = MembershipRole;
const KEY_RE = /^[A-Za-z0-9_-]{8,100}$/;

@ApiTags('neighbour-complaints')
@ApiBearerAuth()
@InSociety()
@Controller()
export class NeighbourController {
  constructor(
    private readonly cases: NeighbourService,
    private readonly handlers: NeighbourHandlersService,
  ) {}

  @Get('neighbour-complaints/access')
  @Roles(RESIDENT, SOCIETY_ADMIN)
  access(@Tenant() t: TenantContext) {
    return this.cases.access(t);
  }

  @Get('neighbour-complaints/flat-options')
  @Roles(RESIDENT)
  flatOptions(@Tenant() t: TenantContext, @Query() q: FlatOptionsQuery) {
    return this.cases.flatOptions(t, q.q);
  }

  @Post('neighbour-complaints')
  @Roles(RESIDENT)
  create(
    @Tenant() t: TenantContext,
    @Body() dto: CreateNeighbourCaseDto,
    @Meta() meta: RequestMeta,
    @Headers('idempotency-key') key?: string,
  ) {
    if (key !== undefined && !KEY_RE.test(key)) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Idempotency-Key must be 8-100 letters, digits, - or _.',
      });
    }
    return this.cases.create(t, dto, meta, key);
  }

  @Get('neighbour-complaints')
  @Roles(RESIDENT, SOCIETY_ADMIN)
  list(@Tenant() t: TenantContext, @Query() q: ListNeighbourCasesQuery) {
    return this.cases.list(t, q);
  }

  @Get('neighbour-complaints/:id')
  @Roles(RESIDENT, SOCIETY_ADMIN)
  get(@Tenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.cases.get(t, id);
  }

  @Get('neighbour-complaints/:id/history')
  @Roles(RESIDENT, SOCIETY_ADMIN)
  history(@Tenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.cases.history(t, id);
  }

  @Get('neighbour-complaints/:id/access-log')
  @Roles(SOCIETY_ADMIN)
  accessLog(@Tenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.cases.accessLog(t, id);
  }

  @Post('neighbour-complaints/:id/comments')
  @Roles(RESIDENT, SOCIETY_ADMIN)
  comment(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddNeighbourCommentDto,
  ) {
    return this.cases.addComment(t, id, dto);
  }

  @Post('neighbour-complaints/:id/attachments')
  @HttpCode(200)
  @Roles(RESIDENT, SOCIETY_ADMIN)
  attach(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttachToNeighbourCaseDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.cases.addAttachments(t, id, dto.attachment_ids, meta);
  }

  @Get('neighbour-complaints/:id/attachments/:attachmentId/url')
  @Roles(RESIDENT, SOCIETY_ADMIN)
  attachmentUrl(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ) {
    return this.cases.attachmentUrl(t, id, attachmentId);
  }

  @Patch('neighbour-complaints/:id/assign')
  @Roles(SOCIETY_ADMIN)
  assign(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignNeighbourCaseDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.cases.assign(t, id, dto.assignee_membership_id, meta);
  }

  /** Who may make which change is decided by the lifecycle rules, not only by role. */
  @Patch('neighbour-complaints/:id/status')
  @Roles(RESIDENT, SOCIETY_ADMIN)
  status(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeNeighbourStatusDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.cases.changeStatus(t, id, dto.status, dto.reason, meta);
  }

  @Post('neighbour-complaints/:id/resolve')
  @HttpCode(200)
  @Roles(SOCIETY_ADMIN)
  resolve(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveNeighbourCaseDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.cases.resolve(t, id, dto.resolution, meta);
  }

  // ---- who may handle cases ----
  @Get('admin/neighbour-handlers')
  @Roles(SOCIETY_ADMIN)
  listHandlers(@Tenant() t: TenantContext) {
    return this.handlers.list(t);
  }

  @Patch('admin/neighbour-handlers/:membershipId')
  @Roles(SOCIETY_ADMIN)
  setHandler(
    @Tenant() t: TenantContext,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @Body() dto: SetHandlerDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.handlers.set(t, membershipId, dto.enabled, meta);
  }
}
