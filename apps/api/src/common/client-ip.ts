import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { NextFunction, Response } from 'express';
import type { AppRequest } from './types';

const digest = (s: string) => createHash('sha256').update(s).digest();

/**
 * Per-IP rate limits need the visitor's address, but the API only ever sees our web app's server, and hosts
 * such as Vercel overwrite X-Forwarded-For on the way in. So the web app sends the visitor's IP in
 * x-amigo-client-ip together with the shared BFF_SECRET. Without a matching secret the header is ignored,
 * so nobody can pick their own IP to dodge the limits.
 */
export function clientIpMiddleware(secret: string | undefined) {
  const expected = secret ? digest(secret) : null;
  return (req: AppRequest, _res: Response, next: NextFunction) => {
    const given = req.headers['x-amigo-bff'];
    const ip = req.headers['x-amigo-client-ip'];
    if (
      expected &&
      typeof given === 'string' &&
      typeof ip === 'string' &&
      isIP(ip.trim()) &&
      timingSafeEqual(digest(given), expected)
    ) {
      req.clientIp = ip.trim();
    }
    next();
  };
}
