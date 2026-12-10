import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { errors, jwtVerify, SignJWT } from 'jose';
import { APP_CONFIG, type AppConfig } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { writeAudit } from '../audit/audit';
import type { RequestMeta } from '../common/types';

const ISSUER = 'amigo-os';
const AUDIENCE = 'amigo-api';

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: 'Bearer';
  expires_in: number;
}

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const newRefreshToken = () => randomBytes(32).toString('base64url');

@Injectable()
export class TokenService {
  private readonly key: Uint8Array;

  constructor(
    private readonly db: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.key = new TextEncoder().encode(config.JWT_ACCESS_SECRET);
  }

  // ---------- access tokens (short-lived, stateless) ----------

  private async signAccess(userId: string): Promise<{ token: string; expiresIn: number }> {
    const expiresIn = this.config.ACCESS_TOKEN_TTL_MINUTES * 60;
    const token = await new SignJWT({ typ: 'access' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${expiresIn}s`)
      .setJti(randomUUID())
      .sign(this.key);
    return { token, expiresIn };
  }

  async verifyAccess(token: string): Promise<{ userId: string }> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
      });
      if (payload.typ !== 'access' || !payload.sub) throw new Error('wrong token type');
      return { userId: payload.sub };
    } catch (err) {
      if (err instanceof errors.JWTExpired) {
        throw new UnauthorizedException({
          code: 'TOKEN_EXPIRED',
          message: 'Your session has expired.',
        });
      }
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Please sign in.' });
    }
  }

  // ---------- refresh tokens (long-lived, opaque, rotated on every use) ----------

  private refreshExpiry(): Date {
    return new Date(Date.now() + this.config.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
  }

  /** New login: starts a new token family. */
  async startSession(userId: string, meta: RequestMeta): Promise<TokenPair> {
    const refresh = newRefreshToken();
    await this.db.system((tx) =>
      tx.refreshToken.create({
        data: {
          userId,
          familyId: randomUUID(),
          tokenHash: sha256(refresh),
          expiresAt: this.refreshExpiry(),
          userAgent: meta.userAgent,
          ip: meta.ip,
        },
      }),
    );
    return this.pair(userId, refresh);
  }

  /**
   * Exchanges a refresh token for a new pair. Each token works once. Presenting a token that was already
   * rotated means it was copied: the whole family is revoked and the real owner must sign in again.
   */
  async rotate(presented: string, meta: RequestMeta): Promise<TokenPair> {
    const next = newRefreshToken();
    // No exception is thrown inside the transaction, so revocations commit.
    const outcome = await this.db.system(async (tx) => {
      const now = new Date();
      const row = await tx.refreshToken.findUnique({ where: { tokenHash: sha256(presented) } });
      if (!row) return { ok: false as const };

      const revokeFamily = () =>
        tx.refreshToken.updateMany({
          where: { familyId: row.familyId, revokedAt: null },
          data: { revokedAt: now },
        });

      if (row.revokedAt && !row.rotatedAt) return { ok: false as const }; // logged out
      if (row.rotatedAt || row.revokedAt) {
        await revokeFamily();
        await writeAudit(tx, {
          actorId: row.userId,
          action: 'AUTH_REFRESH_TOKEN_REUSE_DETECTED',
          entityType: 'User',
          entityId: row.userId,
          meta,
        });
        return { ok: false as const };
      }
      if (row.expiresAt <= now) return { ok: false as const };

      const user = await tx.user.findUnique({ where: { id: row.userId } });
      if (!user || user.status !== 'ACTIVE') {
        await revokeFamily();
        return { ok: false as const };
      }

      const claimed = await tx.refreshToken.updateMany({
        where: { id: row.id, rotatedAt: null, revokedAt: null },
        data: { rotatedAt: now },
      });
      if (claimed.count !== 1) {
        await revokeFamily(); // two requests raced with the same token
        return { ok: false as const };
      }
      await tx.refreshToken.create({
        data: {
          userId: row.userId,
          familyId: row.familyId,
          tokenHash: sha256(next),
          expiresAt: this.refreshExpiry(),
          userAgent: meta.userAgent,
          ip: meta.ip,
        },
      });
      return { ok: true as const, userId: row.userId };
    });

    if (!outcome.ok) {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Please sign in again.',
      });
    }
    return this.pair(outcome.userId, next);
  }

  /** Logout: ends this device's session (the whole token family). Idempotent. */
  async revoke(presented: string): Promise<void> {
    await this.db.system(async (tx) => {
      const row = await tx.refreshToken.findUnique({ where: { tokenHash: sha256(presented) } });
      if (!row) return;
      await tx.refreshToken.updateMany({
        where: { familyId: row.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  }

  private async pair(userId: string, refresh: string): Promise<TokenPair> {
    const { token, expiresIn } = await this.signAccess(userId);
    return {
      access_token: token,
      refresh_token: refresh,
      token_type: 'Bearer',
      expires_in: expiresIn,
    };
  }
}
