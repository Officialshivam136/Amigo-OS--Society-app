import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { S3Storage, presignUrl, signHeaders } from '../src/storage/s3-storage';
import { createTestApp, type TestContext } from './helpers';

// AWS's own published examples for Signature Version 4 (S3 developer guide, "examplebucket").
const AWS_EXAMPLE = {
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  region: 'us-east-1',
};
const MAY_24_2013 = new Date('2013-05-24T00:00:00Z');
const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

describe('S3 request signing', () => {
  it('matches the AWS presigned-URL example', () => {
    const url = presignUrl(
      AWS_EXAMPLE,
      {
        method: 'GET',
        host: 'examplebucket.s3.amazonaws.com',
        path: '/test.txt',
        payloadHash: 'UNSIGNED-PAYLOAD',
        now: MAY_24_2013,
      },
      86400,
    );
    expect(new URL(url).searchParams.get('X-Amz-Signature')).toBe(
      'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
    );
  });

  it('matches the AWS signed-header GET example', () => {
    const h = signHeaders(AWS_EXAMPLE, {
      method: 'GET',
      host: 'examplebucket.s3.amazonaws.com',
      path: '/test.txt',
      headers: { range: 'bytes=0-9' },
      payloadHash: EMPTY,
      now: MAY_24_2013,
    });
    expect(h.authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, ' +
        'SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, ' +
        'Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
    );
  });
});

describe('S3 storage driver', () => {
  const cfg = {
    S3_ENDPOINT: 'https://acct.r2.cloudflarestorage.com',
    S3_REGION: 'auto',
    S3_BUCKET: 'amigo-uploads',
    S3_ACCESS_KEY_ID: 'AKID',
    S3_SECRET_ACCESS_KEY: 'secret',
  };

  it('signs uploads for the declared type only, with path-style URLs for custom endpoints', () => {
    const s = new S3Storage(cfg);
    const up = s.presignUpload('soc/1/photo.jpg', 'image/jpeg');
    const u = new URL(up.url);
    expect(u.origin + u.pathname).toBe(
      'https://acct.r2.cloudflarestorage.com/amigo-uploads/soc/1/photo.jpg',
    );
    expect(u.searchParams.get('X-Amz-SignedHeaders')).toBe('content-type;host');
    expect(u.searchParams.get('X-Amz-Expires')).toBe('900');
    expect(up.headers['Content-Type']).toBe('image/jpeg');

    const down = new URL(s.presignDownload('soc/1/photo.jpg', 'my "photo".jpg', 'image/jpeg').url);
    expect(down.searchParams.get('response-content-disposition')).toBe(
      'inline; filename="my _photo_.jpg"',
    );
    expect(down.searchParams.get('X-Amz-Expires')).toBe('300');
  });

  it('keeps the path of an endpoint that has one (Supabase Storage)', () => {
    const s = new S3Storage({
      ...cfg,
      S3_ENDPOINT: 'https://proj.supabase.co/storage/v1/s3',
      S3_REGION: 'ap-south-1',
    });
    const u = new URL(s.presignUpload('soc/1/photo.jpg', 'image/jpeg').url);
    expect(u.origin + u.pathname).toBe(
      'https://proj.supabase.co/storage/v1/s3/amigo-uploads/soc/1/photo.jpg',
    );
    expect(u.searchParams.get('X-Amz-Credential')).toContain('/ap-south-1/s3/aws4_request');
  });

  it('uses the bucket host name on AWS', () => {
    const s = new S3Storage({ ...cfg, S3_ENDPOINT: undefined, S3_REGION: 'ap-south-1' });
    const u = new URL(s.presignUpload('a/b.png', 'image/png').url);
    expect(u.host).toBe('amigo-uploads.s3.ap-south-1.amazonaws.com');
    expect(u.pathname).toBe('/a/b.png');
    expect(u.searchParams.get('X-Amz-Credential')).toMatch(/\/ap-south-1\/s3\/aws4_request$/);
  });

  it('reads size, first bytes and deletes with signed requests, and treats 404 as missing', async () => {
    const calls: { url: string; method: string; headers: Record<string, string> }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      calls.push({ url, method: String(init.method), headers });
      if (url.endsWith('/gone.jpg')) return new Response(null, { status: 404 });
      if (init.method === 'HEAD')
        return new Response(null, { status: 200, headers: { 'content-length': '2048' } });
      if (init.method === 'GET')
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), { status: 206 });
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    const s = new S3Storage(cfg, fake);
    expect(await s.stat('x/photo.jpg')).toEqual({ size: 2048 });
    expect(await s.stat('x/gone.jpg')).toBeNull();
    expect(Array.from((await s.readHead('x/photo.jpg', 4))!)).toEqual([0xff, 0xd8, 0xff, 0xe0]);
    await s.remove('x/photo.jpg');
    await s.remove('x/gone.jpg'); // already gone is fine
    const get = calls.find((c) => c.method === 'GET')!;
    expect(get.headers.range).toBe('bytes=0-3');
    expect(get.headers.authorization).toMatch(/SignedHeaders=host;range;x-amz-content-sha256/);
    expect(
      calls.every((c) => c.url.startsWith('https://acct.r2.cloudflarestorage.com/amigo-uploads/')),
    ).toBe(true);
  });
});

