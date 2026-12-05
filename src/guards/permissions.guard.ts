import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import {
  ANY_USER_KEY,
  PERMISSIONS_ANY_KEY,
  PERMISSIONS_KEY,
} from '../decorators/permissions.decorator';
import type { PermissionKey } from '../utils/permissions/permissions';
import type { AuthRequest } from './auth.guard';

/** The 403 message of every refused permission (code FORBIDDEN from the filter). */
export const FORBIDDEN_MESSAGE = 'You do not have permission to do this';

/**
 * Global guard #2 (app.module.ts), right after AuthGuard (instead of the old
 * RolesGuard). In this order:
 *   @Public()                        -> passes (no user needed)
 *   the system administrator         -> passes (isSuperAdmin, decision 4)
 *   @AnyUser()                       -> passes
 *   @Permissions(a, b)               -> the role must have a AND b
 *   @PermissionsAny(a, b)            -> the role must have a OR b
 *   none of the four on the handler  -> 403 (fail closed)
 * Refused -> 403 "You do not have permission to do this".
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const get = <T>(key: string) =>
      this.reflector.getAllAndOverride<T | undefined>(key, targets);

    if (get<boolean>(IS_PUBLIC_KEY)) return true;

    const { user } = context.switchToHttp().getRequest<AuthRequest>();
    if (!user) throw new UnauthorizedException(); // AuthGuard always sets it; never trust its absence

    if (user.isSuperAdmin) return true;
    if (get<boolean>(ANY_USER_KEY)) return true;

    const has = (key: PermissionKey) => user.permissions.includes(key);

    const all = get<PermissionKey[]>(PERMISSIONS_KEY);
    if (all) {
      if (all.length > 0 && all.every(has)) return true;
      throw new ForbiddenException(FORBIDDEN_MESSAGE);
    }

    const any = get<PermissionKey[]>(PERMISSIONS_ANY_KEY);
    if (any) {
      if (any.some(has)) return true;
      throw new ForbiddenException(FORBIDDEN_MESSAGE);
    }

    throw new ForbiddenException(FORBIDDEN_MESSAGE); // no decorator: fail closed
  }
}
