import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { RateLimiterService, rateLimited } from '../rate-limit/rate-limiter.service';
import type { RequestMeta } from '../common/types';
import { OTP_SENDER, type OtpSender } from './otp-sender';

const INVALID_OTP = {
  code: 'INVALID_OTP',
  message: 'That code is incorrect or has expired. Please request a new one.',
};

@Injectable()
export class OtpService {
  constructor(
    private readonly db: DatabaseService,
    private readonly limiter: RateLimiterService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(OTP_SENDER) private readonly sender: OtpSender,
  ) {}

  /** HMAC (not a bare hash): a leaked table cannot be brute-forced offline without the server secret. */
  private hash(challengeId: string, mobile: string, otp: string): string {
    return createHmac('sha256', this.config.OTP_HMAC_SECRET)
      .update(`${challengeId}:${mobile}:${otp}`)
      .digest('hex');
  }

  /** A public demo number: signs in with DEMO_OTP and no SMS is sent. */
  isDemo(mobile: string): boolean {
    return !!this.config.DEMO_OTP && this.config.DEMO_ACCOUNTS.some((a) => a.mobile === mobile);
  }

  /** What the login pages may show about the public demo, or null when there is none. */
  demoInfo() {
    if (!this.config.DEMO_OTP || this.config.DEMO_ACCOUNTS.length === 0) return null;
    return { code: this.config.DEMO_OTP, accounts: this.config.DEMO_ACCOUNTS };
  }

  async request(mobile: string, meta: RequestMeta) {
    const demo = this.isDemo(mobile);
    // Cooldown first: a rejected resend should not consume the hourly allowance.
    // Demo numbers are shared by many visitors, so they skip the per-number cooldown and hourly cap (the per-IP cap stays).
    const cooling = demo
      ? null
      : await this.db.system((tx) =>
          tx.otpChallenge.findFirst({
            where: { mobile, consumedAt: null, resendAvailableAt: { gt: new Date() } },
            orderBy: { createdAt: 'desc' },
            select: { resendAvailableAt: true },
          }),
        );
    if (cooling) {
      const wait = Math.max(
        1,
        Math.ceil((cooling.resendAvailableAt.getTime() - Date.now()) / 1000),
      );
      throw rateLimited(wait);
    }

    if (!demo) await this.limiter.hit('otp_request:mobile', mobile, 5, 3600);
    if (meta.ip) await this.limiter.hit('otp_request:ip', meta.ip, 30, 3600);

    const id = randomUUID();
    const otp = demo ? this.config.DEMO_OTP! : String(randomInt(0, 1_000_000)).padStart(6, '0');
    const now = Date.now();
    await this.db.system(async (tx) => {
      // Only the newest code is ever valid.
      await tx.otpChallenge.updateMany({
        where: { mobile, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      await tx.otpChallenge.create({
        data: {
          id,
          mobile,
          codeHash: this.hash(id, mobile, otp),
          expiresAt: new Date(now + this.config.OTP_TTL_MINUTES * 60_000),
          resendAvailableAt: new Date(now + this.config.OTP_RESEND_SECONDS * 1000),
          maxAttempts: this.config.OTP_MAX_ATTEMPTS,
          requestIp: meta.ip,
        },
      });
    });

    try {
      if (!demo) await this.sender.send(mobile, otp);
    } catch (err) {
      // The user never got the code: void it so it cannot be guessed.
      await this.db.system((tx) =>
        tx.otpChallenge.updateMany({ where: { id }, data: { consumedAt: new Date() } }),
      );
      throw err;
    }
    return {
      resend_in_seconds: this.config.OTP_RESEND_SECONDS,
      expires_in_seconds: this.config.OTP_TTL_MINUTES * 60,
    };
  }

  /** Returns the user for a correct, unexpired, unspent code. Every failure looks identical to the caller. */
  async verify(mobile: string, otp: string, meta: RequestMeta) {
    if (meta.ip) await this.limiter.hit('otp_verify:ip', meta.ip, 60, 3600);

    // No exception inside this transaction: the attempt counter must be committed even when the code is wrong.
    const result = await this.db.system(async (tx) => {
      const now = new Date();
      const challenge = await tx.otpChallenge.findFirst({
        where: { mobile, consumedAt: null, expiresAt: { gt: now } },
        orderBy: { createdAt: 'desc' },
      });
      if (!challenge) return null;

      // Count this attempt atomically; refuses once the allowance is used up.
      const counted = await tx.otpChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null, attempts: { lt: challenge.maxAttempts } },
        data: { attempts: { increment: 1 } },
      });
      if (counted.count === 0) return null;

      const expected = Buffer.from(challenge.codeHash, 'hex');
      const actual = Buffer.from(this.hash(challenge.id, mobile, otp), 'hex');
      if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;

      // Single use, even under concurrent submissions of the same correct code.
      const spent = await tx.otpChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { consumedAt: now },
      });
      if (spent.count !== 1) return null;

      const existing = await tx.user.findUnique({ where: { mobile } });
      const user = existing ?? (await tx.user.create({ data: { mobile } }));
      return { user, isNew: !existing };
    });

    if (!result) throw new UnauthorizedException(INVALID_OTP);
    // The demo code is public: it must never open an Amigo staff account.
    if (this.isDemo(mobile) && result.user.isPlatformAdmin) {
      throw new ForbiddenException({
        code: 'DEMO_NOT_ALLOWED',
        message: 'This account cannot use the demo sign-in.',
      });
    }
    if (result.user.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'ACCOUNT_DISABLED',
        message: 'This account has been deactivated.',
      });
    }
    return result;
  }
}
