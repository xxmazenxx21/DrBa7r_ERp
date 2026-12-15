import {
  BadRequestException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditAction, DocumentStatus } from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { sourceKeyOf } from '../journal/journal.service';
import { AccountsService } from '../accounts/accounts.service';
import { AuditService } from '../audit/audit.service';
import { auditChanges, auditChangesWithLines } from '../audit/audit-changes';
import type { AuthUser } from '../guards/auth.guard';
import { advancesDeducted } from '../employee-advances/advance-deducted';
import {
  assertBranchInScope,
  branchWhere,
} from '../utils/permissions/branch-scope';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertExists, doesNotExist } from '../utils/exists/assert-exists';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import {
  cairoDate,
  invalidStatus,
  toDate,
} from '../utils/document/document-lines';
import {
  monthOf,
  monthText,
  nextMonth,
  toMonth,
} from '../utils/document/month';
import { calcLine, PayrollCalcLine, payrollTotals } from './payroll-calc';
import { CreatePayrollDto } from './dto/create-payroll.dto';
import { UpdatePayrollDto } from './dto/update-payroll.dto';
import { PayrollQueryDto } from './dto/payroll-query.dto';

type Tx = Prisma.TransactionClient;

/** One computed line, before it is written. */
interface ComputedLine {
  employeeId: string;
  fullName: string;
  calc: PayrollCalcLine;
}

const code3 = { select: { id: true, code: true, name: true } };
const listInclude = {
  branch: code3,
  cashAccount: code3,
} satisfies Prisma.PayrollInclude;

const username = { select: { id: true, username: true } };
const detailInclude = {
  ...listInclude,
  createdByUser: username,
  modifiedByUser: username,
  postedByUser: username,
  cancelledByUser: username,
  lines: {
    include: {
      employee: { select: { id: true, code: true, fullName: true } },
      advanceDeductions: {
        select: {
          advanceId: true,
          amount: true,
          advance: { select: { code: true } },
        },
        orderBy: { advance: { code: 'asc' } },
      },
    },
    orderBy: [{ employee: { fullName: 'asc' } }, { employeeId: 'asc' }],
  },
} satisfies Prisma.PayrollInclude;

const badRequest = (message: string, field: string) =>
  new BadRequestException(
    errorBody(400, message, ErrorCode.BAD_REQUEST, field),
  );

/** A branch has up to a few hundred employees: the writes may take a while. */
const TX = { timeout: 30_000 };

/**
 * مسير الرواتب PY (Week 11 decisions 7 - 11): a branch + a month, one line per
 * employee to pay, computed by calcLine() (payroll-calc.ts) from the data of
 * that moment and SAVED (a snapshot). A DRAFT never changes by itself:
 * POST /:id/recalculate replaces its lines. Branch scope by the payroll's
 * branch. Lock order in every write: the payroll's row, the branch's row, the
 * employees' rows, then the numbering.
 */
