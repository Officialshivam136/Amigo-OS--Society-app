import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env';

const base = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  OTP_HMAC_SECRET: 'b'.repeat(40),
};

describe('configuration', () => {
  it('accepts a valid configuration and applies defaults', () => {
    const cfg = loadConfig(base as NodeJS.ProcessEnv);
    expect(cfg.PORT).toBe(4000);
    expect(cfg.OTP_DEV_MODE).toBe(false);
    expect(cfg.CORS_ORIGINS).toContain('http://localhost:3000');
  });

  it('refuses to start with a short secret', () => {
    expect(() => loadConfig({ ...base, JWT_ACCESS_SECRET: 'short' } as NodeJS.ProcessEnv)).toThrow(
      /JWT_ACCESS_SECRET/,
    );
  });

  it('refuses to start without a database url', () => {
    const { DATABASE_URL: _drop, ...rest } = base;
    expect(() => loadConfig(rest as NodeJS.ProcessEnv)).toThrow(/DATABASE_URL/);
  });

  it('refuses OTP dev mode in production', () => {
    const prod = { ...base, NODE_ENV: 'production', OTP_DEV_MODE: 'true' } as NodeJS.ProcessEnv;
    expect(() => loadConfig(prod)).toThrow(/OTP_DEV_MODE/);
  });

  it('refuses example secrets in production', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      JWT_ACCESS_SECRET: 'change-me-access-at-least-32-characters-long',
    } as NodeJS.ProcessEnv;
    expect(() => loadConfig(prod)).toThrow(/example value/);
  });
});
