import { Body, Controller, Get, Header, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth, Meta, Public } from '../common/decorators';
import type { AuthContext, RequestMeta } from '../common/types';
import { SocietiesService } from '../societies/societies.service';
import { DatabaseService } from '../database/database.service';
import {
  DeleteAccountDto,
  OtpRequestDto,
  OtpVerifyDto,
  RefreshDto,
  UpdateProfileDto,
} from './auth.dto';
import { AccountDataService } from './account-data.service';
import { OtpService } from './otp.service';
import { TokenService } from './token.service';
import { writeAudit } from '../audit/audit';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly otp: OtpService,
    private readonly tokens: TokenService,
    private readonly societies: SocietiesService,
    private readonly db: DatabaseService,
    private readonly accountData: AccountDataService,
  ) {}

  /** The public demo numbers and their shared code, for the login pages. { enabled: false } when there is no demo. */
  @Public()
  @Get('demo')
  @ApiOperation({ summary: 'Public demo sign-in details, if this deployment is a demo' })
  demo() {
    const info = this.otp.demoInfo();
    return info ? { enabled: true, ...info } : { enabled: false };
  }

  @Public()
  @Post('otp/request')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send a one-time code to a mobile number' })
  requestOtp(@Body() dto: OtpRequestDto, @Meta() meta: RequestMeta) {
    return this.otp.request(dto.mobile, meta);
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(200)
  @ApiOperation({ summary: 'Exchange a valid code for access and refresh tokens' })
  async verifyOtp(@Body() dto: OtpVerifyDto, @Meta() meta: RequestMeta) {
    const { user, isNew } = await this.otp.verify(dto.mobile, dto.otp, meta);
    const pair = await this.tokens.startSession(user.id, meta);
    await this.db.system((tx) =>
      writeAudit(tx, {
        actorId: user.id,
        action: 'AUTH_LOGIN',
        entityType: 'User',
        entityId: user.id,
        meta,
      }),
    );
    return { ...pair, user: { id: user.id, mobile: user.mobile, name: user.name, is_new: isNew } };
  }

  @Public()
  @Post('token/refresh')
  @HttpCode(200)
  @ApiOperation({ summary: 'Rotate the refresh token and get a new access token' })
  refresh(@Body() dto: RefreshDto, @Meta() meta: RequestMeta) {
    return this.tokens.rotate(dto.refresh_token, meta);
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  @ApiOperation({ summary: 'End this device session' })
  async logout(@Body() dto: RefreshDto) {
    await this.tokens.revoke(dto.refresh_token);
    return {};
  }

  @ApiBearerAuth()
  @Get('me')
  @ApiOperation({ summary: 'Current user and all their society memberships' })
  async me(@Auth() auth: AuthContext) {
    const [user, memberships] = await Promise.all([
      this.db.asUser(auth.userId, (tx) =>
        tx.user.findUniqueOrThrow({ where: { id: auth.userId } }),
      ),
      this.societies.listMine(auth.userId),
    ]);
    return {
      user: {
        id: user.id,
        mobile: user.mobile,
        name: user.name,
        email: user.email,
        is_platform_admin: user.isPlatformAdmin,
      },
      memberships,
    };
  }

  @ApiBearerAuth()
  @Patch('me')
  @ApiOperation({ summary: 'Update own display name' })
  async updateMe(@Auth() auth: AuthContext, @Body() dto: UpdateProfileDto) {
    const user = await this.db.asUser(auth.userId, (tx) =>
      tx.user.update({ where: { id: auth.userId }, data: { name: dto.name.trim() } }),
    );
    return { id: user.id, name: user.name };
  }

  @ApiBearerAuth()
  @Get('me/export')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Download a copy of everything held about the signed-in person' })
  exportMine(@Auth() auth: AuthContext) {
    return this.accountData.export(auth.userId);
  }

  @ApiBearerAuth()
  @Post('me/delete')
  @HttpCode(200)
  @ApiOperation({
    summary: "Delete the signed-in person's account (removes who they are; irreversible)",
  })
  deleteMine(@Auth() auth: AuthContext, @Body() _dto: DeleteAccountDto, @Meta() meta: RequestMeta) {
    return this.accountData.deleteAccount(auth, meta);
  }
}
