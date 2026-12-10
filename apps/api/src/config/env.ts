import fs from 'node:fs';
import path from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  OTP_HMAC_SECRET: z.string().min(32, 'OTP_HMAC_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(60),
  OTP_DEV_MODE: bool.default(false),
  OTP_TTL_MINUTES: z.coerce.number().int().positive().default(5),
  OTP_RESEND_SECONDS: z.coerce.number().int().nonnegative().default(30),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  /** Number of reverse proxies in front of the API (0 = none). Needed to read the real client IP. */
  TRUST_PROXY: z.coerce.number().int().nonnegative().default(0),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3000,http://localhost:3001,http://localhost:3002')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  /** Where browsers reach this API (used to build upload/download URLs for the local storage driver). */
  PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
  /** Local file storage root (development). Production uses S3-compatible storage. */
  STORAGE_DIR: z.string().default('.storage'),
  SENTRY_DSN: z.string().optional(),
  /** Web Push (VAPID) keys. Generate with: pnpm --filter @amigo/api exec web-push generate-vapid-keys. Unset = phone alerts off. */
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  /** Contact the push services can use if our sending misbehaves: a mailto: or https: URL. Use a monitored ops address. */
  VAPID_SUBJECT: z.string().default('mailto:ops@amigo-os.invalid'),
  /** Background jobs (phone-alert delivery, auto-close, reminders, cleanup). Off by default in tests. */
  JOBS_ENABLED: bool.optional(),
  /**
   * Secret for POST/GET /api/v1/internal/jobs/run, which runs every background job once. Used where the API cannot
   * keep timers running (serverless hosting): a scheduler calls it with "Authorization: Bearer <secret>". Unset = off.
   */
  CRON_SECRET: z.string().min(16, 'CRON_SECRET must be at least 16 characters').optional(),
  // Shared with the web apps. Hosts such as Vercel overwrite X-Forwarded-For between the web app and the API,
  // so the web app sends the visitor's IP in x-amigo-client-ip, trusted only alongside this secret.
  BFF_SECRET: z.string().min(32, 'BFF_SECRET must be at least 32 characters').optional(),

  /** How sign-in codes reach phones. none = only OTP_DEV_MODE or demo numbers can sign in. */
  SMS_PROVIDER: z.enum(['none', 'msg91', 'twilio']).default('none'),
  MSG91_AUTH_KEY: z.string().optional(),
  /** MSG91 OTP template (DLT-approved) containing ##OTP##. */
  MSG91_TEMPLATE_ID: z.string().optional(),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  /** A Twilio phone number (+1...) or Messaging Service SID (MG...). */
  TWILIO_FROM: z.string().optional(),

  /**
   * Public demo: these numbers sign in with DEMO_OTP and no SMS is sent. Format "resident:+919822222222,admin:+91...".
   * The app names (resident, admin, provider) tell each login page which demo number to offer. Leave unset for a real
   * pilot. Demo sign-in never works for Amigo staff (platform) accounts.
   */
  DEMO_ACCOUNTS: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v?.trim()) return [];
      const out: { app: string; mobile: string }[] = [];
      for (const part of v.split(',')) {
        const m = part.trim().match(/^(resident|admin|provider):(\+91[6-9]\d{9})$/);
        if (!m) {
          ctx.addIssue({
            code: 'custom',
            message: `DEMO_ACCOUNTS entry "${part.trim()}" must look like resident:+919822222222`,
          });
          return z.NEVER;
        }
        out.push({ app: m[1], mobile: m[2] });
      }
      return out;
    }),
  DEMO_OTP: z
    .string()
    .regex(/^\d{6}$/, 'DEMO_OTP must be 6 digits')
    .optional(),

  /** Where uploaded photos live. local = disk (development, or a single server); s3 = any S3-compatible bucket. */
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  /** e.g. https://<account>.r2.cloudflarestorage.com, https://<ref>.supabase.co/storage/v1/s3. Empty for AWS. */
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
});

export type AppConfig = z.infer<typeof schema>;
export const APP_CONFIG = Symbol('APP_CONFIG');

/** Finds the repo-root .env by walking up from the working directory. */
function findEnvFile(): string | undefined {
  let dir = process.cwd();
  for (let i = 0; i < 5; i++) {
    const candidate = path.join(dir, '.env');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

/** Validates configuration once at startup. The process refuses to boot on bad or unsafe config. */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const envFile = findEnvFile();
  if (envFile) loadDotenv({ path: envFile, quiet: true });

  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid configuration:\n${problems}`);
  }
  const cfg = parsed.data;
  if (!!cfg.VAPID_PUBLIC_KEY !== !!cfg.VAPID_PRIVATE_KEY)
    throw new Error(
      'Invalid configuration: set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, or neither',
    );

  const missing = (names: (keyof AppConfig)[]) => names.filter((n) => !cfg[n]);
  const need: string[] = [];
  if (cfg.SMS_PROVIDER === 'msg91')
    need.push(
      ...missing(['MSG91_AUTH_KEY', 'MSG91_TEMPLATE_ID']).map((n) => `${n} (SMS_PROVIDER=msg91)`),
    );
  if (cfg.SMS_PROVIDER === 'twilio')
    need.push(
      ...missing(['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM']).map(
        (n) => `${n} (SMS_PROVIDER=twilio)`,
      ),
    );
  if (cfg.STORAGE_DRIVER === 's3')
    need.push(
      ...missing(['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY']).map(
        (n) => `${n} (STORAGE_DRIVER=s3)`,
      ),
    );
  if (cfg.DEMO_ACCOUNTS.length > 0 && !cfg.DEMO_OTP) need.push('DEMO_OTP (DEMO_ACCOUNTS is set)');
  if (need.length) throw new Error(`Invalid configuration, missing:\n  - ${need.join('\n  - ')}`);

  if (cfg.NODE_ENV === 'production') {
    const unsafe: string[] = [];
    if (cfg.OTP_DEV_MODE) unsafe.push('OTP_DEV_MODE must be false in production');
    if (/change-me/i.test(cfg.JWT_ACCESS_SECRET))
      unsafe.push('JWT_ACCESS_SECRET is still the example value');
    if (/change-me/i.test(cfg.OTP_HMAC_SECRET))
      unsafe.push('OTP_HMAC_SECRET is still the example value');
    // Serverless hosts (Vercel) keep no disk between requests and run no timers between requests.
    if (source.VERCEL) {
      if (cfg.STORAGE_DRIVER !== 's3')
        unsafe.push(
          'STORAGE_DRIVER must be s3 on Vercel: files saved to the function disk are lost',
        );
      if (!cfg.CRON_SECRET)
        unsafe.push(
          'CRON_SECRET is required on Vercel: background jobs only run when the cron calls in',
        );
    }
    if (unsafe.length)
      throw new Error(`Unsafe production configuration:\n  - ${unsafe.join('\n  - ')}`);
  }
  return cfg;
}
