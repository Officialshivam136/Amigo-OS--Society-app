import { describe, expect, it } from 'vitest';
import { clientIpMiddleware } from '../src/common/client-ip';
import type { AppRequest } from '../src/common/types';

const SECRET = 'a-shared-secret-that-is-long-enough-1234';
function run(secret: string | undefined, headers: Record<string, string>) {
  const req = { headers } as unknown as AppRequest;
  let called = false;
  clientIpMiddleware(secret)(req, {} as never, () => {
    called = true;
  });
  expect(called).toBe(true);
  return req.clientIp;
}

describe('visitor IP from our own web app', () => {
  it('is used when the web app vouches for it with the shared secret', () => {
    expect(run(SECRET, { 'x-amigo-bff': SECRET, 'x-amigo-client-ip': '203.0.113.7' })).toBe(
      '203.0.113.7',
    );
    expect(run(SECRET, { 'x-amigo-bff': SECRET, 'x-amigo-client-ip': '2001:db8::1' })).toBe(
      '2001:db8::1',
    );
  });

  it('is ignored with a wrong or missing secret, so callers cannot choose their own IP', () => {
    expect(
      run(SECRET, { 'x-amigo-bff': 'guess', 'x-amigo-client-ip': '203.0.113.7' }),
    ).toBeUndefined();
    expect(run(SECRET, { 'x-amigo-client-ip': '203.0.113.7' })).toBeUndefined();
    expect(
      run(undefined, { 'x-amigo-bff': SECRET, 'x-amigo-client-ip': '203.0.113.7' }),
    ).toBeUndefined();
  });

  it('ignores values that are not IP addresses', () => {
    expect(
      run(SECRET, { 'x-amigo-bff': SECRET, 'x-amigo-client-ip': 'evil, 1.2.3.4' }),
    ).toBeUndefined();
    expect(run(SECRET, { 'x-amigo-bff': SECRET, 'x-amigo-client-ip': '' })).toBeUndefined();
  });
});
