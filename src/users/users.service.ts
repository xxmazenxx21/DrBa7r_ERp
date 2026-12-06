import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { PrismaService } from '../prisma/prisma.service';
import { hashPassword } from '../utils/hash/hash';
import { ok } from '../utils/response/response';
import { safeUserSelect } from './user.select';
import { assertNotUsedByDeleted } from '../utils/unique/deleted-unique';
import { resolveUserBranch } from './user-branch';
import { doesNotExist } from '../utils/exists/assert-exists';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { P } from '../utils/permissions/permissions';
import type { AuthUser } from '../guards/auth.guard';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';

/** The parts of a role the users rules need. */
interface RoleRules {
  isSuperAdmin: boolean;
  permissions: string[];
}

function badRequest(message: string, field: string) {
  return new BadRequestException(
    errorBody(400, message, ErrorCode.BAD_REQUEST, field),
  );
}

function forbidden(message: string, field: string) {
  return new ForbiddenException(
    errorBody(403, message, ErrorCode.FORBIDDEN, field),
  );
}

/**
 * Only a system administrator gives the system administrator's role (a user
 * with users.manage alone could otherwise give full access to anyone,
 * himself included): 403 field roleId.
 */
function assertMayGiveRole(actor: AuthUser, role: RoleRules) {
  if (role.isSuperAdmin && !actor.isSuperAdmin) {
    throw forbidden(
      'Only a super admin can give the super admin role',
      'roleId',
    );
  }
}

/**
 * Only a system administrator changes (PATCH, any field) or deletes a user
 * who is on the system administrator's role now: 403 field id.
 */
function assertMayChangeUser(
  actor: AuthUser,
  current: { isSuperAdmin: boolean },
) {
  if (current.isSuperAdmin && !actor.isSuperAdmin) {
    throw forbidden('Only a super admin can change a super admin user', 'id');
  }
}

/**
 * The role a user is given: an ACTIVE AppRole, else 400 DOES_NOT_EXIST field
 * roleId. The row is locked FOR SHARE until the transaction ends, so a
 * concurrent DELETE /roles/:id (which locks it FOR UPDATE) waits, then sees
 * this user and refuses ("Role is used by N user(s)").
 */
async function lockActiveRole(
  tx: Prisma.TransactionClient,
  roleId: string,
): Promise<RoleRules> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "AppRole" WHERE id = ${roleId} AND "deletedAt" IS NULL FOR SHARE`;
  if (locked.length === 0) throw doesNotExist('roleId');
  return tx.appRole.findUniqueOrThrow({
    where: { id: roleId },
    select: { isSuperAdmin: true, permissions: true },
  });
}

/**
 * A user whose role does not see every branch (not the system administrator,
 * no branches.all) must have a branch: the branch scope (Task 4) needs it.
 */
function assertBranchForRole(role: RoleRules, branchId: string | null) {
  if (role.isSuperAdmin || role.permissions.includes(P.BRANCHES_ALL)) return;
  if (branchId) return;
  throw badRequest(
    `branchId is required for a role without ${P.BRANCHES_ALL}`,
    'branchId',
  );
}

/**
 * Serializes every change that can remove a system administrator (a delete,
 * a role change), so two of them can't both see "another one is left" and
 * leave none. The callers re-read the user AFTER taking it.
 */
async function lockSuperAdmins(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('super_admin'))`;
}