describe('scheduled jobs endpoint', () => {
  let withSecret: TestContext;
  let without: TestContext;
  beforeAll(async () => {
    withSecret = await createTestApp({ config: { CRON_SECRET: 'test-cron-secret-0123456789' } });
    without = await createTestApp();
  });
  afterAll(async () => {
    await withSecret.app.close();
    await without.app.close();
  });

  it('runs every job once for the scheduler, and refuses everyone else', async () => {
    const run = await withSecret
      .http()
      .get('/api/v1/internal/jobs/run')
      .set('Authorization', 'Bearer test-cron-secret-0123456789')
      .expect(200);
    expect(run.body.data.ran.map((r: { job: string }) => r.job)).toEqual([
      'push-dispatch',
      'overdue-alerts',
      'confirmation-reminders',
      'auto-close',
      'housekeeping',
    ]);
    await withSecret
      .http()
      .post('/api/v1/internal/jobs/run')
      .set('Authorization', 'Bearer test-cron-secret-0123456789')
      .expect(200);
    await withSecret.http().get('/api/v1/internal/jobs/run').expect(401);
    await withSecret
      .http()
      .get('/api/v1/internal/jobs/run')
      .set('Authorization', 'Bearer wrong')
      .expect(401);
    // Switched off entirely without a secret.
    await without
      .http()
      .get('/api/v1/internal/jobs/run')
      .set('Authorization', 'Bearer anything')
      .expect(404);
  });

  it('keeps the local upload routes off when a cloud bucket is used', async () => {
    const cloud = await createTestApp({
      config: {
        STORAGE_DRIVER: 's3',
        S3_BUCKET: 'b',
        S3_ACCESS_KEY_ID: 'k',
        S3_SECRET_ACCESS_KEY: 's',
        S3_ENDPOINT: 'https://example.invalid',
      },
    });
    try {
      await cloud.http().get('/api/v1/storage/download/anything').expect(404);
    } finally {
      await cloud.app.close();
    }
  });
});

describe('visitor IP behind a host that rewrites X-Forwarded-For', () => {
  const SECRET = 'bff-secret-for-the-test-suite-0123456789';
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp({ config: { BFF_SECRET: SECRET } });
  });
  afterAll(() => ctx.app.close());

  it('applies the per-IP code limit to the visitor, not to our web server', async () => {
    const octet = () => Math.floor(Math.random() * 250) + 1;
    const visitor = `198.51.${octet()}.${octet()}`;
    const ask = (ip: string) =>
      ctx
        .http()
        .post('/api/v1/auth/otp/request')
        .set({ 'x-amigo-bff': SECRET, 'x-amigo-client-ip': ip })
        // Random numbers: nextMobile() restarts in every test process and may already be rate limited.
        .send({ mobile: `+9197${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}` });
    for (let i = 0; i < 30; i++) await ask(visitor).expect(200);
    const blocked = await ask(visitor);
    expect(blocked.status).toBe(429);
    // Someone else on the same web server is unaffected.
    await ask(`203.0.${octet()}.${octet()}`).expect(200);
  });
});
