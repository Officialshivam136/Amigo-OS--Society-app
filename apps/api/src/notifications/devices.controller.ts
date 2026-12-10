import { Body, Controller, Delete, Get, HttpCode, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Auth } from '../common/decorators';
import type { AuthContext } from '../common/types';
import { RegisterDeviceDto, UnregisterDeviceDto, UpdatePreferenceDto } from './devices.dto';
import { DevicesService } from './devices.service';

/** Phone-alert plumbing. Per user, not per society: a phone belongs to a person. */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller()
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get('devices/config')
  config() {
    return this.devices.config();
  }

  @Post('devices/register')
  @HttpCode(200)
  register(@Auth() a: AuthContext, @Body() dto: RegisterDeviceDto) {
    return this.devices.register(a.userId, dto);
  }

  @Delete('devices')
  unregister(@Auth() a: AuthContext, @Body() dto: UnregisterDeviceDto) {
    return this.devices.unregister(a.userId, dto.endpoint);
  }

  @Get('notification-preferences')
  preferences(@Auth() a: AuthContext) {
    return this.devices.preferences(a.userId);
  }

  @Put('notification-preferences')
  setPreference(@Auth() a: AuthContext, @Body() dto: UpdatePreferenceDto) {
    return this.devices.setPreference(a.userId, dto);
  }
}
