import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { MembershipRole } from '@amigo/shared';
import type { AppRequest, AuthContext, RequestMeta, TenantContext } from './types';

export const IS_PUBLIC = 'isPublic';
export const IN_SOCIETY = 'inSociety';
export const ROLES = 'roles';
export const PLATFORM_ADMIN = 'platformAdmin';

/** Endpoint needs no access token. Everything else is authenticated by default. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * Endpoint acts inside one society. The society comes from `:societyId` in the path or the `X-Society-Id` header,
 * and is only accepted if the caller holds an ACTIVE membership there.
 */
export const InSociety = () => SetMetadata(IN_SOCIETY, true);

/** Roles (within the society) allowed to call this endpoint. Requires @InSociety(). */
export const Roles = (...roles: MembershipRole[]) => SetMetadata(ROLES, roles);

/** Amigo platform staff only. */
export const PlatformAdminOnly = () => SetMetadata(PLATFORM_ADMIN, true);

const req = (ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AppRequest>();

export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  const auth = req(ctx).auth;
  if (!auth) throw new Error('Auth context missing: endpoint is not behind AuthGuard');
  return auth;
});

export const Tenant = createParamDecorator((_: unknown, ctx: ExecutionContext): TenantContext => {
  const tenant = req(ctx).tenant;
  if (!tenant) throw new Error('Tenant context missing: add @InSociety() to the endpoint');
  return tenant;
});

export const Meta = createParamDecorator((_: unknown, ctx: ExecutionContext): RequestMeta => {
  const r = req(ctx);
  return {
    requestId: r.id === undefined ? undefined : String(r.id),
    ip: r.clientIp ?? r.ip,
    userAgent: r.headers['user-agent']?.slice(0, 300),
  };
});
