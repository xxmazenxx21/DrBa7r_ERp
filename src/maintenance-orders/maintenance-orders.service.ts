import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import type { MaintenanceOrder } from '../../generated/prisma/client.js';
import {
  AuditAction,
  DocumentStatus,
  MaintenanceStatus,
  StockMovementType,
} from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { ProductUnitsService } from '../product-units/product-units.service';
import { StockService } from '../stock/stock.service';
import { JournalService } from '../journal/journal.service';
import { AuditService } from '../audit/audit.service';
import { auditChanges, auditChangesWithLines } from '../audit/audit-changes';
import { assertNotDamaged } from '../inventory/damaged-warehouse';
import type { AuthUser } from '../guards/auth.guard';
import {
  assertBranchInScope,
  branchWhere,
} from '../utils/permissions/branch-scope';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertExists } from '../utils/exists/assert-exists';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import {
  assertNotBefore,
  assertWarehouseInBranch,
  cairoDate,
  dateFilter,
  inLine,
  invalidStatus,
  toDate,
} from '../utils/document/document-lines';
import { OPEN_STATUSES, SOURCES } from './maintenance-status';
import { Warranty, warrantyOf } from './warranty';
import { CreateMaintenanceOrderDto } from './dto/create-maintenance-order.dto';
import { UpdateMaintenanceOrderDto } from './dto/update-maintenance-order.dto';
import { MaintenancePartsDto } from './dto/maintenance-parts.dto';
import { MaintenanceStatusDto } from './dto/maintenance-actions.dto';
import { MaintenanceOrderQueryDto } from './dto/maintenance-order-query.dto';

type Tx = Prisma.TransactionClient;
const DAY_MS = 86_400_000;
const q4 = (v: Prisma.Decimal) =>
  v.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

const badRequest = (
  message: string | string[],
  code: ErrorCode,
  field: string,
) => new BadRequestException(errorBody(400, message, code, field));

/** What the warranty of an order depends on. */
interface WarrantyInput {
  customerId: string;
  productId: string;
  salesInvoiceId: string | null;
  receivedDate: Date;
}

const named = { select: { id: true, code: true, name: true } };
const invoice = {
  select: {
    id: true,
    code: true,
    invoiceDate: true,
    status: true,
    netTotal: true,
  },
};
const username = { select: { id: true, username: true } };

const listInclude = {
  branch: named,
  customer: named,
  product: named,
  technician: { select: { id: true, code: true, fullName: true } },
  _count: { select: { parts: true } },
} satisfies Prisma.MaintenanceOrderInclude;

const detailInclude = {
  ...listInclude,
  salesInvoice: invoice,
  chargeInvoice: invoice,
  journalEntry: { select: { id: true, code: true } },
  parts: {
    include: {
      product: named,
      itemUnit: named,
      warehouse: { select: { id: true, name: true } },
    },
    orderBy: { id: 'asc' },
  },
  createdByUser: username,
  modifiedByUser: username,
  deliveredByUser: username,
  cancelledByUser: username,
} satisfies Prisma.MaintenanceOrderInclude;

/**
 * أمر صيانة MO (Week 8 Task 3): a product WE sold comes back to be repaired.
 * RECEIVED -> IN_REPAIR <-> READY -> DELIVERED, any of them -> CANCELLED
 * (maintenance-status.ts; every change is ONE conditional updateMany, and
 * any other change -> 409 INVALID_STATUS).
 *
 * Under warranty (worked out by the server, warranty.ts): the spare parts
 * are on the order and the customer pays nothing. Out of warranty: no parts,
 * the customer gets a normal sales invoice, only linked here
 * (chargeInvoiceId).
 *
 * The delivery is the ONLY moment with stock and money: the parts go out
 * (StockService MAINTENANCE) and, when there are any, the entry is written
 * (JournalService 'MO': 5104 debit / 1104 credit). Cancelling a delivered
 * order puts everything back. `deliveredBy` = "it was delivered" (it stays
 * on a delivered order that was cancelled later).
 *
 * Every write of an existing order first locks its row (lockActive), so two
 * requests on one order run one after the other. Branch scope by branchId.
 */
