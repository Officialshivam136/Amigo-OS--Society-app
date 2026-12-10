import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { AttachmentsService } from '../complaints/attachments.service';
import { ComplaintJobsService } from '../complaints/complaint-jobs.service';
import { DatabaseService } from '../database/database.service';
import { PushWorker } from '../notifications/push.worker';
import { RateLimiterService } from '../rate-limit/rate-limiter.service';

interface Job {
  name: string;
  everyMs: number;
  run: () => Promise<unknown>;
}

/**
 * In-process scheduler. Every job is idempotent and safe to run on several instances at once (see the notes on each
 * job), so no leader election is needed yet. When load calls for it, the same methods move behind a queue worker.
 */
@Injectable()
export class JobsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Jobs');
  private timers: NodeJS.Timeout[] = [];
  private readonly running = new Set<string>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
    private readonly push: PushWorker,
    private readonly complaints: ComplaintJobsService,
    private readonly attachments: AttachmentsService,
    private readonly limiter: RateLimiterService,
  ) {}

  readonly jobs: Job[] = [
    { name: 'push-dispatch', everyMs: 5_000, run: () => this.push.dispatch() },
    { name: 'overdue-alerts', everyMs: 5 * 60_000, run: () => this.complaints.overdueAlerts() },
    {
      name: 'confirmation-reminders',
      everyMs: 30 * 60_000,
      run: () => this.complaints.confirmationReminders(),
    },
    { name: 'auto-close', everyMs: 10 * 60_000, run: () => this.complaints.autoClose() },
    { name: 'housekeeping', everyMs: 60 * 60_000, run: () => this.housekeeping() },
  ];

  onApplicationBootstrap() {
    const enabled = this.config.JOBS_ENABLED ?? this.config.NODE_ENV !== 'test';
    if (!enabled) return;
    for (const job of this.jobs) {
      const t = setInterval(() => void this.runJob(job), job.everyMs);
      t.unref(); // never keep the process alive just for a timer
      this.timers.push(t);
    }
    this.log.log(`Started ${this.jobs.length} background jobs`);
  }

  onApplicationShutdown() {
    this.timers.forEach(clearInterval);
    this.timers = [];
  }

  /** Runs one job now. A job that is still running on this instance is not started twice. Errors are logged, not thrown. */
  async runJob(job: Job): Promise<void> {
    if (this.running.has(job.name)) return;
    this.running.add(job.name);
    try {
      await job.run();
    } catch (e) {
      this.log.error(`Job ${job.name} failed: ${(e as Error).message}`);
    } finally {
      this.running.delete(job.name);
    }
  }

  /** Runs every job once, one after another, and reports how long each took. Used by the scheduler endpoint. */
  async runAllOnce() {
    const ran: { job: string; ms: number; skipped?: boolean }[] = [];
    for (const job of this.jobs) {
      const start = Date.now();
      const skipped = this.running.has(job.name);
      await this.runJob(job);
      ran.push({ job: job.name, ms: Date.now() - start, ...(skipped ? { skipped } : {}) });
    }
    return { ran };
  }

  /** Deletes data that has outlived its purpose. Nothing here touches complaints or audit history. */
  async housekeeping() {
    const day = 86_400_000;
    const now = Date.now();
    const rateLimits = await this.limiter.purge();
    const result = await this.db.system(async (tx) => ({
      idempotency: (
        await tx.idempotencyKey.deleteMany({ where: { expiresAt: { lt: new Date() } } })
      ).count,
      otp: (await tx.otpChallenge.deleteMany({ where: { expiresAt: { lt: new Date(now - day) } } }))
        .count,
      // Keep rotated/revoked tokens until they would have expired anyway: they are how token theft is detected.
      refresh: (
        await tx.refreshToken.deleteMany({ where: { expiresAt: { lt: new Date(now - 7 * day) } } })
      ).count,
    }));
    const orphans = await this.attachments.purgeOrphans();
    return { rateLimits, ...result, orphanUploads: orphans };
  }
}
