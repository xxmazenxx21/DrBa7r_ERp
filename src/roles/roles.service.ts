import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertNotUsedByDeleted } from '../utils/unique/deleted-unique';
import { P, PERMISSIONS } from '../utils/permissions/permissions';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';
import type { AuthUser } from '../guards/auth.guard';
import type { AuditChanges } from '../audit/audit-changes';

const KNOWN_KEYS = new Set<string>(Object.values(P));

/** How many ACTIVE users have the role (a deleted user doesn't count). */
const withUsersCount = {
  _count: { select: { users: { where: { deletedAt: null } } } },
} satisfies Prisma.AppRoleInclude;

type RoleWithCount = Prisma.AppRoleGetPayload<{
  include: typeof withUsersCount;
}>;

/** DB row + _count -> the role object of the API: { ...role, usersCount }. */
function toView({ _count, ...role }: RoleWithCount) {
  return { ...role, usersCount: _count.users };
}

/** 400 BAD_REQUEST field "id": the system administrator's role is fixed. */
function superAdminLocked() {
  return new BadRequestException(
    errorBody(
      400,
      "The super admin role can't be changed",
      ErrorCode.BAD_REQUEST,
      'id',
    ),
  );
}

/**
 * Every key must be a value of P, else 400 BAD_REQUEST field "permissions.N"
 * (N = its index in the request). Returns the keys without duplicates, sorted.
 */
function normalizePermissions(keys: string[]): string[] {
  keys.forEach((key, i) => {
    if (!KNOWN_KEYS.has(key)) {
      throw new BadRequestException(
        errorBody(
          400,
          `permissions.${i} is not a known permission`,
          ErrorCode.BAD_REQUEST,
          `permissions.${i}`,
        ),
      );
    }
  });
  return [...new Set(keys)].sort();
}

/**
 * The UPDATE line of a role: the changed name / description + the permissions
 * as { added: [...], removed: [...] } (only when the list changed).
 */
function roleChanges(
  before: { permissions: string[] },
  after: { permissions: string[] },
): AuditChanges | null {
  const changes: AuditChanges = { ...(auditChanges(before, after) ?? {}) };
  const added = after.permissions.filter(
    (k) => !before.permissions.includes(k),
  );
  const removed = before.permissions.filter(
    (k) => !after.permissions.includes(k),
  );
  if (added.length || removed.length) {
    changes.permissions = { added, removed };
  }
  return Object.keys(changes).length ? changes : null;
}

/**
 * The roles screen (Week 5 Task 3). A role = a name + a set of permission keys
 * (AppRole). The system administrator's role (role-superadmin, isSuperAdmin)
 * passes every check and can't be changed or deleted; no other role can become
 * one (isSuperAdmin is not in the DTOs). A changed role applies to its users on
 * their next request (AuthGuard reads the role every time).
 */
@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The active role or 404. */
  private async getActive(id: string) {
    const role = await this.prisma.appRole.findFirst({
      where: { id, deletedAt: null },
    });
    if (!role) throw new NotFoundException(`Role with id ${id} not found`);
    return role;
  }

  /** All active roles: the system administrator first, then by name. */
  async findAll() {
    const roles = await this.prisma.appRole.findMany({
      where: { deletedAt: null },
      orderBy: [{ isSuperAdmin: 'desc' }, { name: 'asc' }],
      include: withUsersCount,
    });
    return ok('Roles returned successfully', roles.map(toView));
  }

  /** One role + its active users { id, username } (by username). */
  async findOne(id: string) {
    const role = await this.prisma.appRole.findFirst({
      where: { id, deletedAt: null },
      include: {
        ...withUsersCount,
        users: {
          where: { deletedAt: null },
          select: { id: true, username: true },
          orderBy: { username: 'asc' },
        },
      },
    });
    if (!role) throw new NotFoundException(`Role with id ${id} not found`);
    return ok('Role returned successfully', toView(role));
  }

  async create(dto: CreateRoleDto, user: AuthUser) {
    const permissions = normalizePermissions(dto.permissions);
    // A deleted role's name -> 409 BELONGS_TO_DELETED; an active one -> the
    // DB unique index -> 409 ALREADY_EXISTS (PrismaExceptionFilter).
    await assertNotUsedByDeleted(this.prisma.appRole, 'role', {
      name: dto.name,
    });
    const role = await this.prisma.$transaction(async (tx) => {
      const created = await tx.appRole.create({
        data: {
          name: dto.name,
          description: dto.description,
          permissions,
          // isSuperAdmin stays false: only role-superadmin has it
        },
        include: withUsersCount,
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'AppRole',
        entityId: created.id,
        entityCode: created.name,
      });
      return created;
    });
    return ok('Role created successfully', toView(role));
  }

  async update(id: string, dto: UpdateRoleDto, user: AuthUser) {
    const current = await this.getActive(id);
    if (current.isSuperAdmin) throw superAdminLocked();
    const permissions =
      dto.permissions === undefined
        ? undefined
        : normalizePermissions(dto.permissions);
    await assertNotUsedByDeleted(this.prisma.appRole, 'role', {
      name: dto.name,
    });
    const role = await this.prisma.$transaction(async (tx) => {
      const after = await tx.appRole.update({
        where: { id, deletedAt: null }, // deleted meanwhile -> P2025 -> 404
        data: { name: dto.name, description: dto.description, permissions },
        include: withUsersCount,
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'AppRole',
        entityId: id,
        entityCode: after.name,
        changes: roleChanges(current, after),
      });
      return after;
    });
    return ok('Role updated successfully', toView(role));
  }

  /**
   * Soft delete. Refused for the system administrator's role and while an
   * active user has the role. The role row is locked FOR UPDATE first: a user
   * create / update that gives this role locks it FOR SHARE (UsersService), so
   * the two serialize and no user can end up on a deleted role.
   */
  async remove(id: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "AppRole" WHERE id = ${id} AND "deletedAt" IS NULL FOR UPDATE`;
      if (locked.length === 0) {
        throw new NotFoundException(`Role with id ${id} not found`);
      }
      const role = await tx.appRole.findUniqueOrThrow({ where: { id } });
      if (role.isSuperAdmin) throw superAdminLocked();
      const users = await tx.user.count({
        where: { roleId: id, deletedAt: null },
      });
      if (users > 0) {
        throw new BadRequestException(
          errorBody(
            400,
            `Role is used by ${users} user(s)`,
            ErrorCode.BAD_REQUEST,
            'id',
          ),
        );
      }
      await tx.appRole.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'AppRole',
        entityId: id,
        entityCode: role.name,
      });
    });
    return ok('Role deleted successfully', null);
  }

  /** The permissions (102 since Week 11 Prompt 1) grouped, in the order of PERMISSIONS (the roles screen's checkboxes). */
  permissions() {
    const groups: { group: string; items: { key: string; label: string }[] }[] =
      [];
    for (const { key, group, label } of PERMISSIONS) {
      let g = groups.find((x) => x.group === group);
      if (!g) {
        g = { group, items: [] };
        groups.push(g);
      }
      g.items.push({ key, label });
    }
    return ok('Permissions returned successfully', groups);
  }
}
