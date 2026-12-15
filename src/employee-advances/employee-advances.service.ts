import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditAction, DocumentStatus } from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { JournalService, sourceKeyOf } from '../journal/journal.service';
import { money } from '../journal/balances';
import { AccountsService } from '../accounts/accounts.service';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import type { AuthUser } from '../guards/auth.guard';
import { employeeInScope, lockEmployees } from '../employees/employee-scope';
import { branchWhere } from '../utils/permissions/branch-scope';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertExists } from '../utils/exists/assert-exists';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import {
  dateFilter,
  invalidStatus,
  toDate,
} from '../utils/document/document-lines';
import { monthOf, monthText, toMonth } from '../utils/document/month';
import { CreateEmployeeAdvanceDto } from './dto/create-employee-advance.dto';
import { UpdateEmployeeAdvanceDto } from './dto/update-employee-advance.dto';
import { EmployeeAdvanceQueryDto } from './dto/employee-advance-query.dto';

/** Everything an advance is made of (after merging a PATCH with the saved row). */
interface AdvanceInput {
  advanceDate: Date;
  employeeId: string;
  branchId: string; // = the employee's
  amount: Prisma.Decimal;
  installmentAmount: Prisma.Decimal;
  startMonth: Date; // the 1st
  cashAccountId: string;
  notes: string | null;
}

const code3 = { select: { id: true, code: true, name: true } };
const listInclude = {
  employee: { select: { id: true, code: true, fullName: true } },
  branch: code3,
  cashAccount: code3,
} satisfies Prisma.EmployeeAdvanceInclude;

const username = { select: { id: true, username: true } };
const detailInclude = {
  ...listInclude,
  createdByUser: username,
  modifiedByUser: username,
  postedByUser: username,
  cancelledByUser: username,
} satisfies Prisma.EmployeeAdvanceInclude;

/** An installment counts only while its payroll is POSTED (decisions 6, 11). */
const IN_POSTED_PAYROLL = {
  payrollLine: {
    payroll: { status: DocumentStatus.POSTED, deletedAt: null },
  },
} satisfies Prisma.PayrollAdvanceDeductionWhereInput;

const badRequest = (message: string, field: string) =>
  new BadRequestException(
    errorBody(400, message, ErrorCode.BAD_REQUEST, field),
  );

/**
 * سلف الموظفين EA (Week 11 Prompt 1, decision 6): money paid to an employee
 * from a cash account, taken back from his salary in monthly installments.
 * DRAFT -> POSTED -> CANCELLED like every document; every status change is
 * ONE conditional updateMany (twice -> 409 INVALID_STATUS). Posting writes
 * the entry (JournalService.recordDocument 'EA': 1107 + employeeId debit /
 * the cash account credit); cancelling reverses it, unless an installment was
 * already taken. Branch scope by the advance's branchId (= the employee's).
 */