/** 400 when `userId` is the last active user whose role is the system administrator. */
async function assertNotLastSuperAdmin(
  tx: Prisma.TransactionClient,
  userId: string,
  field: string,
) {
  const others = await tx.user.count({
    where: {
      id: { not: userId },
      deletedAt: null,
      role: { isSuperAdmin: true },
    },
  });
  if (others === 0) {
    throw badRequest('At least one active super admin is required', field);
  }
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** `actor` = the logged-in user (@CurrentUser()). */
  async create(createUserDto: CreateUserDto, actor: AuthUser) {
    // A deleted user keeps its username (never reused) but frees its email and
    // employee (Week 5 Task 3), so only the username can belong to a deleted user.
    await assertNotUsedByDeleted(this.prisma.user, 'user', {
      username: createUserDto.username,
    });
    const password = await hashPassword(createUserDto.password);
    const user = await this.prisma.$transaction(async (tx) => {
      const role = await lockActiveRole(tx, createUserDto.roleId);
      assertMayGiveRole(actor, role);
      const branchId = await resolveUserBranch(this.prisma, createUserDto);
      assertBranchForRole(role, branchId ?? null);
      const created = await tx.user.create({
        data: {
          username: createUserDto.username,
          password,
          roleId: createUserDto.roleId,
          email: createUserDto.email,
          employeeId: createUserDto.employeeId,
          branchId,
          // lastLoginDate stays null until the first login
        },
        select: safeUserSelect,
      });
      await this.audit.log(tx, {
        user: actor,
        action: AuditAction.CREATE,
        entityType: 'User',
        entityId: created.id,
        entityCode: created.username,
        branchId: created.branchId,
      });
      return created;
    });
    return ok('user created successfully', user);
  }

  async findAll() {
    const users = await this.prisma.user.findMany({
      where: { deletedAt: null },
      select: safeUserSelect,
    });
    return ok('Users retrieved successfully', users);
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: safeUserSelect,
    });
    if (!user) {
      throw new NotFoundException(`User with id ${id} not found`);
    }
    return ok('User retrieved successfully', user);
  }

  /**
   * `actor` = the logged-in user (@CurrentUser()). Rules (Week 5 Task 3):
   * nobody changes their OWN role; the last active system administrator can't
   * get another role; a role without branches.all needs a branch (checked when
   * roleId or branchId is sent, on the user's final role + branch). Only a
   * system administrator changes a user who is one, or gives that role.
   */
  async update(id: string, updateUserDto: UpdateUserDto, actor: AuthUser) {
    await this.findOne(id); // 404 first
    const roleId = updateUserDto.roleId;
    // actor.roleId is the role read from the DB for THIS request (AuthGuard).
    if (id === actor.id && roleId !== undefined && roleId !== actor.roleId) {
      throw badRequest("You can't change your own role", 'roleId');
    }
    await assertNotUsedByDeleted(this.prisma.user, 'user', {
      username: updateUserDto.username,
    });
    const password = updateUserDto.password
      ? await hashPassword(updateUserDto.password)
      : undefined;

    const user = await this.prisma.$transaction(async (tx) => {
      // A non system administrator takes the lock too, so the stored role read
      // below can't be a promotion to system administrator still in progress.
      if (roleId !== undefined || !actor.isSuperAdmin) {
        await lockSuperAdmins(tx);
      }
      // Re-read under the lock: another request may have changed the user.
      const stored = await tx.user.findFirst({
        where: { id, deletedAt: null },
        select: {
          username: true,
          email: true,
          roleId: true,
          branchId: true,
          employeeId: true,
          role: { select: { isSuperAdmin: true, permissions: true } },
        },
      });
      if (!stored) throw new NotFoundException(`User with id ${id} not found`);
      assertMayChangeUser(actor, stored.role);

      const newRole =
        roleId === undefined ? null : await lockActiveRole(tx, roleId);
      if (newRole) assertMayGiveRole(actor, newRole);
      // A system administrator moved to a role that is not: one must stay.
      if (newRole && stored.role.isSuperAdmin && !newRole.isSuperAdmin) {
        await assertNotLastSuperAdmin(tx, id, 'roleId');
      }

      const branchId = await resolveUserBranch(
        this.prisma,
        updateUserDto,
        stored.employeeId,
      );
      if (roleId !== undefined || updateUserDto.branchId !== undefined) {
        assertBranchForRole(
          newRole ?? stored.role,
          branchId === undefined ? stored.branchId : branchId,
        );
      }

      const after = await tx.user.update({
        where: { id, deletedAt: null },
        data: {
          username: updateUserDto.username,
          password,
          roleId,
          email: updateUserDto.email,
          employeeId: updateUserDto.employeeId,
          branchId,
        },
        select: safeUserSelect,
      });
      // the hash is never read back: a sent password is logged as '***' -> '***'
      const changes = {
        ...auditChanges(stored, after),
        ...(password ? { password: { from: '***', to: '***' } } : {}),
      };
      await this.audit.log(tx, {
        user: actor,
        action: AuditAction.UPDATE,
        entityType: 'User',
        entityId: id,
        entityCode: after.username,
        branchId: after.branchId,
        changes: Object.keys(changes).length ? changes : null,
      });
      return after;
    });
    return ok('User updated successfully', user);
  }

  /**
   * Soft delete. Nobody deletes their own user; only a system administrator
   * deletes a system administrator; the last active one can't be deleted. The deleted user frees its email and its
   * employee (both set to null) so a new user can take them; the username stays.
   */
  async remove(id: string, actor: AuthUser) {
    if (id === actor.id) {
      throw badRequest("You can't delete your own user", 'id');
    }
    await this.prisma.$transaction(async (tx) => {
      await lockSuperAdmins(tx);
      const user = await tx.user.findFirst({
        where: { id, deletedAt: null },
        select: {
          username: true,
          branchId: true,
          role: { select: { isSuperAdmin: true } },
        },
      });
      if (!user) throw new NotFoundException(`User with id ${id} not found`);
      assertMayChangeUser(actor, user.role);
      if (user.role.isSuperAdmin) await assertNotLastSuperAdmin(tx, id, 'id');
      await tx.user.update({
        where: { id },
        data: { deletedAt: new Date(), email: null, employeeId: null },
      });
      await this.audit.log(tx, {
        user: actor,
        action: AuditAction.DELETE,
        entityType: 'User',
        entityId: id,
        entityCode: user.username,
        branchId: user.branchId,
      });
    });
    return ok('User deleted successfully', null);
  }
}
