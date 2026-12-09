import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { PrismaService } from '../prisma/prisma.service';
import { generateUniqueCode } from '../utils/code-generator/code.generator';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import {
  AccountsService,
  isVehicleCustody,
} from '../accounts/accounts.service';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../guards/auth.guard';

@Injectable()
export class BranchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
    private readonly audit: AuditService,
  ) {}

  async create(createBranchDto: CreateBranchDto, user: AuthUser) {
    const branch = await this.prisma.$transaction(async (tx) => {
      const created = await tx.branch.create({
        data: {
          name: createBranchDto.name,
          address: createBranchDto.address,
          etaBranchCode: createBranchDto.etaBranchCode,
          governorate: createBranchDto.governorate,
          city: createBranchDto.city,
          street: createBranchDto.street,
          buildingNumber: createBranchDto.buildingNumber,
          code: await generateUniqueCode(tx.branch, 'branch'),
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'Branch',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.id,
      });
      return created;
    });
    return ok('Branch created successfully', branch);
  }

  async findAll() {
    const branches = await this.prisma.branch.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return ok('All branches returned successfully', branches);
  }

  async findOne(id: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id, deletedAt: null },
    });
    if (!branch) {
      throw new NotFoundException(`Branch with id ${id} not found`);
    }
    return ok('Branch returned successfully', branch);
  }

  async update(id: string, updateBranchDto: UpdateBranchDto, user: AuthUser) {
    const { cashAccountId } = updateBranchDto;
    const data = {
      name: updateBranchDto.name,
      address: updateBranchDto.address,
      etaBranchCode: updateBranchDto.etaBranchCode,
      governorate: updateBranchDto.governorate,
      city: updateBranchDto.city,
      street: updateBranchDto.street,
      buildingNumber: updateBranchDto.buildingNumber,
      cashAccountId, // undefined = unchanged, null = back to acc-1101
    };
    const write = async (tx: Prisma.TransactionClient) => {
      const before = await this.getActive(tx, id);
      // A new cash box is checked under the chart lock, so the account can't be
      // deleted / lose isCash / get a child while the branch starts using it.
      if (cashAccountId != null) {
        await this.accounts.assertCashAccount(tx, cashAccountId);
        // Week 7 Task 1: a vehicle's custody is the van's own cash box, never a branch's.
        const vehicle = await this.accounts.vehicleOfCustody(tx, cashAccountId);
        if (vehicle) {
          throw new BadRequestException(
            errorBody(
              400,
              isVehicleCustody(vehicle.code),
              ErrorCode.BAD_REQUEST,
              'cashAccountId',
            ),
          );
        }
      }
      const after = await tx.branch.update({ where: { id }, data });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'Branch',
        entityId: id,
        entityCode: after.code,
        branchId: id,
        changes: auditChanges(before, after),
      });
      return after;
    };
    const branch =
      cashAccountId === undefined
        ? await this.prisma.$transaction(write)
        : await this.accounts.lockedTransaction(write);
    return ok('Branch updated successfully', branch);
  }

  /**
   * DELETE /branch/:id (soft). Week 5 Task 8, decision 16: refused while
   * active warehouses, employees or users still belong to the branch. ONE
   * transaction: the branch row is locked FOR NO KEY UPDATE first, then the
   * counts, then the soft delete.
   */
  async remove(id: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM "Branch" WHERE id = ${id} AND "deletedAt" IS NULL
        FOR NO KEY UPDATE`;
      const branch = await this.getActive(tx, id);
      const warehouses = await tx.inventory.count({
        where: { branchId: id, deletedAt: null },
      });
      const employees = await tx.employee.count({
        where: { branchId: id, deletedAt: null },
      });
      const users = await tx.user.count({
        where: { branchId: id, deletedAt: null },
      });
      const used = [
        warehouses && `${warehouses} warehouse(s)`,
        employees && `${employees} employee(s)`,
        users && `${users} user(s)`,
      ].filter(Boolean);
      if (used.length) {
        throw new BadRequestException(
          errorBody(
            400,
            `Branch has ${used.join(', ')}: move or delete them first`,
            ErrorCode.BAD_REQUEST,
            'id',
          ),
        );
      }
      await tx.branch.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'Branch',
        entityId: id,
        entityCode: branch.code,
        branchId: id,
      });
    });
    return ok('Branch deleted successfully', null);
  }

  /** The active branch, read in the write's tx; missing / deleted -> the same 404 as GET. */
  private async getActive(tx: Prisma.TransactionClient, id: string) {
    const branch = await tx.branch.findFirst({
      where: { id, deletedAt: null },
    });
    if (!branch) {
      throw new NotFoundException(`Branch with id ${id} not found`);
    }
    return branch;
  }
}
