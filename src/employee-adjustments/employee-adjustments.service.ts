import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditAction } from '../../generated/prisma/enums.js';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import type { AuthUser } from '../guards/auth.guard';
import { branchWhere } from '../utils/permissions/branch-scope';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import { monthText, toMonth } from '../utils/document/month';
import { employeeInScope, lockEmployees } from '../employees/employee-scope';
import { assertMonthOpen } from '../payroll/month-lock';
import { CreateEmployeeAdjustmentDto } from './dto/create-employee-adjustment.dto';
import { UpdateEmployeeAdjustmentDto } from './dto/update-employee-adjustment.dto';
import { EmployeeAdjustmentQueryDto } from './dto/employee-adjustment-query.dto';

type Tx = Prisma.TransactionClient;

const include = {
  employee: {
    select: { id: true, code: true, fullName: true, branchId: true },
  },
} satisfies Prisma.EmployeeAdjustmentInclude;

type Row = Prisma.EmployeeAdjustmentGetPayload<{ include: typeof include }>;

/** The answer: the row, its month as "2026-11". */
const view = (row: Row) => ({ ...row, month: monthText(row.month) });

/** Exactly one of amount / days: none or both -> 400 BAD_REQUEST field amount. */
function assertAmountOrDays(
  amount: number | Prisma.Decimal | null | undefined,
  days: number | Prisma.Decimal | null | undefined,
): void {
  if (((amount ?? null) === null) === ((days ?? null) === null)) {
    throw new BadRequestException(
      errorBody(400, 'Send amount OR days', ErrorCode.BAD_REQUEST, 'amount'),
    );
  }
}

/**
 * المكافآت والجزاءات (Week 11 decision 5): a BONUS or a PENALTY of one
 * employee on one month, a fixed amount OR a number of days. No status and no
 * journal entry: the payroll of that month reads it (Prompt 2). Branch scope
 * by the employee's branch (decision 14).
 */
@Injectable()
export class EmployeeAdjustmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The active adjustment in the user's branch scope, or 404. */
  private async getActive(db: Tx, id: string, user: AuthUser): Promise<Row> {
    const row = await db.employeeAdjustment.findFirst({
      where: { id, deletedAt: null, employee: branchWhere(user) },
      include,
    });
    if (!row) {
      throw new NotFoundException(
        `Employee adjustment with id ${id} not found`,
      );
    }
    return row;
  }

  private log(
    tx: Tx,
    user: AuthUser,
    action: AuditAction,
    row: Row,
    before?: Row,
  ) {
    return this.audit.log(tx, {
      user,
      action,
      entityType: 'EmployeeAdjustment',
      entityId: row.id,
      entityCode: `${row.employee.code} ${monthText(row.month)}`,
      branchId: row.employee.branchId,
      changes: auditChanges(before, row),
    });
  }

  /** POST: one bonus / penalty. */
  async create(dto: CreateEmployeeAdjustmentDto, user: AuthUser) {
    assertAmountOrDays(dto.amount, dto.days);
    const month = toMonth(dto.month);
    const created = await this.prisma.$transaction(async (tx) => {
      await lockEmployees(tx, [dto.employeeId]);
      await employeeInScope(tx, user, dto.employeeId);
      await assertMonthOpen(tx, dto.employeeId, month, 'month');
      const row = await tx.employeeAdjustment.create({
        data: {
          employeeId: dto.employeeId,
          month,
          type: dto.type,
          amount: dto.amount ?? null,
          days: dto.days ?? null,
          reason: dto.reason,
          createdBy: user.sub,
        },
        include,
      });
      await this.log(tx, user, AuditAction.CREATE, row);
      return row;
    });
    return ok('Employee adjustment created successfully', view(created));
  }

  /** GET: filters, the newest month first, paginated. */
  async findAll(query: EmployeeAdjustmentQueryDto, user: AuthUser) {
    const where: Prisma.EmployeeAdjustmentWhereInput = {
      deletedAt: null,
      employeeId: query.employeeId,
      month: query.month ? toMonth(query.month) : undefined,
      type: query.type,
      employee: { branchId: query.branchId, AND: [branchWhere(user)] },
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.employeeAdjustment.findMany({
        where,
        include,
        orderBy: [{ month: 'desc' }, { createdDate: 'desc' }, { id: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.employeeAdjustment.count({ where }),
    ]);
    return ok(
      'Employee adjustments returned successfully',
      paginated(items.map(view), total, query),
    );
  }

  /**
   * PATCH /:id: merged with the saved one, then checked like a create.
   * Sending amount clears days and the other way round, unless both are sent
   * ("Send amount OR days"). The month lock is checked for the OLD and the
   * NEW employee / month.
   */
  async update(id: string, dto: UpdateEmployeeAdjustmentDto, user: AuthUser) {
    const found = await this.getActive(this.prisma, id, user);
    const updated = await this.prisma.$transaction(async (tx) => {
      await lockEmployees(tx, [
        ...new Set([found.employeeId, dto.employeeId ?? found.employeeId]),
      ]);
      const before = await this.getActive(tx, id, user);
      const employeeId = dto.employeeId ?? before.employeeId;
      const month = dto.month ? toMonth(dto.month) : before.month;
      const amount =
        dto.amount !== undefined ? dto.amount : dto.days ? null : before.amount;
      const days =
        dto.days !== undefined ? dto.days : dto.amount ? null : before.days;
      assertAmountOrDays(amount, days);
      await employeeInScope(tx, user, employeeId);
      await assertMonthOpen(tx, before.employeeId, before.month, 'month');
      await assertMonthOpen(tx, employeeId, month, 'month');
      const row = await tx.employeeAdjustment.update({
        where: { id },
        data: {
          employeeId,
          month,
          type: dto.type,
          amount,
          days,
          reason: dto.reason,
          modifiedBy: user.sub,
        },
        include,
      });
      await this.log(tx, user, AuditAction.UPDATE, row, before);
      return row;
    });
    return ok('Employee adjustment updated successfully', view(updated));
  }

  /** DELETE /:id: soft delete. */
  async remove(id: string, user: AuthUser) {
    const found = await this.getActive(this.prisma, id, user);
    await this.prisma.$transaction(async (tx) => {
      await lockEmployees(tx, [found.employeeId]);
      const row = await this.getActive(tx, id, user);
      await assertMonthOpen(tx, row.employeeId, row.month, 'month');
      await tx.employeeAdjustment.update({
        where: { id },
        data: { deletedAt: new Date(), modifiedBy: user.sub },
      });
      await this.log(tx, user, AuditAction.DELETE, row);
    });
    return ok('Employee adjustment deleted successfully', null);
  }
}
