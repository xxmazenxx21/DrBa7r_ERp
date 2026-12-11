import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateProductInventoryDto } from './dto/create-product-inventory.dto';
import { UpdateProductInventoryDto } from './dto/update-product-inventory.dto';
import { PrismaService } from '../prisma/prisma.service';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertExists } from '../utils/exists/assert-exists';
import { StockService } from '../stock/stock.service';
import { JournalService } from '../journal/journal.service';
import { assertNotDamaged } from '../inventory/damaged-warehouse';
import type { AuthUser } from '../guards/auth.guard';
import { branchWhere, warehouseWhere } from '../utils/permissions/branch-scope';
import { AuditService } from '../audit/audit.service';
import type { AuditChanges } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';

/** What the audit line of a stock row needs: the product code and the warehouse's branch. */
const auditInclude = {
  product: { select: { code: true } },
  inventory: { select: { branchId: true } },
} as const;

/**
 * The UPDATE line of a manual stock edit: quantity and costPrice before /
 * after (always both, even when one didn't change) + the reason.
 */
function stockEditChanges(
  result: {
    previous?: { quantity: Prisma.Decimal; costPrice: Prisma.Decimal };
    balance: { quantity: Prisma.Decimal; costPrice: Prisma.Decimal };
  },
  reason?: string | null,
): AuditChanges {
  return {
    quantity: {
      from: result.previous?.quantity.toString() ?? null,
      to: result.balance.quantity.toString(),
    },
    costPrice: {
      from: result.previous?.costPrice.toString() ?? null,
      to: result.balance.costPrice.toString(),
    },
    ...(reason ? { reason } : {}),
  };
}

@Injectable()
export class ProductInventoryService {
  constructor(
    private prisma: PrismaService,
    private stock: StockService,
    private journal: JournalService,
    private readonly audit: AuditService,
  ) {}

