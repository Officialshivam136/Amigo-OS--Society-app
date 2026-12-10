import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { OTP_SENDER, type OtpSender } from '../src/auth/otp-sender';
import { APP_CONFIG, loadConfig, type AppConfig } from '../src/config/env';
import { PUSH_SENDER, type PushSender } from '../src/notifications/push';
import { PlatformService } from '../src/platform/platform.service';

export class CapturingSender implements OtpSender {
  readonly codes = new Map<string, string>();
  async send(mobile: string, otp: string) {
    this.codes.set(mobile, otp);
  }
}

export interface TestContext {
  app: INestApplication;
  sender: CapturingSender;
  http: () => ReturnType<typeof request>;
}

export async function createTestApp(
  opts: { push?: PushSender; config?: Partial<AppConfig> } = {},
): Promise<TestContext> {
  const sender = new CapturingSender();
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(OTP_SENDER)
    .useValue(sender);
  if (opts.push) builder = builder.overrideProvider(PUSH_SENDER).useValue(opts.push);
  const config: AppConfig = { ...loadConfig(), ...opts.config };
  if (opts.config) builder = builder.overrideProvider(APP_CONFIG).useValue(config);
  const mod = await builder.compile();
  const app = mod.createNestApplication();
  configureApp(app, config);
  await app.init();
  return { app, sender, http: () => request(app.getHttpServer()) };
}

/** Run SQL as the database owner (bypasses RLS). For arranging and inspecting state only. */
export async function ownerSql<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const c = new Client({ connectionString: process.env.TEST_OWNER_DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows as T[];
  } finally {
    await c.end();
  }
}

export const clearRateLimits = () => ownerSql('DELETE FROM rate_limit_events');

export interface Session {
  mobile: string;
  userId: string;
  access: string;
  refresh: string;
}

/** Full OTP login for a mobile number. */
export async function login(ctx: TestContext, mobile: string): Promise<Session> {
  await clearRateLimits();
  await ownerSql(
    "UPDATE otp_challenges SET resend_available_at = now() - interval '1 minute' WHERE mobile = $1",
    [mobile],
  );
  await ctx.http().post('/api/v1/auth/otp/request').send({ mobile }).expect(200);
  const otp = ctx.sender.codes.get(mobile)!;
  const res = await ctx.http().post('/api/v1/auth/otp/verify').send({ mobile, otp }).expect(200);
  return {
    mobile,
    userId: res.body.data.user.id,
    access: res.body.data.access_token,
    refresh: res.body.data.refresh_token,
  };
}

export const bearer = (s: Session) => ({ Authorization: `Bearer ${s.access}` });
export const inSociety = (s: Session, societyId: string) => ({
  ...bearer(s),
  'X-Society-Id': societyId,
});

export async function createSociety(
  ctx: TestContext,
  code: string,
  adminMobile: string,
  adminName: string,
) {
  return ctx.app
    .get(PlatformService)
    .createSociety(
      { name: `Society ${code}`, code, admin_mobile: adminMobile, admin_name: adminName },
      null,
    );
}

// The test database persists between runs, so numbers must not repeat across runs: start from a random base.
let counter = Math.floor(Math.random() * 80_000_000);
/** Unique valid Indian mobile for each call. */
export const nextMobile = () => `+9190${String(10_000_000 + ++counter).padStart(8, '0')}`;
