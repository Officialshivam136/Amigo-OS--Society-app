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
import { AttachmentsService } from './attachments.service';
import { ComplaintAdminService } from './complaint-admin.service';
import { ComplaintsService } from './complaints.service';
import {
  AddCommentDto,
  AssignDto,
  AttachDto,
  AuditQuery,
  ChangePriorityDto,
  ChangeStatusDto,
  CreateCategoryDto,
  CreateComplaintDto,
  FeedbackDto,
  ListComplaintsQuery,
  PresignDto,
  ReopenDto,
  UpdateCategoryDto,
  UpdateSettingsDto,
} from './complaints.dto';

const { SOCIETY_ADMIN, RESIDENT, MAINTENANCE_STAFF, SECURITY, PROVIDER } = MembershipRole;
const KEY_RE = /^[A-Za-z0-9_-]{8,100}$/;

@ApiTags('complaints')
@ApiBearerAuth()
@InSociety()
@Controller()
export class ComplaintsController {
  constructor(
    private readonly complaints: ComplaintsService,
    private readonly attachments: AttachmentsService,
    private readonly admin: ComplaintAdminService,
  ) {}

  // ---- complaints ----
  @Post('complaints')
  @Roles(RESIDENT, SOCIETY_ADMIN)
  create(
    @Tenant() t: TenantContext,
    @Body() dto: CreateComplaintDto,
    @Meta() meta: RequestMeta,
    @Headers('idempotency-key') key?: string,
  ) {
    if (key !== undefined && !KEY_RE.test(key)) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Idempotency-Key must be 8-100 letters, digits, - or _.',
      });
    }
    return this.complaints.create(t, dto, meta, key);
  }

  @Get('complaints')
  @Roles(RESIDENT, SOCIETY_ADMIN, MAINTENANCE_STAFF)
  list(@Tenant() t: TenantContext, @Query() q: ListComplaintsQuery) {
    return this.complaints.list(t, q);
  }

  @Get('complaints/:id')
  @Roles(RESIDENT, SOCIETY_ADMIN, MAINTENANCE_STAFF)
  get(@Tenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.complaints.get(t, id);
  }

  @Get('complaints/:id/history')
  @Roles(RESIDENT, SOCIETY_ADMIN, MAINTENANCE_STAFF)
  history(@Tenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.complaints.history(t, id);
  }

  @Post('complaints/:id/comments')
  @Roles(RESIDENT, SOCIETY_ADMIN, MAINTENANCE_STAFF)
  comment(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddCommentDto,
  ) {
    return this.complaints.addComment(t, id, dto);
  }

  @Post('complaints/:id/attachments')
  @HttpCode(200)
  @Roles(RESIDENT, SOCIETY_ADMIN, MAINTENANCE_STAFF)
  attach(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttachDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.complaints.addAttachments(t, id, dto.attachment_ids, meta);
  }

  @Patch('complaints/:id/assign')
  @Roles(SOCIETY_ADMIN)
  assign(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.complaints.assign(t, id, dto.assignee_membership_id, meta);
  }

  @Patch('complaints/:id/status')
  @Roles(SOCIETY_ADMIN, MAINTENANCE_STAFF)
  status(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeStatusDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.complaints.changeStatus(t, id, dto.status, dto.reason, meta);
  }

  @Patch('complaints/:id/priority')
  @Roles(SOCIETY_ADMIN)
  priority(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangePriorityDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.complaints.setPriority(t, id, dto.priority, meta);
  }

  @Post('complaints/:id/confirm')
  @HttpCode(200)
  @Roles(RESIDENT)
  confirm(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Meta() meta: RequestMeta,
  ) {
    return this.complaints.confirmResolution(t, id, meta);
  }

  @Post('complaints/:id/reopen')
  @HttpCode(200)
  @Roles(RESIDENT)
  reopen(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReopenDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.complaints.reopen(t, id, dto.reason, meta);
  }

  @Post('complaints/:id/feedback')
  @Roles(RESIDENT)
  feedback(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FeedbackDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.complaints.feedback(t, id, dto, meta);
  }

  // ---- uploads ----
  @Post('uploads/presign')
  @Roles(RESIDENT, SOCIETY_ADMIN, MAINTENANCE_STAFF, SECURITY, PROVIDER)
  presign(@Tenant() t: TenantContext, @Body() dto: PresignDto) {
    return this.attachments.presign(t, dto);
  }

  @Get('attachments/:id/url')
  @Roles(RESIDENT, SOCIETY_ADMIN, MAINTENANCE_STAFF, SECURITY, PROVIDER)
  attachmentUrl(@Tenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.attachments.downloadUrl(t, id);
  }

  // ---- categories, settings, audit, KPIs ----
  @Get('complaint-categories')
  @Roles(RESIDENT, SOCIETY_ADMIN, MAINTENANCE_STAFF)
  categories(@Tenant() t: TenantContext) {
    return this.admin.listCategories(t);
  }

  @Get('admin/complaint-categories')
  @Roles(SOCIETY_ADMIN)
  allCategories(@Tenant() t: TenantContext) {
    return this.admin.listCategories(t, true);
  }

  @Post('admin/complaint-categories')
  @Roles(SOCIETY_ADMIN)
  createCategory(
    @Tenant() t: TenantContext,
    @Body() dto: CreateCategoryDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.admin.createCategory(t, dto, meta);
  }

  @Patch('admin/complaint-categories/:id')
  @Roles(SOCIETY_ADMIN)
  updateCategory(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.admin.updateCategory(t, id, dto, meta);
  }

  @Get('admin/complaint-settings')
  @Roles(SOCIETY_ADMIN)
  settings(@Tenant() t: TenantContext) {
    return this.admin.getSettings(t);
  }

  @Patch('admin/complaint-settings')
  @Roles(SOCIETY_ADMIN)
  updateSettings(
    @Tenant() t: TenantContext,
    @Body() dto: UpdateSettingsDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.admin.updateSettings(t, dto, meta);
  }

  @Get('admin/audit-logs')
  @Roles(SOCIETY_ADMIN)
  audit(@Tenant() t: TenantContext, @Query() q: AuditQuery) {
    return this.admin.auditLogs(t, q);
  }

  @Get('admin/complaint-stats')
  @Roles(SOCIETY_ADMIN)
  stats(@Tenant() t: TenantContext) {
    return this.admin.complaintStats(t);
  }

  @Get('admin/assignees')
  @Roles(SOCIETY_ADMIN)
  assignees(@Tenant() t: TenantContext) {
    return this.complaints.assignees(t);
  }
}
