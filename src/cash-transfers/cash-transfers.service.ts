import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditAction, DocumentStatus } from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { JournalService } from '../journal/journal.service';
import { AccountsService } from '../accounts/accounts.service';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import type { AuthUser } from '../guards/auth.guard';
import {
  assertBranchInScope,
  branchWhere,
} from '../utils/permissions/branch-scope';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertExists } from '../utils/exists/assert-exists';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import {
  dateFilter,
  invalidStatus,
  toDate,
} from '../utils/document/document-lines';
import { CreateCashTransferDto } from './dto/create-cash-transfer.dto';
import { UpdateCashTransferDto } from './dto/update-cash-transfer.dto';
import { CashTransferQueryDto } from './dto/cash-transfer-query.dto';

type Tx = Prisma.TransactionClient;

/** Everything a transfer is made of (after merging a PATCH with the saved row). */
interface TransferInput {
  transferDate: Date;
  branchId: string;
  fromAccountId: string;
  toAccountId: string;
  amount: Prisma.Decimal;
  feeAmount: Prisma.Decimal;
  reference: string | null;
  notes: string | null;
}

const code3 = { select: { id: true, code: true, name: true } };
const listInclude = {
  branch: code3,
  fromAccount: code3,
  toAccount: code3,
  journalEntry: { select: { id: true, code: true } },
} satisfies Prisma.CashTransferInclude;

const username = { select: { id: true, username: true } };
const detailInclude = {
  ...listInclude,
  createdByUser: username,
  modifiedByUser: username,
  postedByUser: username,
  cancelledByUser: username,
} satisfies Prisma.CashTransferInclude;

const badRequest = (message: string, field: string) =>
  new BadRequestException(
    errorBody(400, message, ErrorCode.BAD_REQUEST, field),
  );

/**
 * تحويل النقدية CT (Week 8 Task 1): money from one cash account (خزنة / بنك)
 * to another, with an optional bank fee. Exactly the shape of a voucher:
 * DRAFT -> POSTED -> CANCELLED, every status change ONE conditional
 * updateMany (twice -> 409 INVALID_STATUS). Posting writes the entry
 * (JournalService.recordDocument 'CT': "to" debit amount + 5207 BANK_CHARGES
 * debit fee / "from" credit amount + fee); cancelling reverses it. Branch
 * scope by the transfer's branchId.
 */
