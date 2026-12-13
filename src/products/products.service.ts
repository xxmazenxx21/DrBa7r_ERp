import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { ItemType } from '../utils/enum/enum';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { UpdateProductsTaxDto } from './dto/update-products-tax.dto';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import { generateUniqueCode } from '../utils/code-generator/code.generator';
import { ok } from '../utils/response/response';
import { assertExists, doesNotExist } from '../utils/exists/assert-exists';
import { assertBarcodeFree } from '../utils/unique/barcode';
import { assertNotUsedByDeleted } from '../utils/unique/deleted-unique';
import type { AuthUser } from '../guards/auth.guard';
import { warehouseWhere } from '../utils/permissions/branch-scope';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { imageSelect, withImage } from './product-image';
import { AuditAction } from '../../generated/prisma/enums.js';

@Injectable()
export class ProductsService {
  constructor(
    private prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** A soft-deleted (or missing) category / unit -> 400 DOES_NOT_EXIST. */
  private async assertRefs(
    categoryId?: string,
    primaryItemUnitId?: string,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    if (categoryId !== undefined)
      await assertExists(db.categories, 'categoryId', categoryId);
    if (primaryItemUnitId !== undefined)
      await assertExists(db.itemUnit, 'primaryItemUnitId', primaryItemUnitId);
  }

  /**
   * The primary unit is LOCKED once anything is counted in it: every stock
   * quantity (StockMovement, in pieces) and every product-unit factor
   * ("carton = 12 pieces") means "in the primary unit". Changing it later would
   * silently change the meaning of all of them, so it may only change while
   * the product has NO stock movement and NO active product unit.
   * (This also covers "the new primary is already one of its units": that
   * needs an active unit, which locks it.)
   */
  private async assertPrimaryUnitNotUsed(productId: string) {
    const [movements, units] = await Promise.all([
      this.prisma.stockMovement.count({ where: { productId } }),
      this.prisma.productUnit.count({ where: { productId, deletedAt: null } }),
    ]);
    if (movements > 0 || units > 0) {
      throw new BadRequestException(
        errorBody(
          400,
          "primaryItemUnitId can't change: stock and units are stored in the current primary unit",
          ErrorCode.BAD_REQUEST,
          'primaryItemUnitId',
        ),
      );
    }
  }

  async create(dto: CreateProductDto, user: AuthUser) {
    const product = await this.prisma.$transaction(async (tx) => {
      const created = await this.createWith(tx, dto);
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'Product',
        entityId: created.id,
        entityCode: created.code,
      });
      return created;
    });
    // a new product has no image yet (Week 8)
    return ok('Product created successfully', { ...product, image: null });
  }

  /**
   * The whole logic of POST /products (checks, code, barcode rules, the row),
   * in the CALLER's transaction and without the audit line: create() adds
   * its CREATE line, the Excel import (Week 5 Task 9) one IMPORT line for the
   * whole file. Every read goes through `tx`, so rows created earlier in the
   * same import are seen.
   */
  async createWith(tx: Prisma.TransactionClient, dto: CreateProductDto) {
    await this.assertRefs(dto.categoryId, dto.primaryItemUnitId, tx);
    await assertNotUsedByDeleted(tx.product, 'product', {
      barcode: dto.barcode,
    });
    // Week 5 Task 8: not used by a product unit either (deleted ones count)
    if (dto.barcode != null) {
      await assertBarcodeFree(tx, dto.barcode, {}, 'Product');
    }
    return tx.product.create({
      data: {
        code: await generateUniqueCode(tx.product, 'PRD'),
        barcode: dto.barcode,
        name: dto.name,
        categoryId: dto.categoryId,
        primaryItemUnitId: dto.primaryItemUnitId,
        itemType: dto.itemType,
        costingMethod: dto.costingMethod,
        retailPrice: dto.retailPrice,
        wholesalePrice: dto.wholesalePrice,
        bulkWholesalePrice: dto.bulkWholesalePrice,
        reorderLimit: dto.reorderLimit,
        hasExpiryDate: dto.hasExpiryDate,
        etaCodeType: dto.etaCodeType,
        etaItemCode: dto.etaItemCode,
        warrantyMonths: dto.warrantyMonths,
        taxPercent: dto.taxPercent,
      },
    });
  }

  async findAll() {
    const products = await this.prisma.product.findMany({
      where: { deletedAt: null },
      include: {
        category: true,
        primaryItemUnit: true,
        image: { select: imageSelect },
      },
      orderBy: { createdAt: 'desc' },
    });
    return ok('Products fetched successfully', products.map(withImage));
  }

  /**
   * GET /products/barcode/:barcode (Week 5 Task 8, the scanner): the product
   * whose barcode it is (unit null, factor "1" = the primary unit), else the
   * active product unit of an active product (unit + its factor). A barcode
   * is in ONE table only (assertBarcodeFree). Deleted rows -> 404.
   */
  async findByBarcode(barcode: string) {
    const productSelect = {
      id: true,
      code: true,
      name: true,
      barcode: true,
      itemType: true,
      retailPrice: true,
      wholesalePrice: true,
      bulkWholesalePrice: true,
      warrantyMonths: true,
      taxPercent: true,
      primaryItemUnit: { select: { id: true, name: true } },
      image: { select: imageSelect },
    } as const;
    const product = await this.prisma.product.findFirst({
      where: { barcode, deletedAt: null },
      select: productSelect,
    });
    if (product) {
      return ok('Product returned successfully', {
        product: withImage(product),
        unit: null,
        factor: '1',
      });
    }
    const unit = await this.prisma.productUnit.findFirst({
      where: { barcode, deletedAt: null, product: { deletedAt: null } },
      select: {
        id: true,
        itemUnitId: true,
        factor: true,
        barcode: true,
        retailPrice: true,
        itemUnit: { select: { name: true } },
        product: { select: productSelect },
      },
    });
    if (!unit) throw new NotFoundException('Barcode not found');
    return ok('Product returned successfully', {
      product: withImage(unit.product),
      unit: {
        productUnitId: unit.id,
        itemUnitId: unit.itemUnitId,
        name: unit.itemUnit.name,
        factor: unit.factor,
        barcode: unit.barcode,
        retailPrice: unit.retailPrice,
      },
      factor: unit.factor.toString(),
    });
  }

  /**
   * GET /products/:id. The product itself is not branch-scoped, but its
   * stock rows (productInventories) are: a scoped user sees only those of his
   * branch's warehouses (Week 5 Task 4). Without `user` (internal use) all.
   */
  async findOne(id: string, user?: AuthUser) {
    const product = await this.prisma.product.findFirst({
      where: { id, deletedAt: null },
      include: {
        category: true,
        primaryItemUnit: true,
        image: { select: imageSelect },
        productInventories: {
          where: {
            deletedAt: null,
            ...(user && warehouseWhere(user, 'inventory')),
          },
          include: { inventory: true },
        },
        // the product's other units (carton = 12...), see product-units
        units: {
          where: { deletedAt: null },
          include: { itemUnit: true },
          orderBy: { factor: 'asc' },
        },
      },
    });
    if (!product) {
      throw new NotFoundException(`Product with ID ${id} not found`);
    }
    return ok('Product fetched successfully', withImage(product));
  }

  async update(id: string, dto: UpdateProductDto, user: AuthUser) {
    const { data: current } = await this.findOne(id);
    if (
      dto.itemType === ItemType.SERVICE &&
      current.itemType !== ItemType.SERVICE
    ) {
      // Services have no stock: can't become SERVICE while still in a warehouse.
      const stockRows = await this.prisma.productInventory.count({
        where: { productId: id, deletedAt: null },
      });
      if (stockRows > 0) {
        throw new BadRequestException(
          errorBody(
            400,
            "itemType can't be SERVICE while the product is in a warehouse; remove it from the warehouses first",
            ErrorCode.BAD_REQUEST,
            'itemType',
          ),
        );
      }
    }
    await this.assertRefs(dto.categoryId, dto.primaryItemUnitId);
    if (
      dto.primaryItemUnitId !== undefined &&
      dto.primaryItemUnitId !== current.primaryItemUnitId
    ) {
      await this.assertPrimaryUnitNotUsed(id);
    }
    await assertNotUsedByDeleted(this.prisma.product, 'product', {
      barcode: dto.barcode,
    });
    const product = await this.prisma.$transaction(async (tx) => {
      if (dto.barcode != null) {
        await assertBarcodeFree(tx, dto.barcode, { productId: id }, 'Product');
      }
      const after = await tx.product.update({
        where: { id },
        data: {
          barcode: dto.barcode,
          name: dto.name,
          categoryId: dto.categoryId,
          primaryItemUnitId: dto.primaryItemUnitId,
          itemType: dto.itemType,
          costingMethod: dto.costingMethod,
          retailPrice: dto.retailPrice,
          wholesalePrice: dto.wholesalePrice,
          bulkWholesalePrice: dto.bulkWholesalePrice,
          reorderLimit: dto.reorderLimit,
          hasExpiryDate: dto.hasExpiryDate,
          etaCodeType: dto.etaCodeType,
          etaItemCode: dto.etaItemCode,
          warrantyMonths: dto.warrantyMonths,
          taxPercent: dto.taxPercent,
        },
        include: { image: { select: imageSelect } },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'Product',
        entityId: id,
        entityCode: after.code,
        changes: auditChanges(current, after),
      });
      return after;
    });
    return ok('Product updated successfully', withImage(product));
  }

  /**
   * PATCH /products/tax-percent (Week 9 Task 1, decision 12): ONE rate for a
   * list of products (productIds) OR every ACTIVE product of a category
   * (categoryId; not its sub-categories). Exactly one of the two, else 400
   * VALIDATION_FAILED field productIds. An unknown / deleted id -> 400
   * DOES_NOT_EXIST (field productIds / categoryId) and nothing changes.
   * ONE transaction; ONE audit UPDATE line per product whose rate really
   * changed ({ taxPercent: { from, to } }); `updated` = how many changed (a
   * product that already has the rate is neither written nor counted).
   * Old documents keep their lines' rates (a snapshot, decision 2).
   */
  async updateTaxPercent(dto: UpdateProductsTaxDto, user: AuthUser) {
    const byIds = dto.productIds !== undefined;
    if (byIds === (dto.categoryId !== undefined)) {
      throw new BadRequestException(
        errorBody(
          400,
          ['send productIds or categoryId (exactly one of the two)'],
          ErrorCode.VALIDATION_FAILED,
          'productIds',
        ),
      );
    }
    const taxPercent = new Prisma.Decimal(dto.taxPercent);
    const updated = await this.prisma.$transaction(async (tx) => {
      const select = { id: true, code: true, taxPercent: true } as const;
      let products: { id: string; code: string; taxPercent: Prisma.Decimal }[];
      if (byIds) {
        const ids = dto.productIds!;
        products = await tx.product.findMany({
          where: { id: { in: ids }, deletedAt: null },
          select,
          orderBy: { code: 'asc' },
        });
        if (products.length !== ids.length) throw doesNotExist('productIds');
      } else {
        await assertExists(tx.categories, 'categoryId', dto.categoryId!);
        products = await tx.product.findMany({
          where: { categoryId: dto.categoryId, deletedAt: null },
          select,
          orderBy: { code: 'asc' },
        });
      }

      const changed = products.filter((p) => !p.taxPercent.eq(taxPercent));
      if (changed.length === 0) return 0;
      await tx.product.updateMany({
        where: { id: { in: changed.map((p) => p.id) } },
        data: { taxPercent },
      });
      for (const product of changed) {
        await this.audit.log(tx, {
          user,
          action: AuditAction.UPDATE,
          entityType: 'Product',
          entityId: product.id,
          entityCode: product.code,
          changes: auditChanges(
            { taxPercent: product.taxPercent },
            { taxPercent },
          ),
        });
      }
      return changed.length;
    });
    return ok('Products tax updated successfully', { updated });
  }

  /**
   * DELETE /products/:id (Week 4 decision 17), ONE transaction:
   * 1. Lock the product's stock rows, then the product row (FOR UPDATE), so a
   *    stock change of this product that is running right now finishes first
   *    (a new stock row holds a key-share lock on the product until it
   *    commits) and the count below sees it.
   *    FOR UPDATE (not FOR NO KEY UPDATE) on the Product row on purpose: it
   *    is the only mode that also waits for a stock-in that is CREATING a new
   *    stock row (its insert holds a key-share lock on the product), so a
   *    product is never deleted while stock arrives.
   * 2. Any active ProductInventory row with quantity > 0 -> 400 BAD_REQUEST
   *    field `id`: the stock must be moved or adjusted to 0 first.
   * 3. Soft delete the product AND its active product units (their barcodes
   *    stay taken, like every soft-deleted row).
   */
  async remove(id: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "ProductInventory" WHERE "productId" = ${id} ORDER BY "id" FOR UPDATE`;
      const locked = await tx.$queryRaw<
        { id: string; code: string }[]
      >`SELECT "id", "code" FROM "Product" WHERE "id" = ${id} AND "deletedAt" IS NULL FOR UPDATE`;
      if (locked.length === 0) {
        throw new NotFoundException(`Product with ID ${id} not found`);
      }

      const withStock = await tx.productInventory.count({
        where: { productId: id, deletedAt: null, quantity: { gt: 0 } },
      });
      if (withStock > 0) {
        throw new BadRequestException(
          errorBody(
            400,
            `Product has stock in ${withStock} warehouse(s): move or adjust it to 0 first`,
            ErrorCode.BAD_REQUEST,
            'id',
          ),
        );
      }

      const deletedAt = new Date();
      await tx.productUnit.updateMany({
        where: { productId: id, deletedAt: null },
        data: { deletedAt },
      });
      await tx.product.update({ where: { id }, data: { deletedAt } });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'Product',
        entityId: id,
        entityCode: locked[0].code,
      });
    });
    return ok('Product deleted successfully', null);
  }
}
