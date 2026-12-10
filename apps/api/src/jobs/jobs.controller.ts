import { createHash, timingSafeEqual } from 'node:crypto';
import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../common/decorators';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { JobsService } from './jobs.service';

const digest = (s: string) => createHash('sha256').update(s).digest();

/**
 * Runs every background job once. For hosting where the API cannot keep timers running (serverless): a scheduler
 * (Vercel Cron, cron-job.org, GitHub Actions) calls it with "Authorization: Bearer <CRON_SECRET>". Every job is
 * idempotent, so overlapping or repeated calls are harmless. Not mounted in effect (404) when CRON_SECRET is unset.
 */
@ApiExcludeController()
@Public()
@Controller('internal/jobs')
export class JobsController {
  constructor(
    private readonly jobs: JobsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private check(auth: string | undefined) {
    const secret = this.config.CRON_SECRET;
    if (!secret) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Not found' });
    // Compare digests so the comparison takes the same time whatever the input length.
    if (!auth || !timingSafeEqual(digest(auth), digest(`Bearer ${secret}`)))
      throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Unauthorized' });
  }

  /** Vercel Cron sends GET. */
  @Get('run')
  get(@Headers('authorization') auth?: string) {
    this.check(auth);
    return this.jobs.runAllOnce();
  }

  @Post('run')
  @HttpCode(200)
  post(@Headers('authorization') auth?: string) {
    this.check(auth);
    return this.jobs.runAllOnce();
  }
}