@Injectable()
export class CashTransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly journal: JournalService,
    private readonly accounts: AccountsService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ helpers

  /** The active transfer in the user's branch scope, or 404. */
  private async getActive(id: string, user: AuthUser) {
    const transfer = await this.prisma.cashTransfer.findFirst({
      where: { id, deletedAt: null, ...branchWhere(user) },
    });
    if (!transfer) {
      throw new NotFoundException(`Cash transfer with id ${id} not found`);
    }
    return transfer;
  }

  private getDetail(id: string) {
    return this.prisma.cashTransfer.findUniqueOrThrow({
      where: { id },
      include: detailInclude,
    });
  }

  /**
   * Every rule of a transfer (create, update, and again inside post):
   *  - branchId: an active branch (400 DOES_NOT_EXIST)
   *  - fromAccountId / toAccountId: an active LEAF account with isCash
   *    (missing / deleted -> 400 DOES_NOT_EXIST, else 400 BAD_REQUEST), and
   *    not the custody of any vehicle (400 BAD_REQUEST): each on its field
   *  - not the same account twice (400 BAD_REQUEST field toAccountId)
   *  - amount > 0, feeAmount >= 0, 2 decimals: checked by the DTO.
   * A negative cash balance is allowed (Week 4 decision 13): no balance check.
   */
  private async assertTransfer(db: Tx, input: TransferInput) {
    await assertExists(db.branch, 'branchId', input.branchId);
    await this.assertCash(db, 'fromAccountId', input.fromAccountId);
    await this.assertCash(db, 'toAccountId', input.toAccountId);
    if (input.fromAccountId === input.toAccountId) {
      throw badRequest(
        'toAccountId must be different from fromAccountId',
        'toAccountId',
      );
    }
  }

  /** A cash box or a bank, never a vehicle's custody (it has its own flow). */
  private async assertCash(
    db: Tx,
    field: 'fromAccountId' | 'toAccountId',
    accountId: string,
  ) {
    await this.accounts.assertCashAccount(db, accountId, field);
    const custody = await db.vehicle.count({
      where: { custodyAccountId: accountId },
    });
    if (custody > 0) {
      throw badRequest(
        'A vehicle custody moves through vouchers and vehicle days',
        field,
      );
    }
  }

  /** The columns written on create / update (never a raw DTO). */
  private columns(input: TransferInput) {
    return {
      transferDate: input.transferDate,
      branchId: input.branchId,
      fromAccountId: input.fromAccountId,
      toAccountId: input.toAccountId,
      amount: input.amount,
      feeAmount: input.feeAmount,
      reference: input.reference,
      notes: input.notes,
    };
  }

  /** "only a DRAFT cash transfer can be ..." / 404 when it doesn't exist (any more). */
  private async refuse(
    id: string,
    user: AuthUser,
    needed: string,
    action: string,
  ) {
    const current = await this.getActive(id, user); // 404 if missing / not in scope
    return invalidStatus(
      `This cash transfer is ${current.status}: only a ${needed} cash transfer can be ${action}`,
    );
  }

  // ------------------------------------------------------------ CRUD

  /** POST: a new DRAFT, number CT-<year of transferDate>-NNNNNN. */
  async create(dto: CreateCashTransferDto, user: AuthUser) {
    assertBranchInScope(user, dto.branchId);
    const input: TransferInput = {
      transferDate: toDate(dto.transferDate),
      branchId: dto.branchId,
      fromAccountId: dto.fromAccountId,
      toAccountId: dto.toAccountId,
      amount: new Prisma.Decimal(dto.amount),
      feeAmount: new Prisma.Decimal(dto.feeAmount ?? 0),
      reference: dto.reference ?? null,
      notes: dto.notes ?? null,
    };
    await this.assertTransfer(this.prisma, input);
    const { id } = await this.prisma.$transaction(async (tx) => {
      const code = await this.numbering.next(tx, 'CT', input.transferDate);
      const created = await tx.cashTransfer.create({
        data: { ...this.columns(input), code, createdBy: user.sub },
        select: { id: true, code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'CashTransfer',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok('Cash transfer created successfully', await this.getDetail(id));
  }

  /** GET: filters + search (code / reference / notes), newest first, paginated. */
  async findAll(query: CashTransferQueryDto, user: AuthUser) {
    const search = query.search
      ? { contains: query.search, mode: 'insensitive' as const }
      : undefined;
    const where: Prisma.CashTransferWhereInput = {
      deletedAt: null,
      status: query.status,
      branchId: query.branchId,
      transferDate: dateFilter(query.dateFrom, query.dateTo),
      // Each one its own AND item: two of them are an OR.
      AND: [
        branchWhere(user),
        query.accountId
          ? {
              OR: [
                { fromAccountId: query.accountId },
                { toAccountId: query.accountId },
              ],
            }
          : {},
        search
          ? { OR: [{ code: search }, { reference: search }, { notes: search }] }
          : {},
      ],
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.cashTransfer.findMany({
        where,
        include: listInclude,
        orderBy: [{ transferDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.cashTransfer.count({ where }),
    ]);
    return ok(
      'Cash transfers returned successfully',
      paginated(items, total, query),
    );
  }

  /** GET /:id: + branch, the two accounts, journalEntry { id, code }, the users. */
  async findOne(id: string, user: AuthUser) {
    await this.getActive(id, user);
    return ok('Cash transfer returned successfully', await this.getDetail(id));
  }

  /** PATCH /:id: DRAFT only. Merged with the saved transfer, then checked like a create. */
  async update(id: string, dto: UpdateCashTransferDto, user: AuthUser) {
    const current = await this.getActive(id, user);
    if (dto.branchId !== undefined) assertBranchInScope(user, dto.branchId);
    if (current.status !== DocumentStatus.DRAFT) {
      throw await this.refuse(id, user, 'DRAFT', 'edited');
    }
    const input: TransferInput = {
      transferDate: dto.transferDate
        ? toDate(dto.transferDate)
        : current.transferDate,
      branchId: dto.branchId ?? current.branchId,
      fromAccountId: dto.fromAccountId ?? current.fromAccountId,
      toAccountId: dto.toAccountId ?? current.toAccountId,
      amount:
        dto.amount !== undefined
          ? new Prisma.Decimal(dto.amount)
          : current.amount,
      feeAmount:
        dto.feeAmount !== undefined
          ? new Prisma.Decimal(dto.feeAmount)
          : current.feeAmount,
      reference:
        dto.reference !== undefined ? dto.reference : current.reference,
      notes: dto.notes !== undefined ? dto.notes : current.notes,
    };
    await this.assertTransfer(this.prisma, input);
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.cashTransfer.findUniqueOrThrow({ where: { id } });
      // Re-check DRAFT INSIDE the transaction (claims the row).
      const claimed = await tx.cashTransfer.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: { ...this.columns(input), modifiedBy: user.sub },
      });
      if (claimed.count === 0) {
        throw await this.refuse(id, user, 'DRAFT', 'edited');
      }
      const after = await tx.cashTransfer.findUniqueOrThrow({ where: { id } });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'CashTransfer',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: auditChanges(before, after),
      });
    });
    return ok('Cash transfer updated successfully', await this.getDetail(id));
  }

  /** DELETE /:id: soft delete, DRAFT only (a POSTED transfer is cancelled). */
  async remove(id: string, user: AuthUser) {
    const current = await this.getActive(id, user);
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.cashTransfer.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: { deletedAt: new Date(), modifiedBy: user.sub },
      });
      if (deleted.count === 0) {
        throw await this.refuse(id, user, 'DRAFT', 'deleted');
      }
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'CashTransfer',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
      });
    });
    return ok('Cash transfer deleted successfully', null);
  }

  // ------------------------------------------------------------ post / cancel

  /**
   * POST /:id/post (ترحيل), ONE transaction:
   * 1. DRAFT -> POSTED with a conditional update (twice -> 409 INVALID_STATUS).
   * 2. Every rule checked again on the saved transfer (an account may have
   *    been deleted, or stopped being cash, since the save).
   * 3. The journal entry (JournalService.recordDocument CT, POSTED, dated
   *    transferDate) and its id saved on the transfer (journalEntryId).
   * Example: 500 from بنك مصر to the cash box with a fee of 5 -> 1101 debit
   * 500 + 5207 مصروفات بنكية debit 5 / بنك مصر credit 505.
   */
  async post(id: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.cashTransfer.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: {
          status: DocumentStatus.POSTED,
          postedBy: user.sub,
          postedDate: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw await this.refuse(id, user, 'DRAFT', 'posted');
      }
      const transfer = await tx.cashTransfer.findUniqueOrThrow({
        where: { id },
      });
      await this.assertTransfer(tx, transfer);
      const entry = await this.journal.recordDocument(tx, 'CT', id, user.sub);
      await tx.cashTransfer.update({
        where: { id },
        data: { journalEntryId: entry?.id ?? null },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.POST,
        entityType: 'CashTransfer',
        entityId: id,
        entityCode: transfer.code,
        branchId: transfer.branchId,
      });
    });
    return ok('Cash transfer posted successfully', await this.getDetail(id));
  }

  /**
   * POST /:id/cancel (إلغاء), ONE transaction: POSTED -> CANCELLED (not
   * POSTED -> 409), then its entry is reversed (same date, the original
   * becomes CANCELLED). journalEntryId keeps pointing to the original entry.
   */
  async cancel(id: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.cashTransfer.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.POSTED,
          ...branchWhere(user),
        },
        data: {
          status: DocumentStatus.CANCELLED,
          cancelledBy: user.sub,
          cancelledDate: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw await this.refuse(id, user, 'POSTED', 'cancelled');
      }
      await this.journal.reverseDocument(tx, 'CT', id, user.sub);
      const transfer = await tx.cashTransfer.findUniqueOrThrow({
        where: { id },
        select: { code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CANCEL,
        entityType: 'CashTransfer',
        entityId: id,
        entityCode: transfer.code,
        branchId: transfer.branchId,
      });
    });
    return ok('Cash transfer cancelled successfully', await this.getDetail(id));
  }
}
