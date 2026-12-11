import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateInventoryDto } from './dto/create-inventory.dto';
import { UpdateInventoryDto } from './dto/update-inventory.dto';
import { PrismaService } from '../prisma/prisma.service';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';
import type { AuthUser } from '../guards/auth.guard';

@Injectable()
export class InventoryService {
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

  async create(
    branchId: string,
    createInventoryDto: CreateInventoryDto,
    user: AuthUser,
  ) {
    await this.assertBranch(branchId);
    const inventory = await this.prisma.$transaction(async (tx) => {
      const created = await tx.inventory.create({
        data: {
          branchId,
          name: createInventoryDto.name,
          address: createInventoryDto.address,
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'Inventory',
        entityId: created.id,
        entityCode: created.name,
        branchId: created.branchId,
      });
      return created;
    });
    return ok('Inventory created successfully', inventory);
  }

  async findAllByBranchId(branchId: string) {
    await this.assertBranch(branchId);
    const inventories = await this.prisma.inventory.findMany({
      where: { branchId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return ok('Inventories returned successfully', inventories);
  }

  /** All active inventories, newest first, optionally only one branch's. */
  async findAll(branchId?: string) {
    if (branchId) await this.assertBranch(branchId);
    const inventories = await this.prisma.inventory.findMany({
      where: { deletedAt: null, ...(branchId && { branchId }) },
      orderBy: { createdAt: 'desc' },
    });
    return ok('All inventories returned successfully', inventories);
  }

  async findOne(id: string) {
    const inventory = await this.prisma.inventory.findFirst({
      where: { id, deletedAt: null },
    });
    if (!inventory) {
      throw new NotFoundException(`Inventory with id ${id} not found`);
    }
    return ok('Inventory returned successfully', inventory);
  }

  async update(
    id: string,
    updateInventoryDto: UpdateInventoryDto,
    user: AuthUser,
  ) {
    const { data: before } = await this.findOne(id);
    const inventory = await this.prisma.$transaction(async (tx) => {
      const after = await tx.inventory.update({
        where: { id },
        data: {
          name: updateInventoryDto.name,
          address: updateInventoryDto.address,
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'Inventory',
        entityId: id,
        entityCode: after.name,
        branchId: after.branchId,
        changes: auditChanges(before, after),
      });
      return after;
    });
    return ok('Inventory updated successfully', inventory);
  }

  async remove(id: string, user: AuthUser) {
    const { data: before } = await this.findOne(id);
    await this.prisma.$transaction(async (tx) => {
      // Week 7 Task 1: a vehicle's warehouse goes only with its vehicle
      // (DELETE /vehicles/:id, and only when the vehicle has no activity).
      const vehicle = await tx.vehicle.findFirst({
        where: { warehouseId: id, deletedAt: null },
        select: { code: true, plateNumber: true },
      });
      if (vehicle) {
        throw new BadRequestException(
          errorBody(
            400,
            `This warehouse belongs to vehicle ${vehicle.code} (${vehicle.plateNumber})`,
            ErrorCode.BAD_REQUEST,
            'id',
          ),
        );
      }
      // Week 8 fix (owner decision): a warehouse with stock can't go; the
      // damaged-goods warehouse too. Move the goods out first (a transfer,
      // a scrap note) or count them to 0.
      const stocked = await tx.productInventory.findFirst({
        where: { inventoryId: id, deletedAt: null, quantity: { not: 0 } },
        select: { id: true },
      });
      if (stocked) {
        throw new BadRequestException(
          errorBody(
            400,
            'The warehouse still has stock: transfer it or count it to 0 first',
            ErrorCode.BAD_REQUEST,
            'id',
          ),
        );
      }
      await tx.inventory.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'Inventory',
        entityId: id,
        entityCode: before.name,
        branchId: before.branchId,
      });
    });
    return ok('Inventory deleted successfully', null);
  }
}
