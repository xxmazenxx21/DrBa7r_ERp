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
import { assertZeroBalance, employeeBalance } from '../journal/balances';
import { AuditAction } from '../../generated/prisma/enums.js';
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

  /** All active employees, newest first, optionally only one branch's. */
  async findAll(branchId?: string) {
    if (branchId) await this.assertBranch(branchId);
    const employees = await this.prisma.employee.findMany({
      where: { deletedAt: null, ...(branchId && { branchId }) },
      orderBy: { createdAt: 'desc' },
    });
    return ok('All employees returned successfully', employees);
  }

  async findOne(id: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id, deletedAt: null },
    });
    if (!employee) {
      throw new NotFoundException(`Employee with id ${id} not found`);
    }
    return ok('Employee returned successfully', employee);
  }

  async update(id: string, dto: UpdateEmployeeDto, user: AuthUser) {
    const { data: before } = await this.findOne(id);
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
    const { data: before } = await this.findOne(id);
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
