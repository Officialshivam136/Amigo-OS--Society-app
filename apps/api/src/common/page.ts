import { BadRequestException } from '@nestjs/common';

/** A page of results. The envelope interceptor moves `nextCursor` into `meta.next_cursor`. */
export class Page<T> {
  constructor(
    readonly items: T[],
    readonly nextCursor: string | null,
  ) {}
}

export const DEFAULT_LIMIT = 25;
export const MAX_LIMIT = 100;

export function clampLimit(limit?: number): number {
  if (!limit || limit < 1) return DEFAULT_LIMIT;
  return Math.min(limit, MAX_LIMIT);
}

/**
 * Cursor pagination over UUIDv7 ids (time-ordered, so id order == creation order).
 * Fetch `limit + 1` rows ordered by id asc starting after the cursor, then call this.
 */
export function toPage<T extends { id: string }>(rows: T[], limit: number): Page<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return new Page(items, hasMore ? encodeCursor(items[items.length - 1].id) : null);
}

export function encodeCursor(id: string): string {
  return Buffer.from(id, 'utf8').toString('base64url');
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function decodeCursor(cursor?: string): string | undefined {
  if (!cursor) return undefined;
  const id = Buffer.from(cursor, 'base64url').toString('utf8');
  if (!UUID_RE.test(id))
    throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Invalid cursor' });
  return id;
}

export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);