@Injectable()
export class EmployeeAdvancesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly journal: JournalService,
    private readonly accounts: AccountsService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ helpers

  /** The active advance in the user's branch scope, or 404. */
  private async getActive(id: string, user: AuthUser) {
    const advance = await this.prisma.employeeAdvance.findFirst({
      where: { id, deletedAt: null, ...branchWhere(user) },
    });
    if (!advance) {
      throw new NotFoundException(`Employee advance with id ${id} not found`);
    }
    return advance;
  }

  /**
   * The advances as the API answers them: + deducted (its installments in
   * POSTED payrolls), remaining (amount - deducted), both computed when read
   * and never stored, and journalEntry { id, code } (null for a DRAFT).
   * startMonth as "2026-11". One query each, however many advances.
   */
  private async withMoney<
    T extends {
      id: string;
      amount: Prisma.Decimal;
      startMonth: Date;
    },
  >(advances: T[]) {
    const ids = advances.map((a) => a.id);
    const [sums, entries] = await Promise.all([
      this.prisma.payrollAdvanceDeduction.groupBy({
        by: ['advanceId'],
        where: { advanceId: { in: ids }, ...IN_POSTED_PAYROLL },
        _sum: { amount: true },
      }),
      this.prisma.journalEntry.findMany({
        where: {
          sourceKey: { in: ids.map((id) => sourceKeyOf('EA', id)!) },
          deletedAt: null,
        },
        select: { id: true, code: true, sourceId: true },
      }),
    ]);
    const taken = new Map(sums.map((s) => [s.advanceId, s._sum.amount]));
    const entryOf = new Map(entries.map((e) => [e.sourceId, e]));
    return advances.map((a) => {
      const deducted = new Prisma.Decimal(taken.get(a.id) ?? 0);
      const entry = entryOf.get(a.id);
      return {
        ...a,
        startMonth: monthText(a.startMonth),
        deducted: money(deducted),
        remaining: money(a.amount.minus(deducted)),
        journalEntry: entry ? { id: entry.id, code: entry.code } : null,
      };
    });
  }

  private async getDetail(id: string) {
    const advance = await this.prisma.employeeAdvance.findUniqueOrThrow({
      where: { id },
      include: detailInclude,
    });
    return (await this.withMoney([advance]))[0];
  }

  /**
   * The rules of an advance (create, update), on top of the DTO's (amounts
   * > 0, 2 decimals); the employee is checked before by employeeInScope():
   *  - installmentAmount <= amount (400 field installmentAmount)
   *  - startMonth not before the month of advanceDate (400 field startMonth)
   *  - cashAccountId: an active leaf with isCash.
   * A negative cash balance is allowed (Week 4 decision 13): no balance check.
   */
  private async assertAdvance(input: AdvanceInput) {
    if (input.installmentAmount.gt(input.amount)) {
      throw badRequest(
        "installmentAmount can't be greater than amount",
        'installmentAmount',
      );
    }
    if (input.startMonth < monthOf(input.advanceDate)) {
      throw badRequest(
        "startMonth can't be before the month of advanceDate",
        'startMonth',
      );
    }
    await this.accounts.assertCashAccount(this.prisma, input.cashAccountId);
  }

  /** "only a DRAFT employee advance can be ..." / 404 when it doesn't exist (any more). */
  private async refuse(
    id: string,
    user: AuthUser,
    needed: string,
    action: string,
  ) {
    const current = await this.getActive(id, user); // 404 if missing / not in scope
    return invalidStatus(
      `This employee advance is ${current.status}: only a ${needed} employee advance can be ${action}`,
    );
  }

  // ------------------------------------------------------------ CRUD

  /** POST: a new DRAFT, number EA-<year of advanceDate>-NNNNNN (only after every check). */
  async create(dto: CreateEmployeeAdvanceDto, user: AuthUser) {
    const employee = await employeeInScope(this.prisma, user, dto.employeeId);
    const input: AdvanceInput = {
      advanceDate: toDate(dto.advanceDate),
      employeeId: employee.id,
      branchId: employee.branchId,
      amount: new Prisma.Decimal(dto.amount),
      installmentAmount: new Prisma.Decimal(dto.installmentAmount),
      startMonth: toMonth(dto.startMonth),
      cashAccountId: dto.cashAccountId,
      notes: dto.notes ?? null,
    };
    await this.assertAdvance(input);
    const { id } = await this.prisma.$transaction(async (tx) => {
      const code = await this.numbering.next(tx, 'EA', input.advanceDate);
      const created = await tx.employeeAdvance.create({
        data: { ...input, code, createdBy: user.sub },
        select: { id: true, code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'EmployeeAdvance',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok(
      'Employee advance created successfully',
      await this.getDetail(id),
    );
  }

  /** GET: filters, newest first, paginated. */
  async findAll(query: EmployeeAdvanceQueryDto, user: AuthUser) {
    const where: Prisma.EmployeeAdvanceWhereInput = {
      deletedAt: null,
      employeeId: query.employeeId,
      branchId: query.branchId,
      status: query.status,
      advanceDate: dateFilter(query.dateFrom, query.dateTo),
      AND: [branchWhere(user)],
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.employeeAdvance.findMany({
        where,
        include: listInclude,
        orderBy: [{ advanceDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.employeeAdvance.count({ where }),
    ]);
    return ok(
      'Employee advances returned successfully',
      paginated(await this.withMoney(items), total, query),
    );
  }

  async findOne(id: string, user: AuthUser) {
    await this.getActive(id, user);
    return ok(
      'Employee advance returned successfully',
      await this.getDetail(id),
    );
  }

  /** PATCH /:id: DRAFT only. Merged with the saved advance, then checked like a create. */
  async update(id: string, dto: UpdateEmployeeAdvanceDto, user: AuthUser) {
    const current = await this.getActive(id, user);
    if (current.status !== DocumentStatus.DRAFT) {
      throw await this.refuse(id, user, 'DRAFT', 'edited');
    }
    const employee = await employeeInScope(
      this.prisma,
      user,
      dto.employeeId ?? current.employeeId,
    );
    const input: AdvanceInput = {
      advanceDate: dto.advanceDate
        ? toDate(dto.advanceDate)
        : current.advanceDate,
      employeeId: employee.id,
      branchId: employee.branchId,
      amount:
        dto.amount !== undefined
          ? new Prisma.Decimal(dto.amount)
          : current.amount,
      installmentAmount:
        dto.installmentAmount !== undefined
          ? new Prisma.Decimal(dto.installmentAmount)
          : current.installmentAmount,
      startMonth: dto.startMonth ? toMonth(dto.startMonth) : current.startMonth,
      cashAccountId: dto.cashAccountId ?? current.cashAccountId,
      notes: dto.notes !== undefined ? dto.notes : current.notes,
    };
    await this.assertAdvance(input);
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.employeeAdvance.findUniqueOrThrow({
        where: { id },
      });
      // Re-check DRAFT INSIDE the transaction (claims the row).
      const claimed = await tx.employeeAdvance.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: { ...input, modifiedBy: user.sub },
      });
      if (claimed.count === 0) {
        throw await this.refuse(id, user, 'DRAFT', 'edited');
      }
      const after = await tx.employeeAdvance.findUniqueOrThrow({
        where: { id },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'EmployeeAdvance',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: auditChanges(before, after),
      });
    });
    return ok(
      'Employee advance updated successfully',
      await this.getDetail(id),
    );
  }

  /** DELETE /:id: soft delete, DRAFT only (a POSTED advance is cancelled). */
  async remove(id: string, user: AuthUser) {
    const current = await this.getActive(id, user);
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.employeeAdvance.updateMany({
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
        entityType: 'EmployeeAdvance',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
      });
    });
    return ok('Employee advance deleted successfully', null);
  }

  // ------------------------------------------------------------ post / cancel

  /**
   * POST /:id/post (ترحيل = صرف السلفة), ONE transaction:
   * 1. DRAFT -> POSTED with a conditional update (twice -> 409 INVALID_STATUS).
   * 2. The employee's row locked, before the entry takes its number.
   * 3. The employee and the cash account checked again (either may have been
   *    deleted since the save); the amounts can't have changed.
   * 4. The journal entry (JournalService.recordDocument EA, dated advanceDate).
   * Example: 1500 from the cash box -> 1107 سلف وعهد الموظفين debit 1500
   * (employeeId) / 1101 الخزنة credit 1500.
   */
  async post(id: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.employeeAdvance.updateMany({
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
      const advance = await tx.employeeAdvance.findUniqueOrThrow({
        where: { id },
      });
      await lockEmployees(tx, [advance.employeeId]);
      await assertExists(tx.employee, 'employeeId', advance.employeeId);
      await this.accounts.assertCashAccount(tx, advance.cashAccountId);
      await this.journal.recordDocument(tx, 'EA', id, user.sub);
      await this.audit.log(tx, {
        user,
        action: AuditAction.POST,
        entityType: 'EmployeeAdvance',
        entityId: id,
        entityCode: advance.code,
        branchId: advance.branchId,
      });
    });
    return ok('Employee advance posted successfully', await this.getDetail(id));
  }

  /**
   * POST /:id/cancel (إلغاء), ONE transaction: POSTED -> CANCELLED (not
   * POSTED -> 409), the employee's row locked, refused while a POSTED payroll
   * took an installment of it (400 field status), then its entry is reversed
   * (same date, the original becomes CANCELLED).
   */
  async cancel(id: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.employeeAdvance.updateMany({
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
      const advance = await tx.employeeAdvance.findUniqueOrThrow({
        where: { id },
        select: { code: true, branchId: true, employeeId: true },
      });
      await lockEmployees(tx, [advance.employeeId]);
      // One installment per advance per payroll (the unique indexes): the
      // number of installments = the number of payrolls.
      const payrolls = await tx.payrollAdvanceDeduction.count({
        where: { advanceId: id, ...IN_POSTED_PAYROLL },
      });
      if (payrolls > 0) {
        throw badRequest(
          `This advance has installments in ${payrolls} POSTED payroll(s): cancel them first`,
          'status',
        );
      }
      await this.journal.reverseDocument(tx, 'EA', id, user.sub);
      await this.audit.log(tx, {
        user,
        action: AuditAction.CANCEL,
        entityType: 'EmployeeAdvance',
        entityId: id,
        entityCode: advance.code,
        branchId: advance.branchId,
      });
    });
    return ok(
      'Employee advance cancelled successfully',
      await this.getDetail(id),
    );
  }
}
