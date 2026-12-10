import { Inject, Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import {
  PUSH_SENDER,
  categoryOf,
  type PushPayload,
  type PushSender,
  type PushSubscriptionJson,
} from './push';

const MAX_ATTEMPTS = 5;
const LEASE_SECONDS = 120;
/** 30 s, 2 min, 8 min, 32 min: then give up. */
const backoffSeconds = (attempt: number) => 30 * 4 ** (attempt - 1);
/** An alert about something that happened yesterday is noise. */
const MAX_AGE_HOURS = 24;

interface Claimed {
  id: string;
  user_id: string;
  society_id: string;
  type: string;
  title: string;
  message: string;
  reference_type: string | null;
  reference_id: string | null;
  push_attempts: number;
  created_at: Date;
  read_at: Date | null;
}

export interface DispatchSummary {
  claimed: number;
  sent: number;
  skipped: number;
  retried: number;
  failed: number;
}

/**
 * Delivers phone alerts for notifications. Postgres is the queue: rows are claimed with SKIP LOCKED and a lease, so
 * several API instances can run this at once and a crashed worker's claims simply expire and are retried.
 */
@Injectable()
export class PushWorker {
  private readonly log = new Logger('PushWorker');

  constructor(
    private readonly db: DatabaseService,
    @Inject(PUSH_SENDER) private readonly sender: PushSender,
  ) {}

  async dispatch(limit = 50): Promise<DispatchSummary> {
    const summary: DispatchSummary = { claimed: 0, sent: 0, skipped: 0, retried: 0, failed: 0 };

    const rows = await this.db.system(
      (tx) =>
        tx.$queryRaw<Claimed[]>`
        UPDATE notifications SET push_next_at = now() + make_interval(secs => ${LEASE_SECONDS})
        WHERE id IN (
          SELECT id FROM notifications
          WHERE push_status = 'PENDING' AND (push_next_at IS NULL OR push_next_at <= now())
          ORDER BY id
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        RETURNING id, user_id, society_id, type, title, message, reference_type, reference_id,
                  push_attempts, created_at, read_at`,
    );
    summary.claimed = rows.length;

    for (const n of rows) {
      try {
        const outcome = await this.deliver(n);
        summary[outcome] += 1;
      } catch (e) {
        // Never let one bad row stop the batch. The lease expires and it is retried.
        this.log.error(`Push dispatch failed for notification ${n.id}: ${(e as Error).message}`);
      }
    }
    return summary;
  }

  private async deliver(n: Claimed): Promise<'sent' | 'skipped' | 'retried' | 'failed'> {
    const skip = (reason: string) =>
      this.finish(n.id, 'SKIPPED', n.push_attempts, null, reason).then(() => 'skipped' as const);

    if (!this.sender.enabled) return skip('push not configured');
    if (n.read_at) return skip('already read');
    if (Date.now() - n.created_at.getTime() > MAX_AGE_HOURS * 3600_000) return skip('too old');

    const { tokens, optedOut } = await this.db.system(async (tx) => {
      const pref = await tx.notificationPreference.findUnique({
        where: { userId_category: { userId: n.user_id, category: categoryOf(n.type) } },
      });
      if (pref && !pref.pushEnabled) return { tokens: [], optedOut: true };
      return {
        tokens: await tx.deviceToken.findMany({ where: { userId: n.user_id } }),
        optedOut: false,
      };
    });
    if (optedOut) return skip('opted out');
    if (!tokens.length) return skip('no device');

    const payload: PushPayload = {
      title: n.title,
      body: n.message,
      type: n.type,
      notification_id: n.id,
      society_id: n.society_id,
      reference_type: n.reference_type,
      reference_id: n.reference_id,
    };

    let delivered = 0;
    let lastError = '';
    const gone: string[] = [];
    for (const t of tokens) {
      let sub: PushSubscriptionJson;
      try {
        sub = JSON.parse(t.token) as PushSubscriptionJson;
      } catch {
        gone.push(t.id);
        continue;
      }
      const r = await this.sender.send(sub, payload);
      if (r.ok) delivered += 1;
      else if (r.gone) gone.push(t.id);
      else lastError = r.error;
    }
    if (gone.length) {
      await this.db.system((tx) => tx.deviceToken.deleteMany({ where: { id: { in: gone } } }));
    }

    if (delivered > 0) {
      await this.finish(n.id, 'SENT', n.push_attempts + 1, null, null);
      return 'sent';
    }
    if (!lastError) return skip('no valid device'); // every device was gone

    const attempts = n.push_attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      this.log.warn(
        `Giving up on push for notification ${n.id} after ${attempts} attempts: ${lastError}`,
      );
      await this.finish(n.id, 'FAILED', attempts, null, lastError);
      return 'failed';
    }
    await this.finish(
      n.id,
      'PENDING',
      attempts,
      new Date(Date.now() + backoffSeconds(attempts) * 1000),
      lastError,
    );
    return 'retried';
  }

  private finish(
    id: string,
    status: string,
    attempts: number,
    nextAt: Date | null,
    error: string | null,
  ) {
    return this.db.system((tx) =>
      tx.notification.update({
        where: { id },
        data: { pushStatus: status, pushAttempts: attempts, pushNextAt: nextAt, pushError: error },
      }),
    );
  }
}
