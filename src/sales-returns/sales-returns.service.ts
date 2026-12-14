import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import {
  DocumentStatus,
  ItemType,
  ReturnCondition,
  StockMovementType,
} from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { StockService } from '../stock/stock.service';
import { JournalService } from '../journal/journal.service';
import { damagedWarehouseId } from '../inventory/damaged-warehouse';
import type { AuthUser } from '../guards/auth.guard';
import {
  assertBranchInScope,
  branchWhere,
} from '../utils/permissions/branch-scope';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertExists, doesNotExist } from '../utils/exists/assert-exists';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import { calcLine, DecimalInput } from '../utils/document/document-totals';
import { calcDocumentTotals, withTaxes } from '../utils/document/document-tax';
import {
  assertNotBefore,
  assertWarehouseInBranch,
  dateFilter,
  inLine,
  invalidStatus,
  toDate,
} from '../utils/document/document-lines';
import { CreateSalesReturnDto } from './dto/create-sales-return.dto';
import { UpdateSalesReturnDto } from './dto/update-sales-return.dto';
import { SalesReturnQueryDto } from './dto/sales-return-query.dto';
import { AuditService } from '../audit/audit.service';
import { auditChangesWithLines } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';

type Tx = Prisma.TransactionClient;
const ZERO = new Prisma.Decimal(0);
const q4 = (v: Prisma.Decimal) =>
  v.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
const m2 = (v: Prisma.Decimal) =>
  v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

interface ReturnLineInput {
  salesInvoiceLineId: string;
  quantity: DecimalInput;
  notes?: string | null;
}

interface ReturnInput {
  returnDate: Date;
  condition: ReturnCondition;
  reason: string | null;
  salesInvoiceId: string;
  customerId?: string;
  branchId?: string;
  warehouseId?: string;
  refundAmount?: DecimalInput | null;
  notes: string | null;
  lines: ReturnLineInput[];
}

/** An invoice line as the quantity check needs it. */
interface InvoiceLineQty {
  id: string;
  quantity: Prisma.Decimal;
}

const listInclude = {
  customer: { select: { id: true, code: true, name: true } },
  branch: { select: { id: true, code: true, name: true } },
  warehouse: { select: { id: true, name: true } },
  salesInvoice: { select: { id: true, code: true } },
  _count: { select: { lines: true } },
} satisfies Prisma.SalesReturnInclude;

