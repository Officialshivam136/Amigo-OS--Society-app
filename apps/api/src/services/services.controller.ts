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
import { BookingsService } from './bookings.service';
import { ProvidersService } from './providers.service';
import {
  AdminProviderQuery,
  AssignBookingDto,
  AttachToBookingDto,
  BookingMessageDto,
  CompleteBookingDto,
  CreateBookingDto,
  CreateProviderDto,
  CreateServiceCategoryDto,
  DirectoryQuery,
  FeedbackDto,
  ListBookingsQuery,
  ReasonDto,
  ReasonOptionalDto,
  ResolveDisputeDto,
  SetActiveDto,
  SetAvailabilityDto,
  SubmitQuotationDto,
  UpdateProviderDto,
  UpdateServiceCategoryDto,
  VerifyProviderDto,
} from './services.dto';

const { SOCIETY_ADMIN, RESIDENT, PROVIDER } = MembershipRole;
const KEY_RE = /^[A-Za-z0-9_-]{8,100}$/;

@ApiTags('services')
@ApiBearerAuth()
@InSociety()
@Controller()
export class ServicesController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly providers: ProvidersService,
  ) {}

  // ───────────── catalogue ─────────────

  @Get('services/categories')
  @Roles(RESIDENT, SOCIETY_ADMIN)
  categories(@Tenant() t: TenantContext) {
    return this.providers.listCategories(t, false);
  }

  /** Approved providers a resident can choose from. */
  @Get('services/providers')
  @Roles(RESIDENT, SOCIETY_ADMIN)
  directory(@Tenant() t: TenantContext, @Query() q: DirectoryQuery) {
    return this.providers.directory(t, q.category_id);
  }

  // ───────────── bookings ─────────────

  @Post('service-bookings')
  @Roles(RESIDENT)
  create(
    @Tenant() t: TenantContext,
    @Body() dto: CreateBookingDto,
    @Meta() meta: RequestMeta,
    @Headers('idempotency-key') key?: string,
  ) {
    if (key !== undefined && !KEY_RE.test(key)) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Idempotency-Key must be 8-100 letters, digits, - or _.',
      });
    }
    return this.bookings.create(t, dto, meta, key);
  }

  @Get('service-bookings')
  @Roles(RESIDENT, SOCIETY_ADMIN, PROVIDER)
  list(@Tenant() t: TenantContext, @Query() q: ListBookingsQuery) {
    return this.bookings.list(t, q);
  }

  @Get('service-bookings/:id')
  @Roles(RESIDENT, SOCIETY_ADMIN, PROVIDER)
  get(@Tenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.bookings.get(t, id);
  }

  @Patch('service-bookings/:id/assign')
  @Roles(SOCIETY_ADMIN)
  assign(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignBookingDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.assign(t, id, dto.provider_id, meta);
  }

  @Post('service-bookings/:id/accept')
  @HttpCode(200)
  @Roles(PROVIDER)
  accept(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.accept(t, id, meta);
  }

  @Post('service-bookings/:id/reject')
  @HttpCode(200)
  @Roles(PROVIDER)
  reject(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.reject(t, id, dto.reason, meta);
  }

  @Post('service-bookings/:id/quotations')
  @Roles(PROVIDER)
  submitQuotation(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitQuotationDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.submitQuotation(t, id, dto, meta);
  }

  @Post('service-bookings/:id/quotations/:quotationId/approve')
  @HttpCode(200)
  @Roles(RESIDENT)
  approveQuotation(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('quotationId', ParseUUIDPipe) quotationId: string,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.approveQuotation(t, id, quotationId, meta);
  }

  @Post('service-bookings/:id/quotations/:quotationId/reject')
  @HttpCode(200)
  @Roles(RESIDENT)
  rejectQuotation(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('quotationId', ParseUUIDPipe) quotationId: string,
    @Body() dto: ReasonOptionalDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.rejectQuotation(t, id, quotationId, dto.reason, meta);
  }

  @Post('service-bookings/:id/start')
  @HttpCode(200)
  @Roles(PROVIDER)
  start(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.start(t, id, meta);
  }

  @Post('service-bookings/:id/complete')
  @HttpCode(200)
  @Roles(PROVIDER)
  complete(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteBookingDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.complete(t, id, dto, meta);
  }

  /** The resident confirms the work is done (or the office closes it for them). */
  @Post('service-bookings/:id/close')
  @HttpCode(200)
  @Roles(RESIDENT, SOCIETY_ADMIN)
  close(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.close(t, id, meta);
  }

  @Post('service-bookings/:id/dispute')
  @HttpCode(200)
  @Roles(RESIDENT)
  dispute(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.dispute(t, id, dto.reason, meta);
  }

  @Post('service-bookings/:id/resolve-dispute')
  @HttpCode(200)
  @Roles(SOCIETY_ADMIN)
  resolveDispute(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveDisputeDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.resolveDispute(t, id, dto, meta);
  }

  @Post('service-bookings/:id/cancel')
  @HttpCode(200)
  @Roles(RESIDENT, SOCIETY_ADMIN)
  cancel(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.cancel(t, id, dto.reason, meta);
  }

  @Post('service-bookings/:id/feedback')
  @Roles(RESIDENT)
  feedback(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FeedbackDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.feedback(t, id, dto, meta);
  }

  @Post('service-bookings/:id/messages')
  @Roles(RESIDENT, SOCIETY_ADMIN, PROVIDER)
  message(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BookingMessageDto,
  ) {
    return this.bookings.addMessage(t, id, dto.body);
  }

  @Post('service-bookings/:id/attachments')
  @HttpCode(200)
  @Roles(RESIDENT, SOCIETY_ADMIN, PROVIDER)
  attach(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttachToBookingDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.bookings.addAttachments(t, id, dto.attachment_ids, meta);
  }

  @Get('service-bookings/:id/attachments/:attachmentId/url')
  @Roles(RESIDENT, SOCIETY_ADMIN, PROVIDER)
  attachmentUrl(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ) {
    return this.bookings.attachmentUrl(t, id, attachmentId);
  }

  // ───────────── the provider themself ─────────────

  @Get('provider/me')
  @Roles(PROVIDER)
  me(@Tenant() t: TenantContext) {
    return this.providers.me(t);
  }

  @Patch('provider/availability')
  @Roles(PROVIDER)
  availability(@Tenant() t: TenantContext, @Body() dto: SetAvailabilityDto) {
    return this.providers.setAvailability(t, dto);
  }

  // ───────────── the office: providers and categories ─────────────

  @Get('admin/service-providers')
  @Roles(SOCIETY_ADMIN)
  adminList(@Tenant() t: TenantContext, @Query() q: AdminProviderQuery) {
    return this.providers.adminList(t, q);
  }

  @Post('admin/service-providers')
  @Roles(SOCIETY_ADMIN)
  adminCreate(
    @Tenant() t: TenantContext,
    @Body() dto: CreateProviderDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.providers.create(t, dto, meta);
  }

  @Get('admin/service-providers/:id')
  @Roles(SOCIETY_ADMIN)
  adminGet(@Tenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.providers.adminGet(t, id);
  }

  @Patch('admin/service-providers/:id')
  @Roles(SOCIETY_ADMIN)
  adminUpdate(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProviderDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.providers.update(t, id, dto, meta);
  }

  @Post('admin/service-providers/:id/verify')
  @HttpCode(200)
  @Roles(SOCIETY_ADMIN)
  adminVerify(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifyProviderDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.providers.verify(t, id, dto, meta);
  }

  @Post('admin/service-providers/:id/active')
  @HttpCode(200)
  @Roles(SOCIETY_ADMIN)
  adminActive(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetActiveDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.providers.setActive(t, id, dto.active, meta);
  }

  @Get('admin/service-categories')
  @Roles(SOCIETY_ADMIN)
  adminCategories(@Tenant() t: TenantContext) {
    return this.providers.listCategories(t, true);
  }

  @Post('admin/service-categories')
  @Roles(SOCIETY_ADMIN)
  adminCreateCategory(
    @Tenant() t: TenantContext,
    @Body() dto: CreateServiceCategoryDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.providers.createCategory(t, dto, meta);
  }

  @Patch('admin/service-categories/:id')
  @Roles(SOCIETY_ADMIN)
  adminUpdateCategory(
    @Tenant() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServiceCategoryDto,
    @Meta() meta: RequestMeta,
  ) {
    return this.providers.updateCategory(t, id, dto, meta);
  }
}
