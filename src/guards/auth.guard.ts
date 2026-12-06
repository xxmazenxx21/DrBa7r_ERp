import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';
import type { PermissionKey } from '../utils/permissions/permissions';
import { authUserSelect, toAuthUser } from '../auth/auth-user';

/** What we sign in the JWT (AuthService.login). No role in the token any more. */
export interface JwtPayload {
  sub: string;
  username: string;
}

/**
 * The logged-in user, read from the DB on EVERY request by AuthGuard
 * (Week 5 decision 9 / rule 3: nobody gets a permission from the token or the body).
 */
export interface AuthUser {
  sub: string; // = id (kept: every @CurrentUser('sub') keeps working)
  id: string;
  username: string;
  branchId: string | null;
  roleId: string;
  roleName: string;
  isSuperAdmin: boolean;
  permissions: PermissionKey[]; // the role's keys (unknown keys in the DB are dropped)
  allBranches: boolean; // isSuperAdmin || permissions has branches.all   (Task 4)
  canViewCost: boolean; // isSuperAdmin || permissions has cost.view      (Task 5)
  ip?: string | null; // request.ip, copied by AuthGuard for the audit log only (Task 6)
}

/** A request after AuthGuard ran. */
export type AuthRequest = Request & { user?: AuthUser };

/**
 * Global guard #1 (app.module.ts). @Public() -> passes. Otherwise: verify the
 * token, then ONE query: the user by `sub` with deletedAt null + its role.
 * A missing / bad / expired token or a deleted user -> 401. The user is put on
 * request.user as an AuthUser; PermissionsGuard (#2) decides 403.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthRequest>();
    const token = this.extractTokenFromHeader(request);
    if (!token) {
      throw new UnauthorizedException();
    }
    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException();
    }
    // Never query with an undefined id (Prisma would drop the filter).
    if (typeof payload?.sub !== 'string' || payload.sub === '') {
      throw new UnauthorizedException();
    }

    const row = await this.prisma.user.findFirst({
      where: { id: payload.sub, deletedAt: null },
      select: authUserSelect,
    });
    if (!row) {
      throw new UnauthorizedException(); // deleted (or unknown) user: its token stops at once
    }
    // the ip is only for the audit log (AuditService.log reads it from the user)
    request.user = { ...toAuthUser(row), ip: request.ip ?? null };
    return true;
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type === 'Bearer' ? token : undefined;
  }
}