@Injectable()
export class MaintenanceOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly productUnits: ProductUnitsService,
    private readonly stock: StockService,
    private readonly journal: JournalService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ helpers

  /** The active order in the user's branch scope, or 404. */
  private async getActive(db: Tx, id: string, user: AuthUser) {
    const order = await db.maintenanceOrder.findFirst({
      where: { id, deletedAt: null, ...branchWhere(user) },
    });
    if (!order) {
      throw new NotFoundException(`Maintenance order with id ${id} not found`);
    }
    return order;
  }

  /**
   * getActive() with the order's row locked until the transaction ends (FOR
   * NO KEY UPDATE, before any numbering, like lockVehicle). An order of
   * another branch -> 404 before its row is locked.
   */
  private async lockActive(tx: Tx, id: string, user: AuthUser) {
    await this.getActive(tx, id, user);
    await tx.$executeRaw`SELECT 1 FROM "MaintenanceOrder" WHERE "id" = ${id} FOR NO KEY UPDATE`;
    return this.getActive(tx, id, user);
  }

  /** The order as GET /:id answers it: all the objects + daysOpen. */
  private async getDetail(id: string) {
    const order = await this.prisma.maintenanceOrder.findUniqueOrThrow({
      where: { id },
      include: detailInclude,
    });
    // until it left us: delivered, else cancelled, else still here (today)
    const end =
      order.deliveredDate ??
      (order.cancelledDate ? cairoDate(order.cancelledDate) : cairoDate());
    const days = Math.round(
      (end.getTime() - order.receivedDate.getTime()) / DAY_MS,
    );
    return { ...order, daysOpen: Math.max(days, 0) };
  }

  /** 409: "This maintenance order is RECEIVED: only a READY maintenance order can be delivered". */
  private refuse(status: MaintenanceStatus, needed: string, action: string) {
    return invalidStatus(
      `This maintenance order is ${status}: only ${needed} maintenance order can be ${action}`,
    );
  }

  /** 409 unless the order is still open (RECEIVED / IN_REPAIR / READY). */
  private assertOpen(status: MaintenanceStatus) {
    if (!OPEN_STATUSES.includes(status)) {
      throw this.refuse(status, 'a RECEIVED, IN_REPAIR or READY', 'edited');
    }
  }

  /**
   * ONE conditional write to `to` from one of SOURCES[to] (a wrong status,
   * or a second request that lost the race -> `error`).
   */
  private async move(
    tx: Tx,
    id: string,
    user: AuthUser,
    to: MaintenanceStatus,
    data: Prisma.MaintenanceOrderUncheckedUpdateManyInput,
    error: () => Error,
  ) {
    const moved = await tx.maintenanceOrder.updateMany({
      where: {
        id,
        deletedAt: null,
        status: { in: SOURCES[to] },
        ...branchWhere(user),
      },
      data: { ...data, status: to, modifiedBy: user.sub },
    });
    if (moved.count === 0) throw error();
  }

  /** The audit line of a change of status. */
  private auditStatus(
    tx: Tx,
    user: AuthUser,
    order: MaintenanceOrder,
    to: MaintenanceStatus,
    action: AuditAction = AuditAction.STATUS,
    extra: Record<string, string> = {},
  ) {
    return this.audit.log(tx, {
      user,
      action,
      entityType: 'MaintenanceOrder',
      entityId: order.id,
      entityCode: order.code,
      branchId: order.branchId,
      changes: { status: { from: order.status, to }, ...extra },
    });
  }

  /** 400 field receivedDate: a device can't be received tomorrow. */
  private assertNotFuture(receivedDate: Date) {
    if (receivedDate > cairoDate()) {
      throw badRequest(
        "receivedDate can't be in the future",
        ErrorCode.BAD_REQUEST,
        'receivedDate',
      );
    }
  }

  /**
   * A sales invoice sent on `field`: it exists (400 DOES_NOT_EXIST), of the
   * user's branch scope (403), POSTED (400).
   */
  private async postedInvoice(
    tx: Tx,
    id: string,
    field: 'salesInvoiceId' | 'chargeInvoiceId',
    user: AuthUser,
  ) {
    const found = await assertExists(tx.salesInvoice, field, id);
    assertBranchInScope(user, found.branchId, field);
    if (found.status !== DocumentStatus.POSTED) {
      throw badRequest(
        `${field} must be a POSTED invoice (this one is ${found.status})`,
        ErrorCode.BAD_REQUEST,
        field,
      );
    }
    return found;
  }

  private assertSameCustomer(
    invoiceCustomerId: string,
    customerId: string,
    field: 'salesInvoiceId' | 'chargeInvoiceId',
  ) {
    if (invoiceCustomerId !== customerId) {
      throw badRequest(
        `${field} must be an invoice of the order's customer`,
        ErrorCode.BAD_REQUEST,
        field,
      );
    }
  }

  /**
   * The warranty (rule 5) + the checks of salesInvoiceId: POSTED, of the same
   * customer, with the product on one of its lines (all 400 field
   * salesInvoiceId). The months are read from the product NOW: changing them
   * later doesn't touch the orders already there.
   */
  private async warranty(
    tx: Tx,
    input: WarrantyInput,
    user: AuthUser,
  ): Promise<Warranty> {
    if (!input.salesInvoiceId)
      return warrantyOf(input.receivedDate, null, null);
    const sale = await this.postedInvoice(
      tx,
      input.salesInvoiceId,
      'salesInvoiceId',
      user,
    );
    this.assertSameCustomer(
      sale.customerId,
      input.customerId,
      'salesInvoiceId',
    );
    const line = await tx.salesInvoiceLine.findFirst({
      where: { salesInvoiceId: sale.id, productId: input.productId },
      select: { product: { select: { warrantyMonths: true } } },
    });
    if (!line) {
      throw badRequest(
        "The invoice doesn't contain this product",
        ErrorCode.BAD_REQUEST,
        'salesInvoiceId',
      );
    }
    return warrantyOf(
      input.receivedDate,
      sale.invoiceDate,
      line.product.warrantyMonths,
    );
  }

  /**
   * The charge invoice of an order (out of warranty), checked IN THIS ORDER:
   * it exists and is POSTED -> not linked to another order (409
   * ALREADY_EXISTS) -> of the order's customer (400).
   */
  private async assertChargeInvoice(
    tx: Tx,
    chargeInvoiceId: string,
    orderId: string,
    customerId: string,
    user: AuthUser,
  ) {
    const field = 'chargeInvoiceId';
    const charge = await this.postedInvoice(tx, chargeInvoiceId, field, user);
    const linked = await tx.maintenanceOrder.findFirst({
      where: { chargeInvoiceId, id: { not: orderId } },
      select: { id: true },
    });
    if (linked) {
      throw new ConflictException(
        errorBody(
          409,
          'This invoice is already linked to another maintenance order',
          ErrorCode.ALREADY_EXISTS,
          field,
        ),
      );
    }
    this.assertSameCustomer(charge.customerId, customerId, field);
  }

  private outOfWarranty() {
    return badRequest(
      'Out of warranty: sell the parts on the charge invoice',
      ErrorCode.BAD_REQUEST,
      'lines',
    );
  }

  /** A part's product: an active STOCK product. */
  private async assertStockProduct(db: Tx, productId: string) {
    await assertExists(db.product, 'productId', productId);
    await this.stock.assertNotService(db, productId);
  }

  // ------------------------------------------------------------ CRUD

  /** POST: a device received (RECEIVED), number MO-<year of receivedDate>-NNNNNN. */
  async create(dto: CreateMaintenanceOrderDto, user: AuthUser) {
    assertBranchInScope(user, dto.branchId);
    const receivedDate = toDate(dto.receivedDate);
    const { id } = await this.prisma.$transaction(async (tx) => {
      await assertExists(tx.branch, 'branchId', dto.branchId);
      await assertExists(tx.customer, 'customerId', dto.customerId);
      await assertExists(tx.product, 'productId', dto.productId);
      if (dto.technicianId) {
        await assertExists(tx.employee, 'technicianId', dto.technicianId);
      }
      this.assertNotFuture(receivedDate);
      const input = {
        customerId: dto.customerId,
        productId: dto.productId,
        salesInvoiceId: dto.salesInvoiceId ?? null,
        receivedDate,
      };
      const warranty = await this.warranty(tx, input, user);
      const code = await this.numbering.next(tx, 'MO', receivedDate);
      const created = await tx.maintenanceOrder.create({
        data: {
          ...input,
          ...warranty,
          code,
          branchId: dto.branchId,
          serialNumber: dto.serialNumber ?? null,
          expectedDate: dto.expectedDate ? toDate(dto.expectedDate) : null,
          complaint: dto.complaint,
          technicianId: dto.technicianId ?? null,
          notes: dto.notes ?? null,
          createdBy: user.sub,
        },
        select: { id: true, code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'MaintenanceOrder',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok(
      'Maintenance order created successfully',
      await this.getDetail(id),
    );
  }

  /** GET: filters + search (code / serial number / complaint), newest first, paginated. */
  async findAll(query: MaintenanceOrderQueryDto, user: AuthUser) {
    const search = query.search
      ? { contains: query.search, mode: 'insensitive' as const }
      : undefined;
    const where: Prisma.MaintenanceOrderWhereInput = {
      deletedAt: null,
      status: query.status,
      branchId: query.branchId,
      customerId: query.customerId,
      productId: query.productId,
      technicianId: query.technicianId,
      underWarranty: query.underWarranty,
      receivedDate: dateFilter(query.dateFrom, query.dateTo),
      AND: [
        branchWhere(user),
        search
          ? {
              OR: [
                { code: search },
                { serialNumber: search },
                { complaint: search },
              ],
            }
          : {},
      ],
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.maintenanceOrder.findMany({
        where,
        include: listInclude,
        orderBy: [{ receivedDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.maintenanceOrder.count({ where }),
    ]);
    return ok(
      'Maintenance orders returned successfully',
      paginated(items, total, query),
    );
  }

  /** GET /:id: the order, its parts, the two invoices, daysOpen. */
  async findOne(id: string, user: AuthUser) {
    await this.getActive(this.prisma, id, user);
    return ok(
      'Maintenance order returned successfully',
      await this.getDetail(id),
    );
  }

  /**
   * PATCH /:id, before DELIVERED / CANCELLED. The charge invoice is checked
   * FIRST (an invoice linked to another order -> 409 ALREADY_EXISTS whatever
   * this order's status is), then the status. customerId, productId,
   * salesInvoiceId and receivedDate really changing: RECEIVED only (409),
   * and the warranty is worked out again (no change -> it stays as it was).
   */
  async update(id: string, dto: UpdateMaintenanceOrderDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.lockActive(tx, id, user);
      const next: WarrantyInput = {
        customerId: dto.customerId ?? before.customerId,
        productId: dto.productId ?? before.productId,
        salesInvoiceId:
          dto.salesInvoiceId !== undefined
            ? dto.salesInvoiceId
            : before.salesInvoiceId,
        receivedDate: dto.receivedDate
          ? toDate(dto.receivedDate)
          : before.receivedDate,
      };
      const customerChanged = next.customerId !== before.customerId;
      const charge =
        dto.chargeInvoiceId !== undefined
          ? dto.chargeInvoiceId
          : before.chargeInvoiceId;
      if (charge && (charge !== before.chargeInvoiceId || customerChanged)) {
        await this.assertChargeInvoice(tx, charge, id, next.customerId, user);
      }

      this.assertOpen(before.status);
      const changed = (
        [
          ['customerId', customerChanged],
          ['productId', next.productId !== before.productId],
          ['salesInvoiceId', next.salesInvoiceId !== before.salesInvoiceId],
          [
            'receivedDate',
            next.receivedDate.getTime() !== before.receivedDate.getTime(),
          ],
        ] as const
      )
        .filter(([, is]) => is)
        .map(([field]) => field);
      if (changed.length > 0 && before.status !== MaintenanceStatus.RECEIVED) {
        throw invalidStatus(
          `This maintenance order is ${before.status}: ${changed.join(', ')} can only be changed while it is RECEIVED`,
        );
      }
      if (dto.result === null && before.status === MaintenanceStatus.READY) {
        throw this.resultRequired();
      }
      if (customerChanged) {
        await assertExists(tx.customer, 'customerId', next.customerId);
      }
      if (changed.includes('productId')) {
        await assertExists(tx.product, 'productId', next.productId);
      }
      if (dto.technicianId && dto.technicianId !== before.technicianId) {
        await assertExists(tx.employee, 'technicianId', dto.technicianId);
      }
      if (changed.includes('receivedDate')) {
        this.assertNotFuture(next.receivedDate);
      }

      let warranty: Warranty | undefined;
      if (changed.length > 0) {
        warranty = await this.warranty(tx, next, user);
        const parts = await tx.maintenancePart.count({
          where: { maintenanceOrderId: id },
        });
        // PUT parts { lines: [] } first
        if (!warranty.underWarranty && parts > 0) throw this.outOfWarranty();
      }

      const after = await tx.maintenanceOrder.update({
        where: { id },
        data: {
          ...next,
          ...warranty,
          serialNumber: dto.serialNumber,
          expectedDate: dto.expectedDate
            ? toDate(dto.expectedDate)
            : dto.expectedDate,
          complaint: dto.complaint,
          diagnosis: dto.diagnosis,
          result: dto.result,
          technicianId: dto.technicianId,
          chargeInvoiceId: dto.chargeInvoiceId,
          notes: dto.notes,
          modifiedBy: user.sub,
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'MaintenanceOrder',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: auditChanges(before, after),
      });
    });
    return ok(
      'Maintenance order updated successfully',
      await this.getDetail(id),
    );
  }

  /** DELETE /:id: soft delete, RECEIVED only (later -> cancel it). Frees its charge invoice. */
  async remove(id: string, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lockActive(tx, id, user);
      const deleted = await tx.maintenanceOrder.updateMany({
        where: {
          id,
          deletedAt: null,
          status: MaintenanceStatus.RECEIVED,
          ...branchWhere(user),
        },
        data: {
          deletedAt: new Date(),
          chargeInvoiceId: null,
          modifiedBy: user.sub,
        },
      });
      if (deleted.count === 0) {
        throw this.refuse(order.status, 'a RECEIVED', 'deleted');
      }
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'MaintenanceOrder',
        entityId: id,
        entityCode: order.code,
        branchId: order.branchId,
      });
    });
    return ok('Maintenance order deleted successfully', null);
  }

  // ------------------------------------------------------------ parts

  /**
   * PUT /:id/parts (قطع غيار الضمان): REPLACES all the parts. Only an open
   * order (409) under warranty (400 field lines). Each line (errors on
   * lines.N.<field>): an active STOCK product, a unit of it, a warehouse of
   * the order's branch, not the damaged one. Nothing is reserved: the stock
   * is checked at the delivery.
   */
  async replaceParts(id: string, dto: MaintenancePartsDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lockActive(tx, id, user);
      this.assertOpen(order.status);
      if (!order.underWarranty) throw this.outOfWarranty();

      const rows: Prisma.MaintenancePartUncheckedCreateWithoutMaintenanceOrderInput[] =
        [];
      for (const [i, line] of dto.lines.entries()) {
        await inLine(i, async () => {
          await this.assertStockProduct(this.prisma, line.productId);
          const unitFactor = await this.productUnits.getUnitFactor(
            line.productId,
            line.itemUnitId,
          );
          await assertWarehouseInBranch(
            this.prisma,
            line.warehouseId,
            order.branchId,
          );
          await assertNotDamaged(this.prisma, line.warehouseId);
          const quantity = new Prisma.Decimal(line.quantity);
          rows.push({
            productId: line.productId,
            itemUnitId: line.itemUnitId,
            quantity,
            baseQuantity: q4(quantity.mul(unitFactor)),
            warehouseId: line.warehouseId,
          });
        });
      }
      const before = await tx.maintenancePart.count({
        where: { maintenanceOrderId: id },
      });
      await tx.maintenanceOrder.update({
        where: { id },
        data: {
          modifiedBy: user.sub,
          parts: { deleteMany: {}, create: rows },
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'MaintenanceOrder',
        entityId: id,
        entityCode: order.code,
        branchId: order.branchId,
        changes: auditChangesWithLines({}, {}, before, rows.length),
      });
    });
    return ok(
      'Maintenance order parts saved successfully',
      await this.getDetail(id),
    );
  }

  // ------------------------------------------------------------ status

  private resultRequired() {
    return badRequest(
      ['result is required for a READY maintenance order'],
      ErrorCode.VALIDATION_FAILED,
      'result',
    );
  }

  /**
   * POST /:id/status: RECEIVED / READY -> IN_REPAIR, IN_REPAIR -> READY
   * (needs a result, in the request or already on the order: 400 field
   * result). Saves the result / the diagnosis sent with it.
   */
  async setStatus(id: string, dto: MaintenanceStatusDto, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lockActive(tx, id, user);
      await this.move(
        tx,
        id,
        user,
        dto.status,
        { result: dto.result, diagnosis: dto.diagnosis },
        () =>
          dto.status === MaintenanceStatus.READY
            ? this.refuse(order.status, 'an IN_REPAIR', 'marked READY')
            : this.refuse(
                order.status,
                'a RECEIVED or READY',
                'moved to IN_REPAIR',
              ),
      );
      if (
        dto.status === MaintenanceStatus.READY &&
        !(dto.result ?? order.result)
      ) {
        throw this.resultRequired(); // everything above is rolled back
      }
      await this.auditStatus(tx, user, order, dto.status);
    });
    return ok(
      'Maintenance order status updated successfully',
      await this.getDetail(id),
    );
  }

  // ------------------------------------------------------------ deliver / cancel

  /**
   * POST /:id/deliver (تسليم للعميل), ONE transaction, the only moment with
   * stock and money:
   * 1. the order's row locked, READY -> DELIVERED (twice -> 409),
   *    deliveredDate = the body's (not before receivedDate) or today.
   * 2. each part, in product then warehouse order (the same lock order
   *    everywhere): StockService.stockOut (MAINTENANCE) at the warehouse's
   *    CURRENT average (not enough -> 400 INSUFFICIENT_STOCK
   *    lines.N.quantity); unitCost / totalCost saved on the part.
   * 3. the journal entry (JournalService 'MO', dated deliveredDate: 5104
   *    debit / 1104 credit), only if there are parts.
   * Example (W8-11): 1 electric brush at 400 -> 5104 debit 400.
   */
  async deliver(id: string, deliveredDate: string | undefined, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lockActive(tx, id, user);
      const day = deliveredDate ? toDate(deliveredDate) : cairoDate();
      await this.move(
        tx,
        id,
        user,
        MaintenanceStatus.DELIVERED,
        { deliveredDate: day, deliveredBy: user.sub },
        () => this.refuse(order.status, 'a READY', 'delivered'),
      );
      assertNotBefore(day, order.receivedDate, 'deliveredDate', 'receivedDate');

      const parts = await tx.maintenancePart.findMany({
        where: { maintenanceOrderId: id },
        orderBy: { id: 'asc' },
      });
      const ordered = parts
        .map((part, index) => ({ part, index }))
        .sort(
          (a, b) =>
            a.part.productId.localeCompare(b.part.productId) ||
            a.part.warehouseId.localeCompare(b.part.warehouseId),
        );
      for (const { part, index } of ordered) {
        await inLine(index, async () => {
          await this.assertStockProduct(tx, part.productId);
          await assertExists(tx.inventory, 'warehouseId', part.warehouseId);
          const { movement } = await this.stock.stockOut(tx, {
            productId: part.productId,
            warehouseId: part.warehouseId,
            quantity: part.baseQuantity,
            type: StockMovementType.MAINTENANCE,
            userId: user.sub,
            sourceType: 'MO',
            sourceId: id,
            sourceLineId: part.id,
            sourceCode: order.code,
          });
          await tx.maintenancePart.update({
            where: { id: part.id },
            data: {
              unitCost: movement!.unitCost,
              totalCost: movement!.totalCost.negated(),
            },
          });
        });
      }
      if (parts.length > 0) {
        const entry = await this.journal.recordDocument(tx, 'MO', id, user.sub);
        await tx.maintenanceOrder.update({
          where: { id },
          data: { journalEntryId: entry?.id ?? null },
        });
      }
      await this.auditStatus(tx, user, order, MaintenanceStatus.DELIVERED);
    });
    return ok(
      'Maintenance order delivered successfully',
      await this.getDetail(id),
    );
  }

  /**
   * POST /:id/cancel (إلغاء), any status but CANCELLED (409). Before the
   * delivery: only the status. After it: every MAINTENANCE movement comes
   * back with StockService.stockIn (MAINTENANCE_CANCEL) at the SAME unit
   * cost, then the entry is reversed. `reason` is kept in the audit line.
   */
  async cancel(id: string, reason: string | null | undefined, user: AuthUser) {
    await this.prisma.$transaction(async (tx) => {
      const order = await this.lockActive(tx, id, user);
      await this.move(
        tx,
        id,
        user,
        MaintenanceStatus.CANCELLED,
        { cancelledBy: user.sub, cancelledDate: new Date() },
        () => invalidStatus('This maintenance order is already CANCELLED'),
      );
      if (order.status === MaintenanceStatus.DELIVERED) {
        const parts = await tx.maintenancePart.findMany({
          where: { maintenanceOrderId: id },
          select: { id: true },
          orderBy: { id: 'asc' },
        });
        const movements = await tx.stockMovement.findMany({
          where: {
            sourceType: 'MO',
            sourceId: id,
            type: StockMovementType.MAINTENANCE,
          },
          orderBy: [
            { productId: 'asc' },
            { warehouseId: 'asc' },
            { id: 'asc' },
          ],
        });
        for (const movement of movements) {
          const index = parts.findIndex((p) => p.id === movement.sourceLineId);
          await inLine(index, () =>
            this.stock.stockIn(tx, {
              productId: movement.productId,
              warehouseId: movement.warehouseId,
              quantity: movement.quantity.negated(), // MAINTENANCE is negative
              unitCost: movement.unitCost, // the cost it left with
              type: StockMovementType.MAINTENANCE_CANCEL,
              userId: user.sub,
              sourceType: 'MO',
              sourceId: id,
              sourceLineId: movement.sourceLineId ?? undefined,
              sourceCode: order.code,
            }),
          );
        }
        await this.journal.reverseDocument(tx, 'MO', id, user.sub);
      }
      await this.auditStatus(
        tx,
        user,
        order,
        MaintenanceStatus.CANCELLED,
        AuditAction.CANCEL,
        reason ? { reason } : {},
      );
    });
    return ok(
      'Maintenance order cancelled successfully',
      await this.getDetail(id),
    );
  }
}
