import { SetMetadata } from '@nestjs/common';
import type { PermissionKey } from '../utils/permissions/permissions';

/**
 * Who may call a handler (Week 5 Task 2). Every handler has EXACTLY ONE of:
 *   @Permissions(...)    the user needs ALL the keys listed
 *   @PermissionsAny(...) the user needs AT LEAST ONE of the keys listed
 *   @AnyUser()           any logged-in user (dropdowns, GET /auth/me)
 *   @Public()            no token at all (login only; src/decorators/public.decorator.ts)
 * Put it on each METHOD (not on the class). Always pass `P.X` keys from
 * src/utils/permissions/permissions.ts, never a string by hand.
 * A handler with none of the four -> 403 for everyone except the system
 * administrator (PermissionsGuard fails closed), and the unit test
 * src/utils/permissions/route-permissions.spec.ts fails.
 */
export const PERMISSIONS_KEY = 'permissions'; // all of them
export const PERMISSIONS_ANY_KEY = 'permissionsAny'; // at least one
export const ANY_USER_KEY = 'anyUser'; // any logged-in user

export const Permissions = (...p: PermissionKey[]) =>
  SetMetadata(PERMISSIONS_KEY, p);
export const PermissionsAny = (...p: PermissionKey[]) =>
  SetMetadata(PERMISSIONS_ANY_KEY, p);
export const AnyUser = () => SetMetadata(ANY_USER_KEY, true);
