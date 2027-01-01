import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

interface NotificationOptions {
  data?: Record<string, unknown>;
}
interface WorkerEvent {
  data?: { json: () => Record<string, unknown> };
  notification?: NotificationOptions & { close: () => void };
  waitUntil: (promise: Promise<unknown>) => void;
}

const apps = [
  ['resident-web', 'Complaint', '/requests/request-1'],
  ['admin-web', 'Complaint', '/complaints/request-1'],
  ['provider-web', 'ServiceBooking', '/jobs/request-1'],
] as const;

describe.each(apps)('%s notification navigation', (app, type, path) => {
  function worker(existingWindow = false) {
    const handlers: Record<string, (event: WorkerEvent) => void> = {};
    let notification: NotificationOptions = {};
    let destination: string | undefined;
    let focused = false;
    runInNewContext(
      readFileSync(new URL(`../../../apps/${app}/public/sw.js`, import.meta.url), 'utf8'),
      {
        self: {
          addEventListener: (name: string, handler: (event: WorkerEvent) => void) => {
            handlers[name] = handler;
          },
          registration: {
            showNotification: async (_title: string, options: NotificationOptions) => {
              notification = options;
            },
          },
          clients: {
            matchAll: async () =>
              existingWindow
                ? [
                    {
                      navigate: async (url: string) => {
                        destination = url;
                      },
                      focus: async () => {
                        focused = true;
                      },
                    },
                  ]
                : [],
            openWindow: async (url: string) => {
              destination = url;
            },
          },
        },
      },
    );
    return {
      async tap(payload: Record<string, unknown>) {
        let pending: Promise<unknown> = Promise.resolve();
        const waitUntil = (promise: Promise<unknown>) => {
          pending = promise;
        };
        handlers.push({ data: { json: () => payload }, waitUntil });
        await pending;
        handlers.notificationclick({ notification: { ...notification, close() {} }, waitUntil });
        await pending;
        return { destination, focused };
      },
    };
  }

  it.each([false, true])('keeps the society when an existing window is %s', async (existing) => {
    const result = await worker(existing).tap({
      reference_type: type,
      reference_id: 'request-1',
      society_id: 'society-b',
    });
    expect(result.destination).toBe(`${path}?society=society-b`);
    expect(result.focused).toBe(existing);
  });

  it('supports older notifications without a society', async () => {
    expect(
      (await worker().tap({ reference_type: type, reference_id: 'request-1' })).destination,
    ).toBe(path);
  });

  it('opens the correct society inbox for an unknown reference', async () => {
    expect(
      (await worker().tap({ reference_type: 'Unknown', society_id: 'society-b' })).destination,
    ).toBe('/notifications?society=society-b');
  });

  it('encodes reference and society IDs as data', async () => {
    const result = await worker().tap({
      reference_type: type,
      reference_id: 'request/1?x=2',
      society_id: 'society&other=1',
    });
    expect(result.destination).toContain('request%2F1%3Fx%3D2?society=society%26other%3D1');
  });
});
