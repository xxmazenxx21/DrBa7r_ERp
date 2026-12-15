import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import { AttendanceStatus, AuditAction } from '../../generated/prisma/enums.js';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import type { AuthUser } from '../guards/auth.guard';
import { branchWhere } from '../utils/permissions/branch-scope';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import {
  cairoDate,
  dateFilter,
  toDate,
} from '../utils/document/document-lines';
import { employeeInScope, lockEmployees } from '../employees/employee-scope';
import { assertMonthOpen } from '../payroll/month-lock';
import {
  AttendanceRecordDto,
  SaveAttendanceDto,
} from './dto/save-attendance.dto';
import { AttendanceQueryDto } from './dto/attendance-query.dto';

const include = {
  employee: {
    select: { id: true, code: true, fullName: true, branchId: true },
  },
} satisfies Prisma.AttendanceInclude;

const badRequest = (message: string, field: string) =>
  new BadRequestException(
    errorBody(400, message, ErrorCode.BAD_REQUEST, field),
  );

const ymd = (date: Date) => date.toISOString().slice(0, 10);

/**
 * الحضور (Week 11 decision 3): the EXCEPTIONS only, one row per employee and
 * day; a day without a row = a normal present day. No journal entry: the
 * payroll of the month reads the rows (Prompt 2). Branch scope by the
 * employee's branch (decision 14).
 */
@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** late / overtime minutes on PRESENT only; the same employee once per request. */
  private assertRecords(records: AttendanceRecordDto[]) {
    const seen = new Set<string>();
    for (const [i, r] of records.entries()) {
      if (seen.has(r.employeeId)) {
        throw badRequest(
          'employeeId is repeated: one record per employee',
          `records.${i}.employeeId`,
        );
      }
      seen.add(r.employeeId);
      for (const field of ['lateMinutes', 'overtimeMinutes'] as const) {
        if (r.status !== AttendanceStatus.PRESENT && (r[field] ?? 0) > 0) {
          throw badRequest(
            `${field} is only allowed when status is PRESENT`,
            `records.${i}.${field}`,
          );
        }
      }
    }
  }

  /**
   * POST /attendance: one day, 1 - 200 employees, ONE transaction. Every
   * check runs before the first write, so a refusal saves nothing:
   *  - date <= today (Cairo, the app clock)            -> 400 field date
   *  - the records themselves (assertRecords)          -> 400 records.N.<field>
   *  - the employee: active, in the user's scope       -> 400 / 403 records.N.employeeId
   *  - date >= his hireDate (when he has one)          -> 400 field date
   *  - the month isn't locked (assertMonthOpen)
   * Then per record: the row of (employee, day) is REPLACED (audit UPDATE), or
   * added (audit CREATE). Never two rows for the same day.
   */
  async save(dto: SaveAttendanceDto, user: AuthUser) {
    const date = toDate(dto.date);
    if (date > cairoDate()) {
      throw badRequest("date can't be after today", 'date');
    }
    this.assertRecords(dto.records);

    const result = await this.prisma.$transaction(
      async (tx) => {
        await lockEmployees(
          tx,
          dto.records.map((r) => r.employeeId),
        );
        const employees: { code: string; branchId: string }[] = [];
        for (const [i, r] of dto.records.entries()) {
          const employee = await employeeInScope(
            tx,
            user,
            r.employeeId,
            `records.${i}.employeeId`,
          );
          // hireDate is a timestamp column: its calendar day in Cairo
          if (employee.hireDate && date < cairoDate(employee.hireDate)) {
            throw badRequest(
              `date is before the hire date of ${employee.fullName} (${ymd(cairoDate(employee.hireDate))})`,
              'date',
            );
          }
          await assertMonthOpen(tx, r.employeeId, date);
          employees.push(employee);
        }

        const records: Prisma.AttendanceGetPayload<{
          include: typeof include;
        }>[] = [];
        let created = 0;
        for (const [i, r] of dto.records.entries()) {
          const data = {
            status: r.status,
            lateMinutes: r.lateMinutes ?? 0,
            overtimeMinutes: r.overtimeMinutes ?? 0,
            notes: r.notes ?? null,
          };
          const before = await tx.attendance.findUnique({
            where: { employeeId_date: { employeeId: r.employeeId, date } },
            include,
          });
          const after = before
            ? await tx.attendance.update({
                where: { id: before.id },
                data: { ...data, modifiedBy: user.sub },
                include,
              })
            : await tx.attendance.create({
                data: {
                  ...data,
                  employeeId: r.employeeId,
                  date,
                  createdBy: user.sub,
                },
                include,
              });
          if (!before) created++;
          await this.audit.log(tx, {
            user,
            action: before ? AuditAction.UPDATE : AuditAction.CREATE,
            entityType: 'Attendance',
            entityId: after.id,
            entityCode: `${employees[i].code} ${ymd(date)}`,
            branchId: employees[i].branchId,
            changes: auditChanges(before, after), // null on CREATE
          });
          records.push(after);
        }
        return { created, updated: records.length - created, records };
      },
      { timeout: 30_000 }, // 200 records = a few hundred small queries
    );
    return ok('Attendance saved successfully', result);
  }

  /** GET /attendance: filters, by date then employee, paginated. */
  async findAll(query: AttendanceQueryDto, user: AuthUser) {
    const where: Prisma.AttendanceWhereInput = {
      employeeId: query.employeeId,
      status: query.status,
      date: dateFilter(query.dateFrom, query.dateTo),
      employee: { branchId: query.branchId, AND: [branchWhere(user)] },
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.attendance.findMany({
        where,
        include,
        orderBy: [
          { date: 'asc' },
          { employee: { fullName: 'asc' } },
          { employeeId: 'asc' },
        ],
        ...pageArgs(query),
      }),
      this.prisma.attendance.count({ where }),
    ]);
    return ok(
      'Attendance returned successfully',
      paginated(items, total, query),
    );
  }

  /**
   * DELETE /attendance/:id: a REAL delete (the day becomes a normal present
   * day again); the audit line keeps what the row was.
   */
  async remove(id: string, user: AuthUser) {
    const where = { id, employee: branchWhere(user) };
    const notFound = () =>
      new NotFoundException(`Attendance with id ${id} not found`);
    const found = await this.prisma.attendance.findFirst({ where, include });
    if (!found) throw notFound();
    await this.prisma.$transaction(async (tx) => {
      await lockEmployees(tx, [found.employeeId]);
      const row = await tx.attendance.findFirst({ where, include });
      if (!row) throw notFound(); // deleted in the meantime
      await assertMonthOpen(tx, row.employeeId, row.date);
      await tx.attendance.delete({ where: { id } });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'Attendance',
        entityId: id,
        entityCode: `${row.employee.code} ${ymd(row.date)}`,
        branchId: row.employee.branchId,
        changes: {
          status: row.status,
          lateMinutes: row.lateMinutes,
          overtimeMinutes: row.overtimeMinutes,
          ...(row.notes && { notes: row.notes }),
        },
      });
    });
    return ok('Attendance deleted successfully', null);
  }
}