  /**
   * POST /product-inventory/inventory/:inventoryId
   * Puts a product in a warehouse with an opening quantity and cost. The row
   * is created (or a soft-deleted one restored) EMPTY, then StockService.adjust
   * sets the quantity / cost and writes an OPENING movement (رصيد افتتاحي),
   * then the journal entry INVENTORY / OPENING_BALANCE (Task 5), same tx.
   */
  async create(
    inventoryId: string,
    createProductInventoryDto: CreateProductInventoryDto,
    user: AuthUser,
  ) {
    const { result, restored } = await this.prisma.$transaction(async (tx) => {
      const opened = await this.openWith(
        tx,
        inventoryId,
        createProductInventoryDto,
        user,
      );
      // a restored (soft-deleted) row is logged as CREATE too
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'ProductInventory',
        entityId: opened.result.balance.id,
        entityCode: opened.product.code,
        branchId: opened.inventory.branchId,
      });
      return opened;
    });
    return ok(
      restored
        ? 'Product inventory restored successfully' // was soft-deleted
        : 'Product inventory created successfully',
      result.balance,
    );
  }

  /**
   * The whole logic of POST /product-inventory/inventory/:inventoryId (the
   * warehouse in the user's branch scope and not the damaged-goods one, the
   * product, SERVICE refused, one active row per product + warehouse, the
   * OPENING adjustment and its 1104 / 3102 entry) in the CALLER's transaction, without the audit line
   * (create() adds CREATE; the Excel import, Week 5 Task 9, one IMPORT line).
   */
  async openWith(
    tx: Prisma.TransactionClient,
    inventoryId: string,
    dto: CreateProductInventoryDto,
    user: AuthUser,
  ) {
    const userId = user.sub;
    // a warehouse of another branch is 404, like a missing one (Week 5 Task 4)
    const inventory = await tx.inventory.findFirst({
      where: {
        id: inventoryId,
        deletedAt: null,
        ...branchWhere(user),
      },
    });

    if (!inventory) throw new NotFoundException('Inventory not found');
    // Week 8 Task 2: no opening stock in the damaged-goods warehouse.
    await assertNotDamaged(tx, inventoryId);

    const { productId, quantity, costPrice } = dto;
    // Missing or soft-deleted product -> 400 DOES_NOT_EXIST, field productId.
    const product = await assertExists(tx.product, 'productId', productId);
    // SERVICE items have no stock -> 400.
    await this.stock.assertNotService(tx, productId);

    // One row per product + warehouse (@@unique), deleted rows included.
    const existing = await tx.productInventory.findUnique({
      where: { productId_inventoryId: { productId, inventoryId } },
    });
    if (existing && existing.deletedAt === null) {
      throw new BadRequestException(
        errorBody(
          400,
          'Product inventory already exists',
          ErrorCode.ALREADY_EXISTS,
          'productId',
        ),
      );
    }

    const result = await this.stock.adjust(tx, {
      productId,
      warehouseId: inventoryId,
      newQuantity: quantity,
      newCost: costPrice,
      type: 'OPENING',
      userId,
    });
    await this.journal.recordStockAdjustment(tx, result, 'OPENING', userId);
    return { result, restored: !!existing, product, inventory };
  }

  async findAllByInventoryId(inventoryId: string, user: AuthUser) {
    const inventory = await this.prisma.inventory.findFirst({
      where: { id: inventoryId, deletedAt: null, ...branchWhere(user) },
    });

    if (!inventory) {
      throw new NotFoundException(`Inventory with id ${inventoryId} not found`);
    }

    const productInventories = await this.prisma.productInventory.findMany({
      where: {
        inventoryId,
        deletedAt: null,
        product: {
          deletedAt: null,
        },
      },
      include: {
        product: {
          include: {
            category: true,
            primaryItemUnit: true,
          },
        },
      },
    });

    return ok('Products in inventory fetched successfully', productInventories);
  }

  async findOne(id: string, user: AuthUser) {
    const productInventory = await this.prisma.productInventory.findFirst({
      where: {
        id,
        deletedAt: null,
        ...warehouseWhere(user, 'inventory'),
      },
      include: {
        product: {
          include: {
            category: true,
            primaryItemUnit: true,
          },
        },
        inventory: true,
      },
    });

    if (!productInventory) {
      throw new NotFoundException(`Product inventory with ID ${id} not found`);
    }

    return ok('Product inventory item fetched successfully', productInventory);
  }

  /**
   * PATCH /product-inventory/:id  (manual correction / stock count)
   * Sets quantity and/or costPrice through StockService.adjust, which writes
   * an ADJUSTMENT movement with the difference. "reason" is required when
   * something actually changes. Then the journal entry of the value
   * difference (INVENTORY / 5102, Task 5), same tx.
   */
  async update(
    id: string,
    updateProductInventoryDto: UpdateProductInventoryDto,
    user: AuthUser,
  ) {
    const userId = user.sub;
    const productInventory = await this.prisma.productInventory.findFirst({
      where: {
        id,
        deletedAt: null,
        ...warehouseWhere(user, 'inventory'),
      },
      include: auditInclude,
    });

    if (!productInventory) {
      throw new NotFoundException(`Product inventory with ID ${id} not found`);
    }

    const { balance } = await this.prisma.$transaction(async (tx) => {
      const result = await this.stock.adjust(tx, {
        productId: productInventory.productId,
        warehouseId: productInventory.inventoryId,
        newQuantity: updateProductInventoryDto.quantity,
        newCost: updateProductInventoryDto.costPrice,
        reason: updateProductInventoryDto.reason,
        userId,
      });
      await this.journal.recordStockAdjustment(
        tx,
        result,
        'ADJUSTMENT',
        userId,
      );
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'ProductInventory',
        entityId: id,
        entityCode: productInventory.product.code,
        branchId: productInventory.inventory.branchId,
        changes: stockEditChanges(result, updateProductInventoryDto.reason),
      });
      return result;
    });

    return ok('Product inventory updated successfully', balance);
  }

  /**
   * DELETE /product-inventory/:id
   * If there is stock, it is first adjusted to 0 (ADJUSTMENT movement, reason
   * "حذف الصنف من المخزن"), then the row is soft-deleted. So a deleted row
   * always has quantity 0 and the item card still adds up. The adjustment
   * gets its journal entry (INVENTORY credit / 5102 debit, Task 5).
   */
  async remove(id: string, user: AuthUser) {
    const userId = user.sub;
    const productInventory = await this.prisma.productInventory.findFirst({
      where: {
        id,
        deletedAt: null,
        ...warehouseWhere(user, 'inventory'),
      },
      include: auditInclude,
    });

    if (!productInventory) {
      throw new NotFoundException(`Product inventory with ID ${id} not found`);
    }

    await this.prisma.$transaction(async (tx) => {
      const result = await this.stock.adjust(tx, {
        productId: productInventory.productId,
        warehouseId: productInventory.inventoryId,
        newQuantity: 0,
        reason: 'حذف الصنف من المخزن',
        userId,
      });
      await this.journal.recordStockAdjustment(
        tx,
        result,
        'ADJUSTMENT',
        userId,
      );
      await tx.productInventory.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'ProductInventory',
        entityId: id,
        entityCode: productInventory.product.code,
        branchId: productInventory.inventory.branchId,
      });
    });

    return ok('Product inventory deleted successfully', null);
  }
}
