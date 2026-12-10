import {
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
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { InSociety, Tenant } from '../common/decorators';
import type { TenantContext } from '../common/types';
import { PageQueryDto } from '../societies/societies.dto';
import { NotificationsService } from './notifications.service';

class ListNotificationsQuery extends PageQueryDto {
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  @IsBoolean()
  unread?: boolean;
}

@ApiTags('notifications')
@ApiBearerAuth()
@InSociety()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@Tenant() t: TenantContext, @Query() q: ListNotificationsQuery) {
    return this.notifications.list(t, q);
  }

  @Get('unread-count')
  unread(@Tenant() t: TenantContext) {
    return this.notifications.unreadCount(t);
  }

  @Post('read-all')
  @HttpCode(200)
  readAll(@Tenant() t: TenantContext) {
    return this.notifications.markAllRead(t);
  }

  @Patch(':id/read')
  read(@Tenant() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.markRead(t, id);
  }
}
