import { Inject, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import type { RegisterDeviceDto, UpdatePreferenceDto } from './devices.dto';
import { PUSH_CATEGORIES, PUSH_SENDER, type PushSender } from './push';

const MAX_DEVICES_PER_USER = 10;

/** The stored token is the canonical subscription JSON, so the same browser always maps to the same row. */
const canonical = (s: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
  JSON.stringify({ endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } });

@Injectable()
export class DevicesService {
  constructor(
    private readonly db: DatabaseService,
    @Inject(PUSH_SENDER) private readonly sender: PushSender,
  ) {}

  config() {
    return { push_enabled: this.sender.enabled, vapid_public_key: this.sender.publicKey };
  }

  async register(userId: string, dto: RegisterDeviceDto) {
    const token = canonical(dto.subscription);
    // The same browser may have been used by someone else before (shared phone): the subscription follows the
    // CURRENT signed-in user, so alerts for the previous person stop. This is the one place that needs to touch
    // another user's row, which row-level security forbids, hence the trusted `system` context.
    const row = await this.db.system(async (tx) => {
      const saved = await tx.deviceToken.upsert({
        where: { token },
        create: { userId, token, platform: dto.platform ?? 'WEB' },
        update: { userId, lastSeenAt: new Date() },
      });
      const mine = await tx.deviceToken.findMany({
        where: { userId },
        orderBy: { lastSeenAt: 'desc' },
        select: { id: true },
      });
      const surplus = mine.slice(MAX_DEVICES_PER_USER).map((d) => d.id);
      if (surplus.length) await tx.deviceToken.deleteMany({ where: { id: { in: surplus } } });
      return saved;
    });
    return { id: row.id, registered: true };
  }

  async unregister(userId: string, endpoint: string) {
    const rows = await this.db.asUser(userId, (tx) =>
      tx.deviceToken.findMany({ select: { id: true, token: true } }),
    );
    const ids = rows
      .filter((r) => {
        try {
          return (JSON.parse(r.token) as { endpoint?: string }).endpoint === endpoint;
        } catch {
          return false;
        }
      })
      .map((r) => r.id);
    if (ids.length)
      await this.db.asUser(userId, (tx) =>
        tx.deviceToken.deleteMany({ where: { id: { in: ids } } }),
      );
    return { removed: ids.length };
  }

  async preferences(userId: string) {
    const saved = await this.db.asUser(userId, (tx) => tx.notificationPreference.findMany());
    const byCat = new Map(saved.map((p) => [p.category, p.pushEnabled]));
    return PUSH_CATEGORIES.map((c) => ({
      category: c.category,
      label: c.label,
      push_enabled: byCat.get(c.category) ?? true,
    }));
  }

  async setPreference(userId: string, dto: UpdatePreferenceDto) {
    await this.db.asUser(userId, (tx) =>
      tx.notificationPreference.upsert({
        where: { userId_category: { userId, category: dto.category } },
        create: { userId, category: dto.category, pushEnabled: dto.push_enabled },
        update: { pushEnabled: dto.push_enabled },
      }),
    );
    return this.preferences(userId);
  }
}