@Injectable()
export class PayrollService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly accounts: AccountsService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ helpers

  /** The active payroll in the user's branch scope, or 404. */
  private async getActive(id: string, user: AuthUser) {
    const payroll = await this.prisma.payroll.findFirst({
      where: { id, deletedAt: null, ...branchWhere(user) },
    });
    if (!payroll) {
      throw new NotFoundException(`Payroll with id ${id} not found`);
    }
    return payroll;
  }

  /**
   * The payrolls as the API answers them: month as "2026-11" and journalEntry
   * { id, code } (null for a DRAFT).
   */
  private async view<T extends { id: string; month: Date }>(payrolls: T[]) {
    const entries = await this.prisma.journalEntry.findMany({
      where: {
        sourceKey: { in: payrolls.map((p) => sourceKeyOf('PY', p.id)!) },
        deletedAt: null,
      },
      select: { id: true, code: true, sourceId: true },
    });
    const entryOf = new Map(entries.map((e) => [e.sourceId, e]));
    return payrolls.map((p) => {
      const entry = entryOf.get(p.id);
      return {
        ...p,
        month: monthText(p.month),
        journalEntry: entry ? { id: entry.id, code: entry.code } : null,
      };
    });
  }

  private async getDetail(id: string) {
    const payroll = await this.prisma.payroll.findUniqueOrThrow({
      where: { id },
      include: detailInclude,
    });
    return (await this.view([payroll]))[0];
  }

  /** "only a DRAFT payroll can be ..." / 404 when it doesn't exist (any more). */
  private async refuse(
    id: string,
    user: AuthUser,
    needed: string,
    action: string,
  ) {
    const current = await this.getActive(id, user); // 404 if missing / not in scope
    return invalidStatus(
      `This payroll is ${current.status}: only a ${needed} payroll can be ${action}`,
    );
  }

  /**
   * Changes the payroll's row only while it is a DRAFT (ONE conditional update:
   * it also locks the row until the transaction ends), else 409 / 404.
   */
  private async claimDraft(
    tx: Tx,
    id: string,
    user: AuthUser,
    action: string,
    data: Prisma.PayrollUncheckedUpdateManyInput,
  ) {
    const claimed = await tx.payroll.updateMany({
      where: {
        id,
        deletedAt: null,
        status: DocumentStatus.DRAFT,
        ...branchWhere(user),
      },
      data,
    });
    if (claimed.count === 0) {
      throw await this.refuse(id, user, 'DRAFT', action);
    }
  }

  /**
   * Locks the branch's row (FOR NO KEY UPDATE): two payrolls of one branch are
   * created / posted one after the other, so a branch and month never get two
   * active payrolls and an advance's last installment is never taken twice.
   */
  private async lockBranch(tx: Tx, branchId: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Branch" WHERE "id" = ${branchId} AND "deletedAt" IS NULL
      FOR NO KEY UPDATE`;
    if (rows.length === 0) throw doesNotExist('branchId');
  }

  /** payDate >= the 1st of the month; cashAccountId = an active cash leaf. */
  private async assertPayment(
    month: Date,
    payDate: Date | null,
    cashAccountId: string | null,
  ) {
    if (payDate && payDate < month) {
      throw badRequest(
        "payDate can't be before the 1st of the payroll's month",
        'payDate',
      );
    }
    if (cashAccountId) {
      await this.accounts.assertCashAccount(this.prisma, cashAccountId);
    }
  }

  /**
   * The lines of a branch and month from the data of NOW, by employee name
   * (reads only). The employees to pay (decision 7): active, of the branch,
   * basicSalary > 0, hired before the end of the month (or no hire date). Their
   * open advances: POSTED, startMonth <= the month, something left; the oldest
   * first (advanceDate, then code). `payrollId`: the payroll being computed, so
   * its own installments are not counted as already taken.
   */
  private async computeLines(
    tx: Tx,
    branchId: string,
    month: Date,
    payrollId?: string,
  ): Promise<ComputedLine[]> {
    const end = nextMonth(month);
    const employees = (
      await tx.employee.findMany({
        where: { branchId, deletedAt: null, basicSalary: { gt: 0 } },
        select: {
          id: true,
          fullName: true,
          basicSalary: true,
          allowance: true,
          insuranceDeduction: true,
          hireDate: true,
        },
        orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
      })
    )
      // hireDate is a timestamp column: its calendar day in Cairo
      .map((e) => ({ ...e, hireDate: e.hireDate && cairoDate(e.hireDate) }))
      .filter((e) => !e.hireDate || e.hireDate < end);

    const employeeId = { in: employees.map((e) => e.id) };
    const settings = await tx.companySetting.findUniqueOrThrow({
      where: { id: 'company' },
    });
    const attendance = await tx.attendance.findMany({
      where: { employeeId, date: { gte: month, lt: end } },
    });
    const adjustments = await tx.employeeAdjustment.findMany({
      where: { employeeId, month, deletedAt: null },
    });
    const advances = await tx.employeeAdvance.findMany({
      where: {
        employeeId,
        status: DocumentStatus.POSTED,
        deletedAt: null,
        startMonth: { lte: month },
      },
      orderBy: [{ advanceDate: 'asc' }, { code: 'asc' }],
    });
    const deducted = await advancesDeducted(
      tx,
      advances.map((a) => a.id),
      payrollId,
    );

    const of = <T extends { employeeId: string }>(rows: T[], id: string) =>
      rows.filter((r) => r.employeeId === id);
    return employees.map((e) => ({
      employeeId: e.id,
      fullName: e.fullName,
      calc: calcLine({
        employee: e,
        month,
        settings: {
          divisor: settings.payrollDayDivisor,
          hours: settings.workHoursPerDay,
          multiplier: settings.overtimeMultiplier,
        },
        attendance: of(attendance, e.id),
        adjustments: of(adjustments, e.id),
        advances: of(advances, e.id).map((a) => ({
          id: a.id,
          remaining: a.amount.minus(deducted.get(a.id) ?? 0),
          installmentAmount: a.installmentAmount,
        })),
      }),
    }));
  }

  /** computeLines(), refused when there is nobody to pay. */
  private async linesToSave(
    tx: Tx,
    branchId: string,
    month: Date,
    payrollId?: string,
  ) {
    const lines = await this.computeLines(tx, branchId, month, payrollId);
    if (lines.length === 0) {
      throw badRequest('No employee with a salary in this branch', 'branchId');
    }
    return {
      ...payrollTotals(lines.map((l) => l.calc)),
      lines: {
        create: lines.map(
          ({ employeeId, calc: { advanceDeductions, ...numbers } }) => ({
            employeeId,
            ...numbers,
            advanceDeductions: { create: advanceDeductions },
          }),
        ),
      },
    };
  }

  // ------------------------------------------------------------ CRUD

  /**
   * POST: a new DRAFT with its lines computed, number PY-<year of the
   * month>-NNNNNN (only after every check passed):
   *  - branchId: active (400 DOES_NOT_EXIST), in the user's scope (403)
   *  - month not after the current one (Cairo)          -> 400 field month
   *  - payDate / cashAccountId (assertPayment)
   *  - another DRAFT or POSTED payroll of the branch and month, checked with
   *    the branch's row locked                          -> 409 ALREADY_EXISTS field month
   *  - nobody to pay                                    -> 400 field branchId
   */
  async create(dto: CreatePayrollDto, user: AuthUser) {
    const { id: branchId } = await assertExists(
      this.prisma.branch,
      'branchId',
      dto.branchId,
    );
    assertBranchInScope(user, branchId);
    const month = toMonth(dto.month);
    if (month > monthOf(cairoDate())) {
      throw badRequest("month can't be after the current month", 'month');
    }
    const payDate = dto.payDate ? toDate(dto.payDate) : null;
    const cashAccountId = dto.cashAccountId ?? null;
    await this.assertPayment(month, payDate, cashAccountId);

    const id = await this.prisma.$transaction(async (tx) => {
      await this.lockBranch(tx, branchId);
      const other = await tx.payroll.findFirst({
        where: {
          branchId,
          month,
          deletedAt: null,
          status: { not: DocumentStatus.CANCELLED },
        },
        select: { code: true, status: true },
      });
      if (other) {
        throw new HttpException(
          errorBody(
            409,
            `This branch already has a payroll for ${dto.month}: ${other.code} (${other.status})`,
            ErrorCode.ALREADY_EXISTS,
            'month',
          ),
          409,
        );
      }
      const computed = await this.linesToSave(tx, branchId, month);
      const code = await this.numbering.next(tx, 'PY', month);
      const created = await tx.payroll.create({
        data: {
          code,
          branchId,
          month,
          payDate,
          cashAccountId,
          notes: dto.notes ?? null,
          createdBy: user.sub,
          ...computed,
        },
        select: { id: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'Payroll',
        entityId: created.id,
        entityCode: code,
        branchId,
      });
      return created.id;
    }, TX);
    return ok('Payroll created successfully', await this.getDetail(id));
  }

  /** GET: filters, the newest month first, paginated; the headers only (no lines). */
  async findAll(query: PayrollQueryDto, user: AuthUser) {
    const where: Prisma.PayrollWhereInput = {
      deletedAt: null,
      branchId: query.branchId,
      month: query.month ? toMonth(query.month) : undefined,
      status: query.status,
      AND: [branchWhere(user)],
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.payroll.findMany({
        where,
        include: listInclude,
        orderBy: [{ month: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.payroll.count({ where }),
    ]);
    return ok(
      'Payrolls returned successfully',
      paginated(await this.view(items), total, query),
    );
  }

  async findOne(id: string, user: AuthUser) {
    await this.getActive(id, user);
    return ok('Payroll returned successfully', await this.getDetail(id));
  }

  /** PATCH /:id: payDate, cashAccountId, notes of a DRAFT (the lines don't change). */
  async update(id: string, dto: UpdatePayrollDto, user: AuthUser) {
    const current = await this.getActive(id, user);
    if (current.status !== DocumentStatus.DRAFT) {
      throw await this.refuse(id, user, 'DRAFT', 'edited');
    }
    const data = {
      // null clears, undefined leaves it unchanged
      payDate: dto.payDate == null ? dto.payDate : toDate(dto.payDate),
      cashAccountId: dto.cashAccountId,
      notes: dto.notes,
    };
    await this.assertPayment(
      current.month,
      data.payDate ?? null,
      data.cashAccountId ?? null,
    );
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.payroll.findUniqueOrThrow({ where: { id } });
      await this.claimDraft(tx, id, user, 'edited', {
        ...data,
        modifiedBy: user.sub,
      });
      const after = await tx.payroll.findUniqueOrThrow({ where: { id } });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'Payroll',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: auditChanges(before, after),
      });
    });
    return ok('Payroll updated successfully', await this.getDetail(id));
  }

  /** DELETE /:id: soft delete, DRAFT only (a POSTED payroll is cancelled). */
  async remove(id: string, user: AuthUser) {
    const current = await this.getActive(id, user);
    await this.prisma.$transaction(async (tx) => {
      await this.claimDraft(tx, id, user, 'deleted', {
        deletedAt: new Date(),
        modifiedBy: user.sub,
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'Payroll',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
      });
    });
    return ok('Payroll deleted successfully', null);
  }

  /**
   * POST /:id/recalculate (إعادة الحساب, decision 8): DRAFT only. Every line is
   * computed again from the data of now (who is paid, salaries, attendance,
   * adjustments, what is left of the advances) and replaces the saved ones.
   */
  async recalculate(id: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await this.claimDraft(tx, id, user, 'recalculated', {
        modifiedBy: user.sub,
      });
      const before = await tx.payroll.findUniqueOrThrow({ where: { id } });
      const computed = await this.linesToSave(
        tx,
        before.branchId,
        before.month,
        id,
      );
      await tx.payrollLine.deleteMany({ where: { payrollId: id } });
      const after = await tx.payroll.update({ where: { id }, data: computed });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'Payroll',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: auditChangesWithLines(
          before,
          after,
          before.employeesCount,
          after.employeesCount,
        ),
      });
    }, TX);
    return ok('Payroll recalculated successfully', await this.getDetail(id));
  }
}
