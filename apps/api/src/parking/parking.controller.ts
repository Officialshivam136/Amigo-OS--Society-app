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
import {
  AddReportCommentDto,
  AssignReportDto,
  AttachToReportDto,
  ChangeReportStatusDto,
  CreateParkingReportDto,
  CreateSlotDto,
  GenerateSlotsDto,
  ListParkingReportsQuery,
  ListSlotsQuery,
  ListVehiclesQuery,
  RegisterVehicleDto,
  UpdateSlotDto,
  UpdateVehicleDto,
} from './parking.dto';
import { ParkingReportsService } from './reports.service';
import { SlotsService } from './slots.service';
import { VehiclesService } from './vehicles.service';

const { SOCIETY_ADMIN, RESIDENT, SECURITY } = MembershipRole;
const KEY_RE = /^[A-Za-z0-9_-]{8,100}$/;

@ApiTags('parking')
@ApiBearerAuth()
@InSociety()
@Controller()
export class ParkingController {
  constructor(
    private readonly vehicles: VehiclesService,
    private readonly slots: SlotsService,
    private readonly reports: ParkingReportsService,
  ) {}

  // ---- vehicles ----
  @Post('vehicles')
  @Roles(RESIDENT, SOCIETY_ADMIN)
  registerVehicle(
    @Tenant() t: TenantContext,
    @Body() dto: RegisterVehicleDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.vehicles.register(t, dto, meta);
  }

  @Get('vehicles')
  @Roles(RESIDENT, SOCIETY_ADMIN, SECURITY)
  listVehicles(@Tenant() t: TenantContext, @Query() q: ListVehiclesQuery) {
    return this.vehicles.list(t, q);
  }

  @Patch('vehicles/:id')
  @Roles(RESIDENT, SOCIETY_ADMIN)
  updateVehicle(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVehicleDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.vehicles.update(t, id, dto, meta);
  }

  // ---- slots ----
  @Get('parking-slots')
  @Roles(SOCIETY_ADMIN, SECURITY)
  listSlots(@Tenant() t: TenantContext, @Query() q: ListSlotsQuery) {
    return this.slots.list(t, q);
  }

  @Get('parking-slots/my')
  @Roles(RESIDENT)
  mySlots(@Tenant() t: TenantContext) {
    return this.slots.mine(t);
  }

  @Post('admin/parking-slots')
  @Roles(SOCIETY_ADMIN)
  createSlot(@Tenant() t: TenantContext, @Body() dto: CreateSlotDto, @Meta() meta: RequestMeta) {
    return this.slots.create(t, dto, meta);
  }

  @Post('admin/parking-slots/generate')
  @HttpCode(200)
  @Roles(SOCIETY_ADMIN)
  generateSlots(
    @Tenant() t: TenantContext,
    @Body() dto: GenerateSlotsDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.slots.generate(t, dto, meta);
  }

  @Patch('admin/parking-slots/:id')
  @Roles(SOCIETY_ADMIN)
  updateSlot(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSlotDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.slots.update(t, id, dto, meta);
  }

  // ---- reports ----
  @Post('parking-reports')
  @Roles(RESIDENT, SOCIETY_ADMIN)
  createReport(
    @Tenant() t: TenantContext,
    @Body() dto: CreateParkingReportDto,
    @Meta() meta: RequestMeta,
    @Headers('idempotency-key') key?: string,
  ) {
    if (key !== undefined && !KEY_RE.test(key)) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Idempotency-Key must be 8-100 letters, digits, - or _.',
      });
    }
    return this.reports.create(t, dto, meta, key);
  }

  @Get('parking-reports')
  @Roles(RESIDENT, SOCIETY_ADMIN, SECURITY)
  listReports(@Tenant() t: TenantContext, @Query() q: ListParkingReportsQuery) {
    return this.reports.list(t, q);
  }

  @Get('parking-reports/:id')
  @Roles(RESIDENT, SOCIETY_ADMIN, SECURITY)
  getReport(@Tenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.reports.get(t, id);
  }

  @Get('parking-reports/:id/history')
  @Roles(RESIDENT, SOCIETY_ADMIN, SECURITY)
  reportHistory(@Tenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.reports.history(t, id);
  }

  @Post('parking-reports/:id/comments')
  @Roles(RESIDENT, SOCIETY_ADMIN, SECURITY)
  comment(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddReportCommentDto,
  ) {
    return this.reports.addComment(t, id, dto);
  }

  @Post('parking-reports/:id/attachments')
  @HttpCode(200)
  @Roles(RESIDENT, SOCIETY_ADMIN, SECURITY)
  attach(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttachToReportDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.reports.addAttachments(t, id, dto.attachment_ids, meta);
  }

  @Patch('parking-reports/:id/assign')
  @Roles(SOCIETY_ADMIN)
  assign(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignReportDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.reports.assign(t, id, dto.assignee_membership_id, meta);
  }

  /** Who may make which change is decided by the lifecycle rules, not only by role. */
  @Patch('parking-reports/:id/status')
  @Roles(RESIDENT, SOCIETY_ADMIN, SECURITY)
  status(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeReportStatusDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.reports.changeStatus(t, id, dto.status, dto.reason, meta);
  }

  @Get('admin/parking-stats')
  @Roles(SOCIETY_ADMIN)
  stats(@Tenant() t: TenantContext) {
    return this.reports.stats(t);
  }

  @Get('admin/parking-assignees')
  @Roles(SOCIETY_ADMIN)
  assignees(@Tenant() t: TenantContext) {
    return this.reports.assignees(t);
  }
}
