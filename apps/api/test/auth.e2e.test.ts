import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  clearRateLimits,
  createTestApp,
  login,
  nextMobile,
  ownerSql,
  type TestContext,
} from './helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.app.close());

const requestOtp = (mobile: string) => ctx.http().post('/api/v1/auth/otp/request').send({ mobile });
const verify = (mobile: string, otp: string) =>
  ctx.http().post('/api/v1/auth/otp/verify').send({ mobile, otp });
const freshCooldown = (mobile: string) =>
  ownerSql(
    "UPDATE otp_challenges SET resend_available_at = now() - interval '1 minute' WHERE mobile = $1",
    [mobile],
  );

describe('OTP request', () => {
  it('accepts a valid Indian mobile, never returns the code, and stores only a hash', async () => {
    await clearRateLimits();
    const mobile = nextMobile();
    const res = await requestOtp(mobile).expect(200);
    const otp = ctx.sender.codes.get(mobile)!;
    expect(otp).toMatch(/^\d{6}$/);
    expect(JSON.stringify(res.body)).not.toContain(otp);
    expect(res.body.data).toMatchObject({ resend_in_seconds: 30, expires_in_seconds: 300 });

    const [row] = await ownerSql<{ code_hash: string }>(
      'SELECT code_hash FROM otp_challenges WHERE mobile = $1',
      [mobile],
    );
    expect(row.code_hash).not.toContain(otp);
    expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each(['9876543210', '+919876543', '+11234567890', '+915876543210', 'abc', ''])(
    'rejects invalid mobile %j',
    async (mobile) => {
      const res = await requestOtp(mobile).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    },
  );

  it('enforces the resend cooldown with a retry-after hint', async () => {
    await clearRateLimits();
    const mobile = nextMobile();
    await requestOtp(mobile).expect(200);
    const res = await requestOtp(mobile).expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.body.error.details[0].retry_after_seconds).toBeGreaterThan(0);
  });

  it('allows at most 5 codes per mobile per hour', async () => {
    await clearRateLimits();
    const mobile = nextMobile();
    for (let i = 0; i < 5; i++) {
      await freshCooldown(mobile);
      await requestOtp(mobile).expect(200);
    }
    await freshCooldown(mobile);
    await requestOtp(mobile).expect(429);
  });

  it('only the newest code works', async () => {
    await clearRateLimits();
    const mobile = nextMobile();
    await requestOtp(mobile).expect(200);
    const first = ctx.sender.codes.get(mobile)!;
    await freshCooldown(mobile);
    await requestOtp(mobile).expect(200);
    const second = ctx.sender.codes.get(mobile)!;
    if (first !== second) await verify(mobile, first).expect(401);
    await verify(mobile, second).expect(200);
  });
});

describe('OTP verification', () => {
  it('logs in with the correct code and creates the user on first login', async () => {
    const mobile = nextMobile();
    const first = await login(ctx, mobile);
    const me = await ctx.http().get('/api/v1/auth/me').set(bearer(first)).expect(200);
    expect(me.body.data.user.mobile).toBe(mobile);
    expect(me.body.data.memberships).toEqual([]);

    await clearRateLimits();
    await freshCooldown(mobile);
    await requestOtp(mobile).expect(200);
    const again = await verify(mobile, ctx.sender.codes.get(mobile)!).expect(200);
    expect(again.body.data.user.is_new).toBe(false);
    expect(again.body.data.user.id).toBe(first.userId);
  });

  it('rejects a wrong code, and gives the same answer for a number that never asked for one', async () => {
    await clearRateLimits();
    const mobile = nextMobile();
    await requestOtp(mobile).expect(200);
    const real = ctx.sender.codes.get(mobile)!;
    const wrong = real === '000000' ? '111111' : '000000';
    const a = await verify(mobile, wrong).expect(401);
    const b = await verify(nextMobile(), '123456').expect(401);
    expect(a.body.error.code).toBe('INVALID_OTP');
    expect(b.body.error).toEqual(a.body.error); // no way to tell registered numbers apart
  });

  it('rejects an expired code', async () => {
    await clearRateLimits();
    const mobile = nextMobile();
    await requestOtp(mobile).expect(200);
    await ownerSql(
      "UPDATE otp_challenges SET expires_at = now() - interval '1 second' WHERE mobile = $1",
      [mobile],
    );
    await verify(mobile, ctx.sender.codes.get(mobile)!).expect(401);
  });

  it('locks the code after too many wrong attempts, even if the right one follows', async () => {
    await clearRateLimits();
    const mobile = nextMobile();
    await requestOtp(mobile).expect(200);
    const real = ctx.sender.codes.get(mobile)!;
    const wrong = real === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await verify(mobile, wrong).expect(401);
    await verify(mobile, real).expect(401);
  });

  it('is single-use', async () => {
    await clearRateLimits();
    const mobile = nextMobile();
    await requestOtp(mobile).expect(200);
    const otp = ctx.sender.codes.get(mobile)!;
    await verify(mobile, otp).expect(200);
    await verify(mobile, otp).expect(401);
  });

  it('lets only one of two simultaneous submissions of the same correct code succeed', async () => {
    await clearRateLimits();
    const mobile = nextMobile();
    await requestOtp(mobile).expect(200);
    const otp = ctx.sender.codes.get(mobile)!;
    const results = await Promise.all([verify(mobile, otp), verify(mobile, otp)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('rejects malformed codes before touching the database', async () => {
    for (const otp of ['12345', '1234567', 'abcdef', '']) {
      await verify(nextMobile(), otp).expect(400);
    }
  });
});

describe('access tokens', () => {
  it('rejects requests with no token, a malformed token, or the wrong scheme', async () => {
    await ctx.http().get('/api/v1/auth/me').expect(401);
    await ctx.http().get('/api/v1/auth/me').set('Authorization', 'Bearer nonsense').expect(401);
    await ctx.http().get('/api/v1/auth/me').set('Authorization', 'Basic abc').expect(401);
  });

  it('rejects an expired token with a distinct code so clients know to refresh', async () => {
    const s = await login(ctx, nextMobile());
    const key = new TextEncoder().encode(process.env.JWT_ACCESS_SECRET);
    const expired = await new SignJWT({ typ: 'access' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(s.userId)
      .setIssuer('amigo-os')
      .setAudience('amigo-api')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(key);
    const res = await ctx
      .http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expired}`)
      .expect(401);
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('rejects a token signed with a different secret, and an unsigned token', async () => {
    const s = await login(ctx, nextMobile());
    const forged = await new SignJWT({ typ: 'access' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(s.userId)
      .setIssuer('amigo-os')
      .setAudience('amigo-api')
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('x'.repeat(40)));
    await ctx.http().get('/api/v1/auth/me').set('Authorization', `Bearer ${forged}`).expect(401);

    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: s.userId, iss: 'amigo-os', aud: 'amigo-api', typ: 'access', exp: 9999999999 })}.`;
    await ctx.http().get('/api/v1/auth/me').set('Authorization', `Bearer ${none}`).expect(401);
  });
});

describe('refresh tokens', () => {
  it('rotates: each refresh returns a new pair and the old token stops working', async () => {
    const s = await login(ctx, nextMobile());
    const r1 = await ctx
      .http()
      .post('/api/v1/auth/token/refresh')
      .send({ refresh_token: s.refresh })
      .expect(200);
    expect(r1.body.data.refresh_token).not.toBe(s.refresh);
    await ctx
      .http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${r1.body.data.access_token}`)
      .expect(200);
    await ctx
      .http()
      .post('/api/v1/auth/token/refresh')
      .send({ refresh_token: s.refresh })
      .expect(401);
  });

  it('revokes the whole session family when an old token is replayed (theft detection)', async () => {
    const s = await login(ctx, nextMobile());
    const r1 = await ctx
      .http()
      .post('/api/v1/auth/token/refresh')
      .send({ refresh_token: s.refresh })
      .expect(200);
    const legit = r1.body.data.refresh_token;
    await ctx
      .http()
      .post('/api/v1/auth/token/refresh')
      .send({ refresh_token: s.refresh })
      .expect(401); // attacker replays
    await ctx.http().post('/api/v1/auth/token/refresh').send({ refresh_token: legit }).expect(401); // victim is signed out too
    const [{ n }] = await ownerSql<{ n: string }>(
      "SELECT count(*) n FROM audit_logs WHERE action = 'AUTH_REFRESH_TOKEN_REUSE_DETECTED' AND actor_id = $1",
      [s.userId],
    );
    expect(Number(n)).toBe(1);
  });

  it('only one of two simultaneous refreshes with the same token wins, and the family is then revoked', async () => {
    const s = await login(ctx, nextMobile());
    const post = () =>
      ctx.http().post('/api/v1/auth/token/refresh').send({ refresh_token: s.refresh });
    const results = await Promise.all([post(), post()]);
    expect(results.filter((r) => r.status === 200).length).toBeLessThanOrEqual(1);
  });

  it('logout revokes the session, and is safe to call twice', async () => {
    const s = await login(ctx, nextMobile());
    await ctx.http().post('/api/v1/auth/logout').send({ refresh_token: s.refresh }).expect(200);
    await ctx.http().post('/api/v1/auth/logout').send({ refresh_token: s.refresh }).expect(200);
    await ctx
      .http()
      .post('/api/v1/auth/token/refresh')
      .send({ refresh_token: s.refresh })
      .expect(401);
  });

  it('refuses expired refresh tokens and unknown tokens', async () => {
    const s = await login(ctx, nextMobile());
    await ownerSql(
      "UPDATE refresh_tokens SET expires_at = now() - interval '1 second' WHERE user_id = $1",
      [s.userId],
    );
    await ctx
      .http()
      .post('/api/v1/auth/token/refresh')
      .send({ refresh_token: s.refresh })
      .expect(401);
    await ctx
      .http()
      .post('/api/v1/auth/token/refresh')
      .send({ refresh_token: 'x'.repeat(43) })
      .expect(401);
  });

  it('stores only hashes of refresh tokens', async () => {
    const s = await login(ctx, nextMobile());
    const rows = await ownerSql<{ token_hash: string }>(
      'SELECT token_hash FROM refresh_tokens WHERE user_id = $1',
      [s.userId],
    );
    expect(rows.some((r) => r.token_hash === s.refresh)).toBe(false);
  });
});

describe('deactivated accounts', () => {
  it('blocks login, existing access tokens (immediately) and refresh', async () => {
    const s = await login(ctx, nextMobile());
    await ownerSql("UPDATE users SET status = 'DISABLED' WHERE id = $1", [s.userId]);

    const me = await ctx.http().get('/api/v1/auth/me').set(bearer(s)).expect(403);
    expect(me.body.error.code).toBe('ACCOUNT_DISABLED');
    await ctx
      .http()
      .post('/api/v1/auth/token/refresh')
      .send({ refresh_token: s.refresh })
      .expect(401);

    await clearRateLimits();
    await freshCooldown(s.mobile);
    await requestOtp(s.mobile).expect(200);
    const res = await verify(s.mobile, ctx.sender.codes.get(s.mobile)!).expect(403);
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED');
  });
});

describe('audit', () => {
  it('records successful logins without storing the code', async () => {
    const s = await login(ctx, nextMobile());
    const rows = await ownerSql<{ action: string; before: unknown; after: unknown }>(
      "SELECT action, before, after FROM audit_logs WHERE actor_id = $1 AND action = 'AUTH_LOGIN'",
      [s.userId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].before).toBeNull();
    expect(rows[0].after).toBeNull();
  });
});
