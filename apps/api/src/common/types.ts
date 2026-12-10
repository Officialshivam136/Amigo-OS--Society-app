import type { Request } from 'express';
import type { MembershipRole } from '@amigo/shared';

export interface AuthContext {
  userId: string;
  isPlatformAdmin: boolean;
}

/** Society the caller is acting in. Always derived from a verified ACTIVE membership, never trusted from the client. */
export interface TenantContext {
  societyId: string;
  membershipId: string;
  role: MembershipRole;
  userId: string;
}

export interface RequestMeta {
  requestId?: string;
  ip?: string;
  userAgent?: string;
}

/** Express request after the guards have run. `auth` and `tenant` are set only by AuthGuard / TenantGuard. */
export type AppRequest = Request & {
  auth?: AuthContext;
  tenant?: TenantContext;
  /** The visitor's IP as reported by our own web app (see client-ip.ts); preferred over req.ip. */
  clientIp?: string;
};
