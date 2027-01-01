import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { RegisterDeviceDto } from '../src/notifications/devices.dto';

const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/test-device',
  keys: { p256dh: 'test-public-key-with-enough-characters', auth: 'test-auth-key-value' },
};
const check = (value: object) =>
  validate(plainToInstance(RegisterDeviceDto, value), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

describe('browser push subscription validation', () => {
  it.each([null, 1800000000000, undefined])(
    'accepts browser expirationTime %s',
    async (expirationTime) => {
      expect(await check({ subscription: { ...subscription, expirationTime } })).toEqual([]);
    },
  );

  it.each(['tomorrow', -1])('rejects invalid expirationTime %s', async (expirationTime) => {
    expect(await check({ subscription: { ...subscription, expirationTime } })).not.toEqual([]);
  });

  it('continues to reject unknown subscription fields', async () => {
    expect(await check({ subscription: { ...subscription, userId: 'another-user' } })).not.toEqual(
      [],
    );
  });
});
