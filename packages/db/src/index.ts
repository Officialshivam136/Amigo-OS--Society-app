import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from './generated/client';

export * from './generated/client';
export * from './generated/enums';

/** Who a database call is acting for. Row-level security reads these values. */
export interface DbContext {
  /** Society the caller is acting in. Must come from a verified membership, never from request input. */
  societyId?: string;
  /** Authenticated user. */
  userId?: string;
  /**
   * Trusted server code only (OTP login, refresh tokens, background jobs, seeding).
   * Bypasses tenant filters, so it must never be reachable from request handlers directly.
   */
  system?: boolean;
}

export type Tx = Prisma.TransactionClient;

export function createPrismaClient(connectionString: string): PrismaClient {
  // Force UTC for the session. The Prisma pg adapter writes UTC clock values, which Postgres would otherwise
  // interpret in the server's timezone and silently shift every timestamp (seen on a machine set to IST).
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString, options: '-c timezone=UTC' }),
  });
}

/**
 * Runs `fn` in ONE transaction with the RLS context set via transaction-local settings.
 * Because the settings are local to the transaction they cannot leak between pooled connections.
 * All reads and writes inside `fn` are also atomic.
 */
export async function withContext<T>(
  prisma: PrismaClient,
  ctx: DbContext,
  fn: (tx: Tx) => Promise<T>,
  options?: { timeoutMs?: number },
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT
        set_config('app.society_id', ${ctx.societyId ?? ''}, true),
        set_config('app.user_id', ${ctx.userId ?? ''}, true),
        set_config('app.system', ${ctx.system ? 'on' : ''}, true)`;
      return fn(tx);
    },
    { timeout: options?.timeoutMs ?? 10_000, maxWait: 5_000 },
  );
}
