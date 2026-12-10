import * as webpushModule from 'web-push';
import type { AppConfig } from '../config/env';

// web-push is CommonJS: depending on how the code is compiled (Nest build vs. ESM tooling) its API is on the namespace or on .default.
const webpush: typeof import('web-push') =
  (webpushModule as unknown as { default?: typeof import('web-push') }).default ?? webpushModule;

export const PUSH_SENDER = Symbol('PUSH_SENDER');

export interface PushSubscriptionJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushPayload {
  title: string;
  body: string;
  type: string;
  notification_id: string;
  society_id: string;
  reference_type: string | null;
  reference_id: string | null;
}

export type PushResult =
  | { ok: true }
  /** `gone`: the browser says this subscription no longer exists, so it must be forgotten. */
  | { ok: false; gone: boolean; error: string };

/**
 * One interface for "deliver a phone alert", so web push (VAPID) can be replaced by FCM for native apps
 * without touching the queue or the notification rules.
 */
export interface PushSender {
  readonly enabled: boolean;
  readonly publicKey: string | null;
  send(sub: PushSubscriptionJson, payload: PushPayload): Promise<PushResult>;
}

export class DisabledPushSender implements PushSender {
  readonly enabled = false;
  readonly publicKey = null;
  async send(): Promise<PushResult> {
    return { ok: false, gone: false, error: 'push is not configured' };
  }
}

export class WebPushSender implements PushSender {
  readonly enabled = true;
  readonly publicKey: string;

  constructor(config: AppConfig) {
    this.publicKey = config.VAPID_PUBLIC_KEY!;
    webpush.setVapidDetails(config.VAPID_SUBJECT, this.publicKey, config.VAPID_PRIVATE_KEY!);
  }

  async send(sub: PushSubscriptionJson, payload: PushPayload): Promise<PushResult> {
    try {
      await webpush.sendNotification(sub, JSON.stringify(payload), {
        TTL: 60 * 60 * 24, // a stale alert is worse than none
        urgency: 'normal',
        timeout: 10_000,
      });
      return { ok: true };
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      // 404/410 mean the subscription is permanently gone. Log the status only, never the payload or endpoint.
      return {
        ok: false,
        gone: status === 404 || status === 410,
        error: status ? `push service returned ${status}` : 'push service unreachable',
      };
    }
  }
}

export function createPushSender(config: AppConfig): PushSender {
  return config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY
    ? new WebPushSender(config)
    : new DisabledPushSender();
}

/** Alert categories people can switch on or off. The in-app inbox always keeps every notification. */
export const PUSH_CATEGORIES = [
  { category: 'COMPLAINT_UPDATES', label: 'Updates on my complaints' },
  { category: 'PARKING_UPDATES', label: 'Updates on parking reports' },
  { category: 'SERVICES', label: 'Updates on home services' },
  { category: 'PRIVATE_CASES', label: 'Updates on private cases' },
  { category: 'MESSAGES', label: 'New messages on a complaint or report' },
  { category: 'REMINDERS', label: 'Reminders and overdue alerts' },
  { category: 'ANNOUNCEMENTS', label: 'Notices from the society office' },
] as const;

const BY_TYPE: Record<string, string> = {
  COMPLAINT_COMMENT: 'MESSAGES',
  PARKING_COMMENT: 'MESSAGES',
  NEIGHBOUR_COMMENT: 'MESSAGES',
  COMPLAINT_OVERDUE: 'REMINDERS',
  COMPLAINT_REMINDER: 'REMINDERS',
  ANNOUNCEMENT: 'ANNOUNCEMENTS',
};
export const categoryOf = (type: string): string =>
  BY_TYPE[type] ??
  (type.startsWith('PARKING_')
    ? 'PARKING_UPDATES'
    : type.startsWith('NEIGHBOUR_')
      ? 'PRIVATE_CASES'
      : type.startsWith('BOOKING_')
        ? 'SERVICES'
        : 'COMPLAINT_UPDATES');
