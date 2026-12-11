import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateEmployeeDto } from './dto/create-employee.dto';
import { UpdateEmployeeDto } from './dto/update-employee.dto';
import { PrismaService } from '../prisma/prisma.service';
import { generateUniqueCode } from '../utils/code-generator/code.generator';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertNotUsedByDeleted } from '../utils/unique/deleted-unique';
import { AuditService } from '../audit/audit.service';
import { toDate } from '../utils/document/document-lines';
import { auditChanges } from '../audit/audit-changes';
import {
  assertZeroBalance,
  buildStatement,
  employeeBalance,
  employeeBalances,
  money,
} from '../journal/balances';
import { SystemAccount } from '../utils/accounting/system-accounts';
import { StatementQueryDto } from '../utils/dto/statement-query.dto';
import { AuditAction } from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../guards/auth.guard';

@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async assertBranch(branchId: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, deletedAt: null },
    });
    if (!branch) {
      throw new NotFoundException(`Branch with id ${branchId} not found`);
    }
  }

  async create(branchId: string, dto: CreateEmployeeDto, user: AuthUser) {
    await this.assertBranch(branchId);
    // Active duplicate -> PrismaExceptionFilter 409 "nationalId already exists".
    await assertNotUsedByDeleted(this.prisma.employee, 'employee', {
      nationalId: dto.nationalId,
    });

    const employee = await this.prisma.$transaction(async (tx) => {
      const created = await tx.employee.create({
        data: {
          code: await generateUniqueCode(tx.employee, 'EMP'),
          fullName: dto.fullName,
          nationalId: dto.nationalId,
          jobTitle: dto.jobTitle,
          hireDate: dto.hireDate ? new Date(dto.hireDate) : undefined,
          // Week 7 Task 1 (optional)
          drivingLicenseNumber: dto.drivingLicenseNumber,
          drivingLicenseExpiry: dto.drivingLicenseExpiry
            ? toDate(dto.drivingLicenseExpiry)
            : undefined,
          branchId,
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'Employee',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok('Employee created successfully', employee);
  }

  async findAllByBranch(branchId: string) {
    await this.assertBranch(branchId);
    const employees = await this.prisma.employee.findMany({
      where: { branchId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return ok('Employees returned successfully', employees);
  }

  /**
   * All active employees, newest first, optionally only one branch's. Each
   * with `balance` (Week 7 fix after the frontend test): the same number as
   * GET /employees/:id, all of them from ONE grouped query (employeeBalances).
   */
  async findAll(branchId?: string) {
    if (branchId) await this.assertBranch(branchId);
    const employees = await this.prisma.employee.findMany({
      where: { deletedAt: null, ...(branchId && { branchId }) },
      orderBy: { createdAt: 'desc' },
    });
    const balances =
      employees.length > 0
        ? await employeeBalances(
            this.prisma,
            employees.map((e) => e.id),
          )
        : new Map<string, Prisma.Decimal>();
    return ok(
      'All employees returned successfully',
      employees.map((e) => ({
        ...e,
        balance: money(balances.get(e.id) ?? new Prisma.Decimal(0)),
      })),
    );
  }

  private async getActive(id: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id, deletedAt: null },
    });
    if (!employee) {
      throw new NotFoundException(`Employee with id ${id} not found`);
    }
    return employee;
  }

  /** GET /employees/:id. balance (Week 7 Task 4) = his balance on 1107: + he owes us, - we owe him. */
  async findOne(id: string) {
    const employee = await this.getActive(id);
    return ok('Employee returned successfully', {
      ...employee,
      balance: money(await employeeBalance(this.prisma, id)),
    });
  }

  /**
   * GET /employees/:id/statement?dateFrom&dateTo (كشف حساب الموظف, Week 7
   * Task 4): his counted lines on EMPLOYEE_RECEIVABLES (1107), balance =
   * debit - credit (he owes us); the same shape as the customer statement.
   */
  async statement(id: string, query: StatementQueryDto) {
    const employee = await this.getActive(id);
    const statement = await buildStatement(
      this.prisma,
      {
        employeeId: id,
        account: { systemKey: SystemAccount.EMPLOYEE_RECEIVABLES },
      },
      'DEBIT',
      query,
    );
    return ok('Employee statement returned successfully', {
      employee: {
        id: employee.id,
        code: employee.code,
        fullName: employee.fullName,
      },
      ...statement,
    });
  }

  async update(id: string, dto: UpdateEmployeeDto, user: AuthUser) {
    const before = await this.getActive(id);
    // Active duplicate -> PrismaExceptionFilter 409 "nationalId already exists".
    await assertNotUsedByDeleted(this.prisma.employee, 'employee', {
      nationalId: dto.nationalId,
    });

    const employee = await this.prisma.$transaction(async (tx) => {
      const after = await tx.employee.update({
        where: { id },
        data: {
          fullName: dto.fullName,
          nationalId: dto.nationalId,
          jobTitle: dto.jobTitle,
          // null clears the date, undefined leaves it unchanged
          hireDate: dto.hireDate ? new Date(dto.hireDate) : dto.hireDate,
          // Week 7 Task 1: null clears, undefined leaves it unchanged
          drivingLicenseNumber: dto.drivingLicenseNumber,
          drivingLicenseExpiry: dto.drivingLicenseExpiry
            ? toDate(dto.drivingLicenseExpiry)
            : dto.drivingLicenseExpiry,
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'Employee',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: auditChanges(before, after),
      });
      return after;
    });
    return ok('Employee updated successfully', employee);
  }

  async remove(id: string, user: AuthUser) {
    const before = await this.getActive(id);
    await this.prisma.$transaction(async (tx) => {
      // Week 7 Task 1: the driver of a (not deleted) vehicle stays until the
      // vehicle gets another driver (PATCH /vehicles/:id driverId).
      const vehicle = await tx.vehicle.findFirst({
        where: { driverId: id, deletedAt: null },
        select: { code: true, plateNumber: true },
        orderBy: { createdDate: 'asc' },
      });
      if (vehicle) {
        throw new BadRequestException(
          errorBody(
            400,
            `Employee is the driver of vehicle ${vehicle.code} (${vehicle.plateNumber})`,
            ErrorCode.BAD_REQUEST,
            'id',
          ),
        );
      }
      // Week 7 Task 2: nor while he owes us (or we owe him) on 1107.
      assertZeroBalance('Employee', await employeeBalance(tx, id));
      await tx.employee.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'Employee',
        entityId: id,
        entityCode: before.code,
        branchId: before.branchId,
      });
    });
    return ok('Employee deleted successfully', null);
  }
}
