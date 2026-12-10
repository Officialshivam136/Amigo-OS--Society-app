import { Body, Controller, Get, Module, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { IsString, MinLength } from 'class-validator';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { Public } from '../src/common/decorators';
import { configureApp } from '../src/app.setup';
import { loadConfig } from '../src/config/env';

class EchoDto {
  @IsString() @MinLength(3) name!: string;
}

@Public()
@Controller('probe')
class ProbeController {
  @Post() echo(@Body() dto: EchoDto) {
    return dto;
  }
  @Get('boom') boom(): never {
    throw new Error('secret database password is hunter2');
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

let app: INestApplication;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule, ProbeModule] }).compile();
  app = mod.createNestApplication();
  configureApp(app, loadConfig());
  await app.init();
});
afterAll(() => app.close());

describe('response envelope', () => {
  it('wraps success with data and a request id (also echoed as a header)', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toMatchObject({ success: true, data: { status: 'ok', database: 'up' } });
    expect(res.body.meta.request_id).toMatch(UUID);
    expect(res.headers['x-request-id']).toBe(res.body.meta.request_id);
  });

  it('keeps a well-formed caller request id and replaces a malformed one', async () => {
    const good = '11111111-2222-3333-4444-555555555555';
    const a = await request(app.getHttpServer()).get('/api/v1/health').set('x-request-id', good);
    expect(a.body.meta.request_id).toBe(good);
    const b = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('x-request-id', 'not-a-uuid<script>');
    expect(b.body.meta.request_id).toMatch(UUID);
  });

  it('wraps errors in the standard error envelope', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/missing').expect(404);
    expect(res.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND', details: [] } });
    expect(res.body.meta.request_id).toMatch(UUID);
  });

  it('never leaks the message of an unexpected error', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/probe/boom').expect(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('hunter2');
  });
});

describe('input validation', () => {
  it('returns VALIDATION_ERROR with per-field details', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/probe')
      .send({ name: 'x' })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0].field).toBe('name');
  });

  it('rejects unknown fields so clients cannot smuggle society_id or user_id', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/probe')
      .send({ name: 'valid', society_id: 'other-society', userId: 'someone-else' })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('accepts a valid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/probe')
      .send({ name: 'valid' })
      .expect(201);
    expect(res.body.data).toEqual({ name: 'valid' });
  });
});

describe('security headers', () => {
  it('sends helmet headers', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
