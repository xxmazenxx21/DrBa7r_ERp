import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateProductUnitDto } from './dto/create-product-unit.dto';
import { UpdateProductUnitDto } from './dto/update-product-unit.dto';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertExists, doesNotExist } from '../utils/exists/assert-exists';
import { assertBarcodeFree } from '../utils/unique/barcode';
import { assertNotUsedByDeleted } from '../utils/unique/deleted-unique';
import { AuditService } from '../audit/audit.service';
import { auditChanges } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';
import type { AuthUser } from '../guards/auth.guard';

const ONE = new Prisma.Decimal(1);

@Injectable()
export class ProductUnitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The active product of the URL, or 404 (same message as GET /products/:id). */
  private async getProduct(
    productId: string,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const product = await db.product.findFirst({
      where: { id: productId, deletedAt: null },
      include: { primaryItemUnit: true },
    });
    if (!product) {
      throw new NotFoundException(`Product with ID ${productId} not found`);
    }
    return product;
  }

  private async getActive(id: string) {
    const unit = await this.prisma.productUnit.findFirst({
      where: { id, deletedAt: null },
      include: { product: true },
    });
    if (!unit)
      throw new NotFoundException(`Product unit with id ${id} not found`);
    return unit;
  }

  /**
   * itemUnitId must be an active ItemUnit and must NOT be the product's
   * primary unit (that one is always factor 1 and is not stored here).
   * Public for the Excel import's preview (Week 5 Task 9).
   */
  async assertUnitAllowed(
    product: { primaryItemUnitId: string },
    itemUnitId: string,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    await assertExists(db.itemUnit, 'itemUnitId', itemUnitId);
    if (itemUnitId === product.primaryItemUnitId) {
      throw new BadRequestException(
        errorBody(
          400,
          "itemUnitId is the product's primary unit (factor 1); it can't be added as another unit",
          ErrorCode.BAD_REQUEST,
          'itemUnitId',
        ),
      );
    }
  }

  /**
   * POST /products/:productId/units
   * Adds a unit to a product. If the same unit was added before and deleted,
   * the old row is RESTORED with the new values (same id, message "restored").
   */
  async create(productId: string, dto: CreateProductUnitDto, user: AuthUser) {
    // A restored row is logged as CREATE too (the unit is added again, same id).
    const { unit, restored } = await this.prisma.$transaction(async (tx) => {
      const saved = await this.createWith(tx, productId, dto);
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'ProductUnit',
        entityId: saved.unit.id,
        entityCode: saved.product.code,
      });
      return saved;
    });
    return restored
      ? ok('Product unit restored successfully', unit)
      : ok('Product unit created successfully', unit);
  }

  /**
   * The whole logic of POST /products/:productId/units (checks, restore of a
   * deleted row, barcode rules, the write) in the CALLER's transaction,
   * without the audit line (create() adds CREATE; the Excel import, Week 5
   * Task 9, one IMPORT line). Every read goes through `tx`.
   */
  async createWith(
    tx: Prisma.TransactionClient,
    productId: string,
    dto: CreateProductUnitDto,
  ) {
    const product = await this.getProduct(productId, tx);
    await this.assertUnitAllowed(product, dto.itemUnitId, tx);

    // One row per product + unit (@@unique), deleted rows included.
    const existing = await tx.productUnit.findUnique({
      where: {
        productId_itemUnitId: { productId, itemUnitId: dto.itemUnitId },
      },
    });
    if (existing && existing.deletedAt === null) {
      throw new ConflictException(
        errorBody(
          409,
          'This unit is already defined for this product',
          ErrorCode.ALREADY_EXISTS,
          'itemUnitId',
        ),
      );
    }
    // A barcode of ANOTHER deleted row -> 409; the restored row's own is fine.
    // Active duplicate -> PrismaExceptionFilter 409 "barcode already exists".
    await assertNotUsedByDeleted(
      tx.productUnit,
      'product unit',
      { barcode: dto.barcode },
      existing?.id,
    );
    // Week 5 Task 8: not used by a product either (a restore excludes its own row)
    if (dto.barcode != null) {
      await assertBarcodeFree(
        tx,
        dto.barcode,
        { productUnitId: existing?.id },
        'ProductUnit',
      );
    }

    const data = {
      factor: dto.factor,
      barcode: dto.barcode ?? null,
      retailPrice: dto.retailPrice ?? null,
    };
    const unit = existing
      ? await tx.productUnit.update({
          where: { id: existing.id },
          data: { ...data, deletedAt: null },
          include: { itemUnit: true },
        })
      : await tx.productUnit.create({
          data: { ...data, productId, itemUnitId: dto.itemUnitId },
          include: { itemUnit: true },
        });
    return { unit, restored: !!existing, product };
  }

  /**
   * GET /products/:productId/units
   * Every unit the product can be bought / sold in: the primary unit FIRST
   * (factor 1, id null because it's not a ProductUnit row), then the other
   * units by factor. All entries have the same keys.
   */
  async findByProduct(productId: string) {
    const product = await this.getProduct(productId);
    const units = await this.prisma.productUnit.findMany({
      where: { productId, deletedAt: null },
      include: { itemUnit: true },
      orderBy: { factor: 'asc' },
    });
    const list = [
      {
        id: null,
        isPrimary: true,
        productId,
        itemUnitId: product.primaryItemUnitId,
        itemUnit: product.primaryItemUnit,
        factor: ONE,
        barcode: product.barcode,
        retailPrice: product.retailPrice,
      },
      ...units.map((u) => ({
        id: u.id,
        isPrimary: false,
        productId,
        itemUnitId: u.itemUnitId,
        itemUnit: u.itemUnit,
        factor: u.factor,
        barcode: u.barcode,
        retailPrice: u.retailPrice,
      })),
    ];
    return ok('Product units returned successfully', list);
  }

  /** PATCH /product-units/:id */
  async update(id: string, dto: UpdateProductUnitDto, user: AuthUser) {
    const current = await this.getActive(id);

    if (dto.itemUnitId !== undefined && dto.itemUnitId !== current.itemUnitId) {
      await this.assertUnitAllowed(current.product, dto.itemUnitId);
      const other = await this.prisma.productUnit.findUnique({
        where: {
          productId_itemUnitId: {
            productId: current.productId,
            itemUnitId: dto.itemUnitId,
          },
        },
      });
      if (other) {
        throw new ConflictException(
          other.deletedAt === null
            ? errorBody(
                409,
                'This unit is already defined for this product',
                ErrorCode.ALREADY_EXISTS,
                'itemUnitId',
              )
            : errorBody(
                409,
                'itemUnitId belongs to a deleted product unit',
                ErrorCode.BELONGS_TO_DELETED,
                'itemUnitId',
              ),
        );
      }
    }
    await assertNotUsedByDeleted(this.prisma.productUnit, 'product unit', {
      barcode: dto.barcode,
    });

    const unit = await this.prisma.$transaction(async (tx) => {
      if (dto.barcode != null) {
        await assertBarcodeFree(
          tx,
          dto.barcode,
          { productUnitId: id },
          'ProductUnit',
        );
      }
      const after = await tx.productUnit.update({
        where: { id },
        data: {
          itemUnitId: dto.itemUnitId,
          factor: dto.factor,
          barcode: dto.barcode,
          retailPrice: dto.retailPrice,
        },
        include: { itemUnit: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'ProductUnit',
        entityId: id,
        entityCode: current.product.code,
        changes: auditChanges(current, after),
      });
      return after;
    });
    return ok('Product unit updated successfully', unit);
  }

  /** DELETE /product-units/:id (soft delete) */
  async remove(id: string, user: AuthUser) {
    const current = await this.getActive(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.productUnit.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'ProductUnit',
        entityId: id,
        entityCode: current.product.code,
      });
    });
    return ok('Product unit deleted successfully', null);
  }

  /**
   * THE important function of this module, used by every document line:
   * how many primary units (pieces) one `itemUnitId` of this product is.
   *   primary unit           -> 1
   *   a defined ProductUnit  -> its factor (carton -> 12)
   *   anything else          -> 400 "unit is not defined for this product"
   * quantity in pieces = line quantity x getUnitFactor(...)
   * Pass `db` (a transaction) to read inside the caller's transaction.
   */
  async getUnitFactor(
    productId: string,
    itemUnitId: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<Prisma.Decimal> {
    const product = await db.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: { primaryItemUnitId: true },
    });
    if (!product) throw doesNotExist('productId');
    if (product.primaryItemUnitId === itemUnitId) return ONE;

    const unit = await db.productUnit.findFirst({
      where: { productId, itemUnitId, deletedAt: null },
      select: { factor: true },
    });
    if (!unit) {
      throw new BadRequestException(
        errorBody(
          400,
          'unit is not defined for this product',
          ErrorCode.BAD_REQUEST,
          'itemUnitId',
        ),
      );
    }
    return unit.factor;
  }
}
