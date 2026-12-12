import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { SocietiesModule } from '../societies/societies.module';
import { AccountDataService } from './account-data.service';
import { AuthController } from './auth.controller';
import { AuthGuard, RolesGuard, TenantGuard } from './guards';
import {
  ConsoleOtpSender,
  Msg91OtpSender,
  OTP_SENDER,
  TwilioOtpSender,
  UnconfiguredOtpSender,
  type OtpSender,
} from './otp-sender';
import { OtpService } from './otp.service';
import { TokenService } from './token.service';

@Module({
  imports: [SocietiesModule],
  controllers: [AuthController],
  providers: [
    OtpService,
    TokenService,
    AccountDataService,
    {
      provide: OTP_SENDER,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig): OtpSender => {
        if (c.OTP_DEV_MODE) return new ConsoleOtpSender();
        if (c.SMS_PROVIDER === 'msg91')
          return new Msg91OtpSender(c.MSG91_AUTH_KEY!, c.MSG91_TEMPLATE_ID!);
        if (c.SMS_PROVIDER === 'twilio')
          return new TwilioOtpSender(c.TWILIO_ACCOUNT_SID!, c.TWILIO_AUTH_TOKEN!, c.TWILIO_FROM!);
        return new UnconfiguredOtpSender();
      },
    },
    // Order matters: authenticate, then resolve the society, then check the role.
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [TokenService],
})
export class AuthModule {}
