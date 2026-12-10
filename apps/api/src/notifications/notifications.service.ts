import { Injectable, NotFoundException } from '@nestjs/common';
import type { Tx } from '@amigo/db';
import { clampLimit, decodeCursor, Page, toPage } from '../common/page';
import type { TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import type { PageQueryDto } from '../societies/societies.dto';

export interface NewNotification {
  societyId: string;
  userId: string;
  type: string;
  title: string;
  message: string;
  referenceType?: string;
  referenceId?: string;
  /** One notification per (user, dedupeKey): retries and double events never notify twice. */
  dedupeKey: string;
}

/**
 * In-app notifications. Messages carry the complaint NUMBER and a status, never the complaint text,
 * because notification previews appear on lock screens. Push delivery (FCM) is layered on in a later sprint.
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly db: DatabaseService) {}

  /** Writes in the caller's transaction so a notification exists if and only if the change committed. */
  static async create(tx: Tx, entries: NewNotification[]): Promise<void> {
    if (!entries.length) return;
    await tx.notification.createMany({ data: entries, skipDuplicates: true });
  }

  async list(t: TenantContext, q: PageQueryDto & { unread?: boolean }) {
    const limit = clampLimit(q.limit);
    const after = decodeCursor(q.cursor);
    const rows = await this.db.inSociety(t, (tx) =>
      tx.notification.findMany({
        where: { userId: t.userId, ...(q.unread ? { readAt: null } : {}) },
        orderBy: { id: 'desc' },
        take: limit + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      }),
    );
    const page = toPage(rows, limit);
    return new Page(
      page.items.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        reference_type: n.referenceType,
        reference_id: n.referenceId,
        read: n.readAt !== null,
        created_at: n.createdAt,
      })),
      page.nextCursor,
    );
  }

  async unreadCount(t: TenantContext) {
    const count = await this.db.inSociety(t, (tx) =>
      tx.notification.count({ where: { userId: t.userId, readAt: null } }),
    );
    return { count };
  }

  async markRead(t: TenantContext, id: string) {
    const res = await this.db.inSociety(t, (tx) =>
      tx.notification.updateMany({
        where: { id, userId: t.userId, readAt: null },
        data: { readAt: new Date() },
      }),
    );
    if (res.count === 0) {
      const exists = await this.db.inSociety(t, (tx) =>
        tx.notification.findFirst({ where: { id, userId: t.userId } }),
      );
      if (!exists)
        throw new NotFoundException({ code: 'NOT_FOUND', message: 'Notification not found' });
    }
    return { id, read: true };
  }

  async markAllRead(t: TenantContext) {
    const res = await this.db.inSociety(t, (tx) =>
      tx.notification.updateMany({
        where: { userId: t.userId, readAt: null },
        data: { readAt: new Date() },
      }),
    );
    return { updated: res.count };
  }
}
