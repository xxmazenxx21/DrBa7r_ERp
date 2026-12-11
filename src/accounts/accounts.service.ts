import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Account, Prisma } from '../../generated/prisma/client.js';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertExists } from '../utils/exists/assert-exists';
import {
  SYSTEM_ACCOUNT_IDS,
  SystemAccount,
} from '../utils/accounting/system-accounts';
import { buildTree } from './account-tree';
import { accountBalances, money } from '../journal/balances';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { AccountQueryDto } from './dto/account-query.dto';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';
import type { AuthUser } from '../guards/auth.guard';

type Tx = Prisma.TransactionClient;

/** 400 BAD_REQUEST on `field`. */
function badRequest(message: string, field: string) {
  return new BadRequestException(
    errorBody(400, message, ErrorCode.BAD_REQUEST, field),
  );
}

const IS_BRANCH_CASH =
  "This account is the cash box of a branch; change the branch's cash box first";

/** Week 7 Task 1: the custody account of a vehicle (عهدة العربية) is the vehicle's own. */
export const isVehicleCustody = (vehicleCode: string) =>
  `This account is the custody of vehicle ${vehicleCode}`;

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Runs `work` in ONE transaction that first takes the chart lock, so changes
   * to the tree (add / delete an account, isCash, a branch's cash box) happen
   * one after the other. Two "add under 1102" at the same moment would
   * otherwise both read 110201 as free; a delete and an add under the same
   * parent could leave a wrong isGroup. Same pattern as the default currency.
   * The lock is released automatically when the transaction ends.
   */
  lockedTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('account_code'))`;
      return work(tx);
    });
  }

  /**
   * The balance of every active account (Week 4 Task 8, balances.ts): ONE
   * groupBy of the counted lines per account, then the leaves are added up
   * the tree (a group = the sum of its leaf descendants), in memory over the
   * accounts (not the lines).
   */
  private async balances() {
    const accounts = await this.prisma.account.findMany({
      where: { deletedAt: null },
      select: { id: true, parentId: true, type: true },
    });
    return accountBalances(this.prisma, accounts);
  }

  /** Adds `balance` ("1805.23", by the account's type) to an account row. */
  private withBalance<T extends { id: string }>(
    row: T,
    balances: Map<string, Prisma.Decimal>,
  ) {
    return {
      ...row,
      balance: money(balances.get(row.id) ?? new Prisma.Decimal(0)),
    };
  }

  /** GET /accounts: the 5 roots, each with its children (nested), by code. */
  async findTree() {
    const rows = await this.prisma.account.findMany({
      where: { deletedAt: null },
      orderBy: { code: 'asc' },
    });
    const balances = await this.balances();
    return ok(
      'Chart of accounts returned successfully',
      buildTree(rows.map((r) => this.withBalance(r, balances))),
    );
  }

  /** GET /accounts?flat=true: a flat list for a dropdown, by code. */
  async findAll(query: AccountQueryDto) {
    const where: Prisma.AccountWhereInput = {
      deletedAt: null,
      ...(query.type && { type: query.type }),
      ...(query.leafOnly && { isGroup: false }),
      ...(query.search && {
        OR: [
          { code: { contains: query.search } },
          { name: { contains: query.search, mode: 'insensitive' } },
        ],
      }),
    };
    const accounts = await this.prisma.account.findMany({
      where,
      orderBy: { code: 'asc' },
    });
    const balances = await this.balances();
    return ok(
      'All accounts returned successfully',
      accounts.map((a) => this.withBalance(a, balances)),
    );
  }

  /** GET /accounts/cash: the leaf accounts with isCash (the vouchers' list). */
  async findCash() {
    const accounts = await this.prisma.account.findMany({
      where: { deletedAt: null, isCash: true, isGroup: false },
      orderBy: { code: 'asc' },
    });
    return ok('Cash accounts returned successfully', accounts);
  }

  /** GET /accounts/:id: the account + its parent + its active children. */
  async findOne(id: string) {
    const account = await this.prisma.account.findFirst({
      where: { id, deletedAt: null },
      include: {
        parent: true,
        children: { where: { deletedAt: null }, orderBy: { code: 'asc' } },
      },
    });
    if (!account) {
      throw new NotFoundException(`Account with id ${id} not found`);
    }
    return ok(
      'Account returned successfully',
      this.withBalance(account, await this.balances()),
    );
  }

  async create(dto: CreateAccountDto, user: AuthUser) {
    const account = await this.lockedTransaction(async (tx) => {
      // Read under the lock: nobody can delete the parent meanwhile.
      const parent = await assertExists(tx.account, 'parentId', dto.parentId);
      // A system account is used by the automatic entries: it must stay a
      // leaf. A leaf with entries can't become a folder (entries go on leaves).
      if (parent.systemKey || (await this.hasEntries(tx, parent.id))) {
        throw badRequest(
          "An account can't be added under an account that has journal entries or under a system account",
          'parentId',
        );
      }
      // A branch's cash box must stay a leaf (entries go to it).
      if (await this.isBranchCash(tx, parent.id)) {
        throw badRequest(IS_BRANCH_CASH, 'parentId');
      }
      // A vehicle's custody too (Week 7 Task 1).
      const vehicle = await this.vehicleOfCustody(tx, parent.id);
      if (vehicle) {
        throw badRequest(isVehicleCustody(vehicle.code), 'parentId');
      }
      const created = await tx.account.create({
        data: {
          code: await this.nextCode(tx, parent),
          name: dto.name,
          type: parent.type,
          parentId: parent.id,
          isCash: dto.isCash ?? false,
        },
      });
      if (!parent.isGroup) {
        await tx.account.update({
          where: { id: parent.id },
          data: { isGroup: true },
        });
      }
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'Account',
        entityId: created.id,
        entityCode: created.code,
      });
      return created;
    });
    return ok('Account created successfully', account);
  }

  async update(id: string, dto: UpdateAccountDto, user: AuthUser) {
    const account = await this.lockedTransaction(async (tx) => {
      const current = await this.getActive(id, tx);
      const changesCash =
        dto.isCash !== undefined && dto.isCash !== current.isCash;
      // The automatic entries rely on the system accounts as they are:
      // 1101 stays cash, 1103 / 2101 ... never become cash. Renaming is fine.
      if (changesCash && current.systemKey) {
        throw badRequest("isCash can't change on a system account", 'isCash');
      }
      // isCash only means something on a leaf (the cash list shows leaves).
      // The same value on a group is accepted and changes nothing.
      if (changesCash && current.isGroup) {
        throw badRequest(
          'isCash can only be changed on a leaf account (not on a group)',
          'isCash',
        );
      }
      if (
        changesCash &&
        dto.isCash === false &&
        (await this.isBranchCash(tx, id))
      ) {
        throw badRequest(IS_BRANCH_CASH, 'isCash');
      }
      // A vehicle's custody stays cash: the van's money goes through it (Week 7 Task 1).
      if (changesCash && dto.isCash === false) {
        const vehicle = await this.vehicleOfCustody(tx, id);
        if (vehicle) {
          throw badRequest(isVehicleCustody(vehicle.code), 'isCash');
        }
      }
      const after = await tx.account.update({
        where: { id },
        data: { name: dto.name, isCash: dto.isCash },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'Account',
        entityId: id,
        entityCode: after.code,
        changes: auditChanges(current, after),
      });
      return after;
    });
    return ok('Account updated successfully', account);
  }

  async remove(id: string, user: AuthUser) {
    await this.lockedTransaction(async (tx) => {
      const account = await this.getActive(id, tx);
      if (account.systemKey) {
        throw badRequest("A system account can't be deleted", 'id');
      }
      const children = await tx.account.count({
        where: { parentId: id, deletedAt: null },
      });
      if (children > 0) {
        throw badRequest(
          `This account has ${children} sub-account(s) and can't be deleted`,
          'id',
        );
      }
      if (await this.hasEntries(tx, id)) {
        throw badRequest(
          "This account has journal entries and can't be deleted",
          'id',
        );
      }
      const branches = await tx.branch.count({
        where: { cashAccountId: id, deletedAt: null },
      });
      if (branches > 0) {
        throw badRequest(
          `This account is the cash box of ${branches} branch(es) and can't be deleted`,
          'id',
        );
      }
      // A vehicle's custody goes only with its vehicle (DELETE /vehicles/:id).
      const vehicle = await this.vehicleOfCustody(tx, id);
      if (vehicle) {
        throw badRequest(isVehicleCustody(vehicle.code), 'id');
      }
      await tx.account.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      // The parent goes back to a leaf when its last active child is deleted.
      if (account.parentId) {
        const left = await tx.account.count({
          where: { parentId: account.parentId, deletedAt: null },
        });
        if (left === 0) {
          await tx.account.update({
            where: { id: account.parentId },
            data: { isGroup: false },
          });
        }
      }
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'Account',
        entityId: id,
        entityCode: account.code,
      });
    });
    return ok('Account deleted successfully', null);
  }

  /**
   * For PATCH /branch/:id cashAccountId: an active LEAF account with isCash.
   * Missing / deleted -> 400 DOES_NOT_EXIST; a group or not cash -> 400
   * BAD_REQUEST, both on `field` (default cashAccountId; a cash transfer
   * passes fromAccountId / toAccountId). Call it inside
   * lockedTransaction(), so the account can't change meanwhile.
   */
  async assertCashAccount(
    tx: Tx,
    id: string,
    field = 'cashAccountId',
  ): Promise<Account> {
    const account = await assertExists(tx.account, field, id);
    if (account.isGroup || !account.isCash) {
      throw badRequest(
        `${field} must be a cash account (a leaf account with isCash)`,
        field,
      );
    }
    return account;
  }

  /**
   * Week 7 Task 1: a NEW custody account (عهدة عربية) for a vehicle, under
   * acc-1106 عهد العربيات (systemKey VEHICLE_CUSTODY): an isCash leaf with the
   * next code (1106 -> 110601, 110602 ...; deleted ones count, so a code is
   * never reused). THE only way to add an account under acc-1106: it is a
   * system account, so POST /accounts refuses it as a parent. Called by
   * POST /vehicles; must run inside lockedTransaction() (the chart lock), like
   * every write that adds an account. No audit line of its own: the vehicle's
   * CREATE line covers the whole operation.
   */
  async createVehicleCustody(tx: Tx, name: string): Promise<Account> {
    const parent = await tx.account.findFirst({
      where: { systemKey: SystemAccount.VEHICLE_CUSTODY, deletedAt: null },
    });
    if (!parent) {
      throw new InternalServerErrorException(
        'System account VEHICLE_CUSTODY is missing',
      );
    }
    const created = await tx.account.create({
      data: {
        code: await this.nextCode(tx, parent),
        name,
        type: parent.type,
        parentId: parent.id,
        isCash: true,
      },
    });
    if (!parent.isGroup) {
      await tx.account.update({
        where: { id: parent.id },
        data: { isGroup: true },
      });
    }
    return created;
  }

  /**
   * The ACTIVE vehicle whose custody this account is, or null (Week 7 Task 1).
   * Used by the protections of the custody: no child, no delete, no
   * isCash false, not a branch's cash box.
   */
  async vehicleOfCustody(
    db: Tx,
    accountId: string,
  ): Promise<{ id: string; code: string; plateNumber: string } | null> {
    return db.vehicle.findFirst({
      where: { custodyAccountId: accountId, deletedAt: null },
      select: { id: true, code: true, plateNumber: true },
    });
  }

  /** The active account or 404. Pass `tx` to read inside a transaction. */
  private async getActive(id: string, db: Tx = this.prisma): Promise<Account> {
    const account = await db.account.findFirst({
      where: { id, deletedAt: null },
    });
    if (!account) {
      throw new NotFoundException(`Account with id ${id} not found`);
    }
    return account;
  }

  /**
   * The code of a new child: the parent code + the next number. 1 digit under
   * a level-1 account (1 -> 12), else 2 digits (1102 -> 110201). Deleted
   * children count too, so a code is never reused.
   */
  private async nextCode(tx: Tx, parent: Account): Promise<string> {
    const width = parent.code.length === 1 ? 1 : 2;
    const siblings = await tx.account.findMany({
      where: { parentId: parent.id },
      select: { code: true },
    });
    const max = Math.max(
      0,
      ...siblings.map((s) => Number(s.code.slice(parent.code.length))),
    );
    if (max + 1 >= 10 ** width) {
      throw badRequest('No more codes under this account', 'parentId');
    }
    return parent.code + String(max + 1).padStart(width, '0');
  }

  /**
   * Does any journal line use this account? Any status counts (DRAFT,
   * POSTED, CANCELLED); only the lines of a DELETED (manual draft) entry
   * don't, since a deleted draft never had any effect.
   */
  private async hasEntries(tx: Tx, accountId: string): Promise<boolean> {
    const lines = await tx.journalLine.count({
      where: { accountId, journalEntry: { deletedAt: null } },
    });
    return lines > 0;
  }

  /**
   * Is this account the cash box of a branch? acc-1101 always is (a branch
   * without cashAccountId uses it), any other one when an active branch
   * points to it.
   */
  private async isBranchCash(tx: Tx, accountId: string): Promise<boolean> {
    if (accountId === SYSTEM_ACCOUNT_IDS[SystemAccount.CASH]) return true;
    const branches = await tx.branch.count({
      where: { cashAccountId: accountId, deletedAt: null },
    });
    return branches > 0;
  }
}
