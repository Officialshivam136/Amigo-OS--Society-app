import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import {
  createPrismaClient,
  withContext,
  type DbContext,
  type PrismaClient,
  type Tx,
} from '@amigo/db';
import { APP_CONFIG, type AppConfig } from '../config/env';

/**
 * The only way application code touches the database. The raw client is private on purpose:
 * every query must run through one of the context helpers so row-level security always has
 * a society/user to enforce.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly prisma: PrismaClient;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.prisma = createPrismaClient(config.DATABASE_URL);
  }

  /** Acting inside one society. `societyId` must come from a verified ACTIVE membership, never from the request. */
  inSociety<T>(ctx: { societyId: string; userId: string }, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withContext(this.prisma, ctx, fn);
  }

  /** Acting as a user across their own memberships (e.g. "list my societies"). No society context. */
  asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withContext(this.prisma, { userId }, fn);
  }

  /**
   * Trusted server code only: OTP login, refresh tokens, background jobs.
   * Bypasses tenant filters. Never call this from a controller with client-influenced queries.
   */
  system<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withContext(this.prisma, { system: true } satisfies DbContext, fn);
  }

  async ping(): Promise<boolean> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.prisma.$disconnect();
  }
}
