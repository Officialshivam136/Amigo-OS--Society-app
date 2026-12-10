import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

/** The standard 429 response, with how long to wait. */
export function rateLimited(retryAfterSeconds: number): HttpException {
  return new HttpException(
    {
      code: 'RATE_LIMITED',
      message: 'Too many attempts. Please wait and try again.',
      details: [{ retry_after_seconds: retryAfterSeconds }],
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

/**
 * Sliding-window limiter backed by Postgres so every API instance shares one view.
 * Replace the internals with Redis later; callers will not change.
 */
@Injectable()
export class RateLimiterService {
  constructor(private readonly db: DatabaseService) {}

  /** Records one hit, or throws 429 if `limit` hits already happened within the window. */
  async hit(bucket: string, key: string, limit: number, windowSeconds: number): Promise<void> {
    const retryAfter = await this.db.system(async (tx) => {
      // Serialise concurrent hits for the same key so the limit cannot be overshot by a race.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${bucket}:${key}`}))`;
      const since = new Date(Date.now() - windowSeconds * 1000);
      const recent = await tx.rateLimitEvent.findMany({
        where: { bucket, key, createdAt: { gte: since } },
        orderBy: { createdAt: 'asc' },
        take: limit,
        select: { createdAt: true },
      });
      if (recent.length >= limit) {
        const frees = recent[0].createdAt.getTime() + windowSeconds * 1000;
        return Math.max(1, Math.ceil((frees - Date.now()) / 1000));
      }
      await tx.rateLimitEvent.create({ data: { bucket, key } });
      return null;
    });
    if (retryAfter !== null) throw rateLimited(retryAfter);
  }

  /** Housekeeping; run from a scheduled job. */
  async purge(olderThanSeconds = 86_400): Promise<number> {
    const before = new Date(Date.now() - olderThanSeconds * 1000);
    const res = await this.db.system((tx) =>
      tx.rateLimitEvent.deleteMany({ where: { createdAt: { lt: before } } }),
    );
    return res.count;
  }
}
