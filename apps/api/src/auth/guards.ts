import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { MembershipRole } from '@amigo/shared';
import { DatabaseService } from '../database/database.service';
import { IN_SOCIETY, IS_PUBLIC, PLATFORM_ADMIN, ROLES } from '../common/decorators';
import { isUuid } from '../common/page';
import type { AppRequest } from '../common/types';
import { TokenService } from './token.service';

/** Default-deny: every endpoint needs a valid access token unless it is marked @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly db: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<AppRequest>();
    const header = req.headers.authorization;
    const [scheme, token] = header?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Please sign in.' });
    }

    const { userId } = await this.tokens.verifyAccess(token);
    // Checked on every request so deactivating a user takes effect immediately, not when their token expires.
    const user = await this.db.asUser(userId, (tx) =>
      tx.user.findUnique({
        where: { id: userId },
        select: { status: true, isPlatformAdmin: true },
      }),
    );
    if (!user)
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Please sign in.' });
    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'ACCOUNT_DISABLED',
        message: 'This account has been deactivated.',
      });
    }
    req.auth = { userId, isPlatformAdmin: user.isPlatformAdmin };

    if (
      this.reflector.getAllAndOverride<boolean>(PLATFORM_ADMIN, targets) &&
      !user.isPlatformAdmin
    ) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You do not have permission to do that.',
      });
    }
    return true;
  }
}

/**
 * For @InSociety() / @Roles() endpoints: resolves the society from the path or X-Society-Id header and proves the
 * caller holds an ACTIVE membership in it. The header is a hint, never trusted. A society the caller does not
 * belong to is reported as not found, so its existence is not revealed.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly db: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const needsSociety =
      this.reflector.getAllAndOverride<boolean>(IN_SOCIETY, targets) ||
      !!this.reflector.getAllAndOverride<MembershipRole[]>(ROLES, targets);
    if (!needsSociety) return true;

    const req = context.switchToHttp().getRequest<AppRequest>();
    if (!req.auth)
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Please sign in.' });

    const raw =
      (req.params as Record<string, string | undefined>).societyId ?? req.headers['x-society-id'];
    const societyId = Array.isArray(raw) ? raw[0] : raw;
    if (!isUuid(societyId)) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Society not found' });
    }

    const userId = req.auth.userId;
    const membership = await this.db.asUser(userId, (tx) =>
      tx.membership.findFirst({
        where: { societyId, userId, status: 'ACTIVE', society: { status: 'ACTIVE' } },
        select: { id: true, role: true },
      }),
    );
    if (!membership)
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Society not found' });

    req.tenant = { societyId, membershipId: membership.id, role: membership.role, userId };
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<MembershipRole[]>(ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles) return true;
    const tenant = context.switchToHttp().getRequest<AppRequest>().tenant;
    if (!tenant || !roles.includes(tenant.role)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You do not have permission to do that.',
      });
    }
    return true;
  }
}
