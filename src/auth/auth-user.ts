import { Prisma } from '../../generated/prisma/client.js';
import {
  P,
  PERMISSIONS,
  PermissionKey,
} from '../utils/permissions/permissions';
import type { AuthUser } from '../guards/auth.guard';

/** The user + its role, read in ONE query by AuthGuard (every request) and by login. */
export const authUserSelect = {
  id: true,
  username: true,
  branchId: true,
  roleId: true,
  role: {
    select: { id: true, name: true, isSuperAdmin: true, permissions: true },
  },
} satisfies Prisma.UserSelect;

export type AuthUserRow = Prisma.UserGetPayload<{
  select: typeof authUserSelect;
}>;

/** All the keys (68 since Week 6) in display order (a super admin's list in the login answer). */
const ALL_KEYS: PermissionKey[] = PERMISSIONS.map((p) => p.key);
const KNOWN_KEYS = new Set<string>(ALL_KEYS);

/** DB row -> AuthUser. Keys the code doesn't know (a renamed / old key) are dropped. */
export function toAuthUser(row: AuthUserRow): AuthUser {
  const permissions = [
    ...new Set(
      row.role.permissions.filter((key): key is PermissionKey =>
        KNOWN_KEYS.has(key),
      ),
    ),
  ];
  const isSuperAdmin = row.role.isSuperAdmin;
  return {
    sub: row.id,
    id: row.id,
    username: row.username,
    branchId: row.branchId,
    roleId: row.roleId,
    roleName: row.role.name,
    isSuperAdmin,
    permissions,
    allBranches: isSuperAdmin || permissions.includes(P.BRANCHES_ALL),
    canViewCost: isSuperAdmin || permissions.includes(P.COST_VIEW),
  };
}

/**
 * The "user" object of POST /auth/login, POST /users/login and GET /auth/me:
 * { id, username, branchId, role: { id, name, isSuperAdmin }, permissions }.
 * permissions are sorted; a super admin gets all of them (68; it passes every check),
 * so the frontend can hide buttons with ONE rule: "is the key in the list?".
 */
export function authUserView(user: AuthUser) {
  return {
    id: user.id,
    username: user.username,
    branchId: user.branchId,
    role: {
      id: user.roleId,
      name: user.roleName,
      isSuperAdmin: user.isSuperAdmin,
    },
    permissions: [...(user.isSuperAdmin ? ALL_KEYS : user.permissions)].sort(),
  };
}