const user = { select: { id: true, username: true } };
const detailInclude = {
  customer: { select: { id: true, code: true, name: true } },
  branch: { select: { id: true, code: true, name: true } },
  warehouse: { select: { id: true, name: true } },
  salesInvoice: {
    select: { id: true, code: true, invoiceDate: true, status: true },
  },
  createdByUser: user,
  modifiedByUser: user,
  postedByUser: user,
  cancelledByUser: user,
  lines: {
    include: {
      product: { select: { id: true, code: true, name: true, itemType: true } },
      itemUnit: { select: { id: true, code: true, name: true } },
      salesInvoiceLine: {
        select: {
          id: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
          stockUnitCost: true,
        },
      },
    },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.SalesReturnInclude;

const badRequest = (
  message: string | string[],
  code: ErrorCode,
  field: string | null,
) => new BadRequestException(errorBody(400, message, code, field));

const notPosted = (status: DocumentStatus) =>
  badRequest(
    `salesInvoiceId must be a POSTED invoice (this one is ${status})`,
    ErrorCode.BAD_REQUEST,
    'salesInvoiceId',
  );

/**
 * Sales returns (مرتجعات البيع). The mirror of the LINKED purchase returns,
 * but the stock goes the other way: posting puts the goods BACK in the
 * invoice's warehouse, at the cost they left with (decision 2 + rule 5 of
 * Week 3). Reads the sales-invoice tables directly; does not import the
 * sales-invoices module and never writes invoices.
 *
 * condition (Week 8 Task 2): SOUND (the default) = exactly the above; DAMAGED
 * = the goods go to the branch's damaged-goods warehouse instead. Only
 * ret.warehouseId differs: post, cancel and the entry just follow it (the
 * cost, the 1104 lines, the refund from the branch's cash box).
 */
@Injectable()
export class SalesReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly stock: StockService,
    private readonly journal: JournalService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ helpers

  /** The return, if it exists AND is in the user's branch scope (else 404). */
  private async getActive(id: string, user: AuthUser) {
    const ret = await this.prisma.salesReturn.findFirst({
      where: { id, deletedAt: null, ...branchWhere(user) },
      include: { lines: { orderBy: { id: 'asc' } } },
    });
    if (!ret) {
      throw new NotFoundException(`Sales return with id ${id} not found`);
    }
    return ret;
  }

  /** The answer of ONE return: + taxes (Week 9, never stored). */
  private async getDetail(id: string) {
    return withTaxes(
      await this.prisma.salesReturn.findFirstOrThrow({
        where: { id, deletedAt: null },
        include: detailInclude,
      }),
    );
  }

  /**
   * What was already returned per invoice line: the sum of the quantities of
   * POSTED (not deleted) return lines that point to it. `excludeReturnId`:
   * leave out this return (it is being edited / posted right now).
   */
  private async returnedPerLine(
    db: Tx,
    invoiceLineIds: string[],
    excludeReturnId?: string,
  ): Promise<Map<string, Prisma.Decimal>> {
    const rows = await db.salesReturnLine.groupBy({
      by: ['salesInvoiceLineId'],
      where: {
        salesInvoiceLineId: { in: invoiceLineIds },
        salesReturn: {
          status: DocumentStatus.POSTED,
          deletedAt: null,
          ...(excludeReturnId && { id: { not: excludeReturnId } }),
        },
      },
      _sum: { quantity: true },
    });
    return new Map(
      rows.map((r) => [r.salesInvoiceLineId, r._sum.quantity ?? ZERO]),
    );
  }

  /**
   * THE return rule: for every invoice line,
   *   quantity in this return <= sold - already returned (POSTED returns)
   * otherwise 400 QUANTITY_EXCEEDED (field lines.N.quantity). Several lines
   * of this return pointing to the same invoice line are added together.
   * Checked when the return is saved AND again when it is posted (inside the
   * posting transaction), because two drafts can point to the same line.
   */
  private async assertQuantities(
    db: Tx,
    invoiceLines: InvoiceLineQty[],
    lines: { salesInvoiceLineId: string; quantity: DecimalInput }[],
    excludeReturnId?: string,
  ) {
    const requested = new Map<
      string,
      { total: Prisma.Decimal; index: number }
    >();
    lines.forEach((line, index) => {
      const prev = requested.get(line.salesInvoiceLineId);
      requested.set(line.salesInvoiceLineId, {
        total: (prev?.total ?? ZERO).plus(new Prisma.Decimal(line.quantity)),
        index: prev?.index ?? index,
      });
    });
    const returned = await this.returnedPerLine(
      db,
      [...requested.keys()],
      excludeReturnId,
    );
    for (const [lineId, { total, index }] of requested) {
      const sold = invoiceLines.find((l) => l.id === lineId)!.quantity;
      const already = returned.get(lineId) ?? ZERO;
      const left = sold.minus(already);
      if (total.gt(left)) {
        throw badRequest(
          `Only ${left.toString()} can still be returned on this invoice line (sold ${sold.toString()}, already returned ${already.toString()})`,
          ErrorCode.QUANTITY_EXCEEDED,
          `lines.${index}.quantity`,
        );
      }
    }
  }

  /**
   * Checks a whole return and computes everything to save (create + update):
   *   - salesInvoiceId: an active POSTED invoice (else 400, field
   *     salesInvoiceId). Customer, branch and warehouse = the invoice's
   *     (sent and different -> 400 on that field). A DAMAGED return's
   *     warehouse is set by the caller, inside its transaction
   *     (returnWarehouse()): here header.warehouseId is still the invoice's.
   *   - every line points to a line of THAT invoice (salesInvoiceLineId);
   *     product, unit, factor come from it, and
   *       unitPrice     = invoice lineTotal / quantity (line discount included)
   *       stockUnitCost = the invoice line's stockUnitCost (the cost it left with)
   *   - quantities: see assertQuantities
   *   - every line's taxPercent = its invoice line's (Week 9 decision 6)
   *   - discount = this return's share of the invoice discount
   *       (subTotal x invoice.discountValue / invoice.subTotal), as before;
   *     totals with calcDocumentTotals (the tax per line rate); the header
   *     taxPercent = the rate shared by the return's lines, or null
   *   - refundAmount 0..netTotal
   */
  private async build(
    input: ReturnInput,
    user: AuthUser,
    excludeReturnId?: string,
  ) {
    const invoice = await this.prisma.salesInvoice.findFirst({
      where: { id: input.salesInvoiceId, deletedAt: null },
      include: { lines: true },
    });
    if (!invoice) throw doesNotExist('salesInvoiceId');
    // Branch scope (Week 5 Task 4): the return is in its invoice's branch.
    assertBranchInScope(user, invoice.branchId, 'salesInvoiceId');
    if (invoice.status !== DocumentStatus.POSTED)
      throw notPosted(invoice.status);
    // Week 4 decision 18: a return can't be dated before its invoice.
    assertNotBefore(
      input.returnDate,
      invoice.invoiceDate,
      'returnDate',
      'invoiceDate',
    );

    const sound = input.condition === ReturnCondition.SOUND;
    for (const [field, sent, expected, what] of [
      ['customerId', input.customerId, invoice.customerId, 'customer'],
      ['branchId', input.branchId, invoice.branchId, 'branch'],
      [
        'warehouseId',
        sound ? input.warehouseId : undefined,
        invoice.warehouseId,
        'warehouse',
      ],
    ] as const) {
      if (sent !== undefined && sent !== expected) {
        throw badRequest(
          `${field} must be the invoice's ${what}`,
          ErrorCode.BAD_REQUEST,
          field,
        );
      }
    }
    await assertExists(this.prisma.customer, 'customerId', invoice.customerId);
    await assertExists(this.prisma.branch, 'branchId', invoice.branchId);
    if (sound) {
      await assertWarehouseInBranch(
        this.prisma,
        invoice.warehouseId,
        invoice.branchId,
      );
    }

    const lineRows: Prisma.SalesReturnLineCreateWithoutSalesReturnInput[] =
      await Promise.all(
        input.lines.map((line, i) =>
          inLine(i, () => {
            const source = invoice.lines.find(
              (l) => l.id === line.salesInvoiceLineId,
            );
            if (!source) {
              throw badRequest(
                'salesInvoiceLineId is not a line of salesInvoiceId',
                ErrorCode.BAD_REQUEST,
                'salesInvoiceLineId',
              );
            }
            const quantity = new Prisma.Decimal(line.quantity);
            const unitPrice = q4(source.lineTotal.div(source.quantity));
            return {
              salesInvoiceLine: { connect: { id: source.id } },
              product: { connect: { id: source.productId } },
              itemUnit: { connect: { id: source.itemUnitId } },
              unitFactor: source.unitFactor,
              quantity,
              baseQuantity: q4(quantity.mul(source.unitFactor)),
              unitPrice,
              lineTotal: calcLine(quantity, unitPrice),
              // Week 9 decision 6: the invoice line's rate (its snapshot)
              taxPercent: source.taxPercent,
              stockUnitCost: source.stockUnitCost,
              notes: line.notes ?? null,
            };
          }),
        ),
      );
    await this.assertQuantities(
      this.prisma,
      invoice.lines,
      input.lines,
      excludeReturnId,
    );

    // totals: the same share of discount as on the invoice, and every line
    // with its invoice line's rate (calcDocumentTotals, Week 9)
    const taxLines = lineRows.map((l) => ({
      lineTotal: l.lineTotal as Prisma.Decimal,
      taxPercent: l.taxPercent as Prisma.Decimal,
    }));
    const { subTotal } = calcDocumentTotals(taxLines);
    const discountValue = invoice.subTotal.gt(0)
      ? m2(subTotal.mul(invoice.discountValue).div(invoice.subTotal))
      : ZERO;
    const t = calcDocumentTotals(taxLines, undefined, discountValue);
    const totals = {
      subTotal: t.subTotal,
      discountValue: t.discountValue,
      taxPercent: t.taxPercent,
      taxValue: t.taxValue,
      netTotal: t.netTotal,
    };
    const refundAmount = new Prisma.Decimal(input.refundAmount ?? 0);
    if (refundAmount.gt(totals.netTotal)) {
      throw badRequest(
        `refundAmount must not be more than netTotal (${totals.netTotal.toString()})`,
        ErrorCode.BAD_REQUEST,
        'refundAmount',
      );
    }

    return {
      header: {
        returnDate: input.returnDate,
        condition: input.condition,
        reason: input.reason,
        salesInvoiceId: invoice.id,
        customerId: invoice.customerId,
        branchId: invoice.branchId,
        warehouseId: invoice.warehouseId,
        ...totals,
        discountPercent: invoice.discountPercent,
        refundAmount,
        notes: input.notes,
      },
      lineRows,
    };
  }

  /**
   * The warehouse of a return: the invoice's (SOUND), or the branch's
   * damaged-goods warehouse (DAMAGED, Week 8 Task 2; made now when the branch
   * has none yet). `sent` = the warehouseId of the request: with DAMAGED it
   * must be that warehouse, else 400 field warehouseId (and, the transaction
   * being rolled back, no warehouse is made).
   */
  private async returnWarehouse(
    tx: Tx,
    header: {
      condition: ReturnCondition;
      branchId: string;
      warehouseId: string;
    },
    sent: string | undefined,
    user: AuthUser,
  ): Promise<string> {
    if (header.condition !== ReturnCondition.DAMAGED) return header.warehouseId;
    const warehouseId = await damagedWarehouseId(
      tx,
      header.branchId,
      user,
      this.audit,
    );
    if (sent !== undefined && sent !== warehouseId) {
      throw badRequest(
        "warehouseId must be the branch's damaged-goods warehouse",
        ErrorCode.BAD_REQUEST,
        'warehouseId',
      );
    }
    return warehouseId;
  }

  // ------------------------------------------------------------ CRUD

  /** POST /sales-returns: a new DRAFT return (no stock effect yet). */
  async create(dto: CreateSalesReturnDto, user: AuthUser) {
    const userId = user.sub;
    const built = await this.build(
      {
        returnDate: toDate(dto.returnDate),
        condition: dto.condition ?? ReturnCondition.SOUND,
        reason: dto.reason ?? null,
        salesInvoiceId: dto.salesInvoiceId,
        customerId: dto.customerId,
        branchId: dto.branchId,
        warehouseId: dto.warehouseId,
        refundAmount: dto.refundAmount,
        notes: dto.notes ?? null,
        lines: dto.lines,
      },
      user,
    );
    const { id } = await this.prisma.$transaction(async (tx) => {
      const warehouseId = await this.returnWarehouse(
        tx,
        built.header,
        dto.warehouseId,
        user,
      );
      const code = await this.numbering.next(tx, 'SR', built.header.returnDate);
      const created = await tx.salesReturn.create({
        data: {
          ...built.header,
          warehouseId,
          code,
          createdBy: userId,
          lines: { create: built.lineRows },
        },
        select: { id: true, code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'SalesReturn',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok('Sales return created successfully', await this.getDetail(id));
  }

  /** GET /sales-returns: filters, newest first, paginated. */
  async findAll(query: SalesReturnQueryDto, user: AuthUser) {
    const where: Prisma.SalesReturnWhereInput = {
      deletedAt: null,
      customerId: query.customerId,
      salesInvoiceId: query.salesInvoiceId,
      status: query.status,
      condition: query.condition,
      returnDate: dateFilter(query.dateFrom, query.dateTo),
      ...branchWhere(user),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.salesReturn.findMany({
        where,
        include: listInclude,
        orderBy: [{ returnDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.salesReturn.count({ where }),
    ]);
    return ok(
      'Sales returns returned successfully',
      paginated(items, total, query),
    );
  }

  /** GET /sales-returns/:id: header + lines + the original invoice. */
  async findOne(id: string, user: AuthUser) {
    await this.getActive(id, user);
    return ok('Sales return returned successfully', await this.getDetail(id));
  }

  /**
   * PATCH /sales-returns/:id: DRAFT only. The request is merged with what is
   * saved and the WHOLE return is checked and computed again (like a
   * create). "lines", when sent, REPLACES all lines.
   */
  async update(id: string, dto: UpdateSalesReturnDto, user: AuthUser) {
    const userId = user.sub;
    const current = await this.getActive(id, user);
    if (current.status !== DocumentStatus.DRAFT) {
      throw invalidStatus(
        `This return is ${current.status}: only a DRAFT return can be edited`,
      );
    }
    const built = await this.build(
      {
        returnDate: dto.returnDate
          ? toDate(dto.returnDate)
          : current.returnDate,
        condition: dto.condition ?? current.condition,
        reason: dto.reason !== undefined ? dto.reason : current.reason,
        salesInvoiceId: dto.salesInvoiceId ?? current.salesInvoiceId,
        // customer / branch / warehouse always follow the invoice (a DAMAGED
        // return: the damaged-goods warehouse); a value sent is only checked
        customerId: dto.customerId,
        branchId: dto.branchId,
        warehouseId: dto.warehouseId,
        refundAmount:
          dto.refundAmount !== undefined
            ? dto.refundAmount
            : current.refundAmount,
        notes: dto.notes !== undefined ? dto.notes : current.notes,
        lines:
          dto.lines ??
          current.lines.map((l) => ({
            salesInvoiceLineId: l.salesInvoiceLineId,
            quantity: l.quantity,
            notes: l.notes,
          })),
      },
      user,
      id,
    );

    await this.prisma.$transaction(async (tx) => {
      // Re-check DRAFT INSIDE the transaction (locks the row).
      const claimed = await tx.salesReturn.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: { modifiedBy: userId },
      });
      if (claimed.count === 0) {
        throw invalidStatus('Only a DRAFT return can be edited');
      }
      const before = await tx.salesReturn.findUniqueOrThrow({
        where: { id },
        include: { _count: { select: { lines: true } } },
      });
      const warehouseId = await this.returnWarehouse(
        tx,
        built.header,
        dto.warehouseId,
        user,
      );
      const after = await tx.salesReturn.update({
        where: { id },
        data: {
          ...built.header,
          warehouseId,
          lines: { deleteMany: {}, create: built.lineRows },
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'SalesReturn',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: auditChangesWithLines(
          before,
          after,
          before._count.lines,
          built.lineRows.length,
        ),
      });
    });
    return ok('Sales return updated successfully', await this.getDetail(id));
  }

  /** DELETE /sales-returns/:id: soft delete, DRAFT only. */
  async remove(id: string, user: AuthUser) {
    const current = await this.getActive(id, user);
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.salesReturn.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: { deletedAt: new Date() },
      });
      if (deleted.count === 0) {
        throw invalidStatus(
          'Only a DRAFT return can be deleted (cancel a POSTED return instead)',
        );
      }
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'SalesReturn',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
      });
    });
    return ok('Sales return deleted successfully', null);
  }

  // ------------------------------------------------------------ post / cancel

  /**
   * POST /sales-returns/:id/post  (ترحيل) - the goods COME BACK. ONE transaction:
   * 1. DRAFT -> POSTED with a conditional update (twice -> 409 INVALID_STATUS).
   * 2. Lock the invoice row (SELECT ... FOR UPDATE), so the invoice's cancel
   *    or another return's post waits; check the invoice is still POSTED and
   *    check the quantities AGAIN (another return may have been posted since
   *    this draft was saved).
   * 3. Each STOCK line (sorted by productId = same lock order everywhere):
   *    StockService.stockIn (SALE_RETURN) at the line's stockUnitCost = the
   *    cost the goods LEFT with (not today's average). Save
   *      lineCost  = movement.totalCost (baseQuantity x stockUnitCost, 2 dp)
   *    and the header totalCost = the sum of lineCost.
   *    SERVICE lines: no stock, lineCost 0.
   * Example: 1 carton (12 brushes) of SI-2026-000001 -> SALE_RETURN +12 at
   * 10.6818, lineCost = totalCost = 128.18.
   * Last step: the journal entry (JournalService.recordDocument, Week 4).
   */
  async post(id: string, user: AuthUser) {
    const userId = user.sub;
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.salesReturn.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: {
          status: DocumentStatus.POSTED,
          postedBy: userId,
          postedDate: new Date(),
        },
      });
      if (claimed.count === 0) {
        const current = await this.getActive(id, user); // 404 if missing / not in scope
        throw invalidStatus(
          `This return is ${current.status}: only a DRAFT return can be posted`,
        );
      }
      const ret = await tx.salesReturn.findUniqueOrThrow({
        where: { id },
        include: {
          lines: { include: { product: true }, orderBy: { id: 'asc' } },
        },
      });

      await tx.$executeRaw`SELECT 1 FROM "SalesInvoice" WHERE "id" = ${ret.salesInvoiceId} FOR UPDATE`;
      const invoice = await tx.salesInvoice.findUniqueOrThrow({
        where: { id: ret.salesInvoiceId },
        include: { lines: true },
      });
      if (invoice.status !== DocumentStatus.POSTED || invoice.deletedAt) {
        throw notPosted(invoice.status);
      }
      assertNotBefore(
        ret.returnDate,
        invoice.invoiceDate,
        'returnDate',
        'invoiceDate',
      );
      await this.assertQuantities(tx, invoice.lines, ret.lines, ret.id);
      await assertExists(tx.inventory, 'warehouseId', ret.warehouseId);

      const ordered = ret.lines
        .map((line, index) => ({ line, index }))
        .sort(
          (a, b) =>
            a.line.productId.localeCompare(b.line.productId) ||
            a.line.id.localeCompare(b.line.id),
        );
      let totalCost = ZERO;
      for (const { line, index } of ordered) {
        if (line.product.itemType === ItemType.SERVICE) continue;
        const { movement } = await inLine(index, () =>
          this.stock.stockIn(tx, {
            productId: line.productId,
            warehouseId: ret.warehouseId,
            quantity: line.baseQuantity,
            unitCost: line.stockUnitCost, // the cost it left with
            type: StockMovementType.SALE_RETURN,
            userId,
            sourceType: 'SR',
            sourceId: ret.id,
            sourceLineId: line.id,
            sourceCode: ret.code,
          }),
        );
        const lineCost = movement!.totalCost;
        await tx.salesReturnLine.update({
          where: { id: line.id },
          data: { lineCost },
        });
        totalCost = totalCost.plus(lineCost);
      }
      await tx.salesReturn.update({
        where: { id },
        data: { totalCost },
      });
      // Week 4: the entry, last step, same transaction (rule 3).
      await this.journal.recordDocument(tx, 'SR', id, userId);
      await this.audit.log(tx, {
        user,
        action: AuditAction.POST,
        entityType: 'SalesReturn',
        entityId: id,
        entityCode: ret.code,
        branchId: ret.branchId,
      });
    });
    return ok('Sales return posted successfully', await this.getDetail(id));
  }

  /**
   * POST /sales-returns/:id/cancel  (إلغاء) - ONE transaction:
   * 1. POSTED -> CANCELLED (+ cancelledBy / cancelledDate); not POSTED -> 409.
   * 2. Every SALE_RETURN movement of this return is taken out again with
   *    StockService.stockOut (SALE_RETURN_CANCEL), same quantity. If the
   *    goods were sold again in the meantime -> 400 INSUFFICIENT_STOCK
   *    (field lines.N.quantity) and NOTHING changes.
   * Totals, lineCost and totalCost stay as they were (history).
   * Last step: the entry is reversed (JournalService.reverseDocument, Week 4).
   */
  async cancel(id: string, user: AuthUser) {
    const userId = user.sub;
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.salesReturn.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.POSTED,
          ...branchWhere(user),
        },
        data: {
          status: DocumentStatus.CANCELLED,
          cancelledBy: userId,
          cancelledDate: new Date(),
        },
      });
      if (claimed.count === 0) {
        const current = await this.getActive(id, user); // 404 if missing / not in scope
        throw invalidStatus(
          `This return is ${current.status}: only a POSTED return can be cancelled`,
        );
      }
      const ret = await tx.salesReturn.findUniqueOrThrow({
        where: { id },
        include: { lines: { select: { id: true }, orderBy: { id: 'asc' } } },
      });
      const movements = await tx.stockMovement.findMany({
        where: {
          sourceType: 'SR',
          sourceId: id,
          type: StockMovementType.SALE_RETURN,
        },
        orderBy: [{ productId: 'asc' }, { id: 'asc' }],
      });
      for (const movement of movements) {
        const index = ret.lines.findIndex(
          (l) => l.id === movement.sourceLineId,
        );
        await inLine(index, () =>
          this.stock.stockOut(tx, {
            productId: movement.productId,
            warehouseId: movement.warehouseId,
            quantity: movement.quantity, // SALE_RETURN is positive
            type: StockMovementType.SALE_RETURN_CANCEL,
            userId,
            sourceType: 'SR',
            sourceId: ret.id,
            sourceLineId: movement.sourceLineId ?? undefined,
            sourceCode: ret.code,
          }),
        );
      }
      // Week 4: reverse the entry, last step, same transaction (rule 4).
      await this.journal.reverseDocument(tx, 'SR', id, userId);
      await this.audit.log(tx, {
        user,
        action: AuditAction.CANCEL,
        entityType: 'SalesReturn',
        entityId: id,
        entityCode: ret.code,
        branchId: ret.branchId,
      });
    });
    return ok('Sales return cancelled successfully', await this.getDetail(id));
  }
}
