import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Msg91OtpSender, TwilioOtpSender } from '../src/auth/otp-sender';
import { loadConfig } from '../src/config/env';
import { clearRateLimits, createTestApp, nextMobile, ownerSql, type TestContext } from './helpers';

const DEMO_OTP = '424242';
const resident = nextMobile();
const admin = nextMobile();
const staff = nextMobile();

let demo: TestContext;
let plain: TestContext;

beforeAll(async () => {
  demo = await createTestApp({
    config: {
      DEMO_OTP,
      DEMO_ACCOUNTS: [
        { app: 'resident', mobile: resident },
        { app: 'admin', mobile: admin },
        { app: 'admin', mobile: staff },
      ],
    },
  });
  plain = await createTestApp();
});
afterAll(async () => {
  await demo.app.close();
  await plain.app.close();
});

const req = (ctx: TestContext, mobile: string) =>
  ctx.http().post('/api/v1/auth/otp/request').send({ mobile });
const verify = (ctx: TestContext, mobile: string, otp: string) =>
  ctx.http().post('/api/v1/auth/otp/verify').send({ mobile, otp });

describe('public demo sign-in', () => {
  it('tells the login pages about the demo only when one is configured', async () => {
    const on = (await demo.http().get('/api/v1/auth/demo').expect(200)).body.data;
    expect(on).toMatchObject({ enabled: true, code: DEMO_OTP });
    expect(on.accounts).toContainEqual({ app: 'resident', mobile: resident });
    const off = (await plain.http().get('/api/v1/auth/demo').expect(200)).body.data;
    expect(off).toEqual({ enabled: false });
  });

  it('signs a demo number in with the shared code, sends no SMS, and lets many visitors share it', async () => {
    await clearRateLimits();
    // Back-to-back and more than the normal hourly cap of 5: shared demo numbers skip the per-number limits.
    for (let i = 0; i < 7; i++) await req(demo, resident).expect(200);
    expect(demo.sender.codes.has(resident)).toBe(false);
    await verify(demo, resident, '111111').expect(401);
    const ok = await verify(demo, resident, DEMO_OTP).expect(200);
    expect(ok.body.data.access_token).toBeTruthy();
  });

  it('does not open other numbers with the demo code', async () => {
    await clearRateLimits();
    const someone = nextMobile();
    await req(demo, someone).expect(200);
    expect(demo.sender.codes.get(someone)).toMatch(/^\d{6}$/);
    if (demo.sender.codes.get(someone) !== DEMO_OTP)
      await verify(demo, someone, DEMO_OTP).expect(401);
  });

  it('never opens an Amigo staff account, even if its number is listed', async () => {
    await clearRateLimits();
    await ownerSql(
      `INSERT INTO users (id, mobile, name, status, is_platform_admin, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 'Staff', 'ACTIVE', true, now(), now())`,
      [staff],
    );
    await req(demo, staff).expect(200);
    const res = await verify(demo, staff, DEMO_OTP).expect(403);
    expect(res.body.error.code).toBe('DEMO_NOT_ALLOWED');
  });
});

describe('configuration', () => {
  const base = { ...process.env };
  it('refuses a Vercel production setup that would lose uploads or never run background jobs', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      OTP_DEV_MODE: 'false',
      JWT_ACCESS_SECRET: 'p'.repeat(40),
      OTP_HMAC_SECRET: 'q'.repeat(40),
      VERCEL: '1',
    };
    expect(() => loadConfig(prod)).toThrow(/STORAGE_DRIVER must be s3 on Vercel/);
    expect(() => loadConfig(prod)).toThrow(/CRON_SECRET is required on Vercel/);
    const s3 = {
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'amigo',
      S3_ACCESS_KEY_ID: 'k',
      S3_SECRET_ACCESS_KEY: 's',
      CRON_SECRET: 'c'.repeat(24),
    };
    expect(loadConfig({ ...prod, ...s3 }).STORAGE_DRIVER).toBe('s3');
    // Not on Vercel: a single long-running server may keep files on its own disk.
    expect(() => loadConfig({ ...prod, VERCEL: undefined })).not.toThrow();
  });

  it('rejects a malformed demo list, a demo without a code, and an SMS provider without keys', () => {
    expect(() => loadConfig({ ...base, DEMO_ACCOUNTS: 'resident:9822222222' })).toThrow(
      /DEMO_ACCOUNTS/,
    );
    expect(() =>
      loadConfig({ ...base, DEMO_ACCOUNTS: 'resident:+919822222222', DEMO_OTP: undefined }),
    ).toThrow(/DEMO_OTP/);
    expect(() => loadConfig({ ...base, SMS_PROVIDER: 'msg91' })).toThrow(/MSG91_AUTH_KEY/);
    expect(() => loadConfig({ ...base, SMS_PROVIDER: 'twilio' })).toThrow(/TWILIO_FROM/);
    expect(() => loadConfig({ ...base, STORAGE_DRIVER: 's3' })).toThrow(/S3_BUCKET/);
    const ok = loadConfig({
      ...base,
      DEMO_ACCOUNTS: 'resident:+919822222222, admin:+919811111111',
      DEMO_OTP: '123456',
    });
    expect(ok.DEMO_ACCOUNTS).toEqual([
      { app: 'resident', mobile: '+919822222222' },
      { app: 'admin', mobile: '+919811111111' },
    ]);
  });
});

describe('SMS senders', () => {
  type Call = { url: string; init: RequestInit };
  const fakeFetch = (status: number, body: unknown, calls: Call[]) =>
    (async (url: string | URL, init: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch;

  it('MSG91: sends our code to the DLT template, and reports failure without leaking details', async () => {
    const calls: Call[] = [];
    await new Msg91OtpSender('key-1', 'tmpl-9', fakeFetch(200, { type: 'success' }, calls)).send(
      '+919876543210',
      '654321',
    );
    const u = new URL(calls[0].url);
    expect(u.host).toBe('control.msg91.com');
    expect(u.searchParams.get('template_id')).toBe('tmpl-9');
    expect(u.searchParams.get('mobile')).toBe('919876543210');
    expect(u.searchParams.get('otp')).toBe('654321');
    expect((calls[0].init.headers as Record<string, string>).authkey).toBe('key-1');

    const failing = new Msg91OtpSender('k', 't', fakeFetch(200, { type: 'error' }, []));
    await expect(failing.send('+919876543210', '1')).rejects.toMatchObject({ status: 503 });
  });

  it('Twilio: basic auth, the code in the text, and a Messaging Service when given one', async () => {
    const calls: Call[] = [];
    await new TwilioOtpSender('AC1', 'tok', 'MG9', fakeFetch(201, {}, calls)).send(
      '+919876543210',
      '112233',
    );
    expect(calls[0].url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json');
    const form = new URLSearchParams(String(calls[0].init.body));
    expect(form.get('To')).toBe('+919876543210');
    expect(form.get('MessagingServiceSid')).toBe('MG9');
    expect(form.get('Body')).toContain('112233');
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe(
      `Basic ${Buffer.from('AC1:tok').toString('base64')}`,
    );
    const failing = new TwilioOtpSender('AC1', 'tok', '+15550001111', fakeFetch(400, {}, []));
    await expect(failing.send('+919876543210', '1')).rejects.toMatchObject({ status: 503 });
  });
});
