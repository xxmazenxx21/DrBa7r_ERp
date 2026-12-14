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
  StockMovementType,
} from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { ProductUnitsService } from '../product-units/product-units.service';
import { StockService } from '../stock/stock.service';
import { JournalService } from '../journal/journal.service';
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
import {
  calcDocumentTotals,
  lineRates,
  patchHeaderRate,
  withTaxes,
} from '../utils/document/document-tax';
import {
  assertNotBefore,
  assertWarehouseInBranch,
  dateFilter,
  headerDiscount,
  inLine,
  invalidStatus,
  resolveLines,
  toDate,
} from '../utils/document/document-lines';
import { CreatePurchaseReturnDto } from './dto/create-purchase-return.dto';
import { UpdatePurchaseReturnDto } from './dto/update-purchase-return.dto';
import { PurchaseReturnQueryDto } from './dto/purchase-return-query.dto';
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
  purchaseInvoiceLineId?: string | null;
  productId?: string | null;
  itemUnitId?: string | null;
  quantity: DecimalInput;
  unitCost?: DecimalInput | null;
  taxPercent?: DecimalInput | null; // not linked: the line's own rate (Week 9)
  notes?: string | null;
}

interface ReturnInput {
  returnDate: Date;
  reason: string | null;
  purchaseInvoiceId: string | null;
  supplierId?: string;
  branchId?: string;
  warehouseId?: string;
  discountPercent?: DecimalInput | null;
  discountValue?: DecimalInput | null;
  // not linked: the header rate a line without its own falls back on (create:
  // the one sent; PATCH: patchHeaderRate(sent, stored)) before the product's
  taxPercent?: DecimalInput | null;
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
  supplier: { select: { id: true, code: true, name: true } },
  branch: { select: { id: true, code: true, name: true } },
  warehouse: { select: { id: true, name: true } },
  purchaseInvoice: { select: { id: true, code: true } },
  _count: { select: { lines: true } },
} satisfies Prisma.PurchaseReturnInclude;

const user = { select: { id: true, username: true } };
const detailInclude = {
  supplier: { select: { id: true, code: true, name: true } },
  branch: { select: { id: true, code: true, name: true } },
  warehouse: { select: { id: true, name: true } },
  purchaseInvoice: {
    select: {
      id: true,
      code: true,
      invoiceDate: true,
      status: true,
      supplierInvoiceNumber: true,
    },
  },
  createdByUser: user,
  modifiedByUser: user,
  postedByUser: user,
  cancelledByUser: user,
  lines: {
    include: {
      product: { select: { id: true, code: true, name: true, itemType: true } },
      itemUnit: { select: { id: true, code: true, name: true } },
      purchaseInvoiceLine: {
        select: { id: true, quantity: true, unitCost: true, lineTotal: true },
      },
    },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.PurchaseReturnInclude;

const badRequest = (
  message: string | string[],
  code: ErrorCode,
  field: string | null,
) => new BadRequestException(errorBody(400, message, code, field));

@Injectable()
export class PurchaseReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly productUnits: ProductUnitsService,
    private readonly stock: StockService,
    private readonly journal: JournalService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ helpers

  /** The return, if it exists AND is in the user's branch scope (else 404). */
  private async getActive(id: string, user: AuthUser) {
    const ret = await this.prisma.purchaseReturn.findFirst({
      where: { id, deletedAt: null, ...branchWhere(user) },
      include: { lines: { orderBy: { id: 'asc' } } },
    });
    if (!ret) {
      throw new NotFoundException(`Purchase return with id ${id} not found`);
    }
    return ret;
  }

  /** The answer of ONE return: + taxes (Week 9, never stored). */
  private async getDetail(id: string) {
    return withTaxes(
      await this.prisma.purchaseReturn.findFirstOrThrow({
        where: { id, deletedAt: null },
        include: detailInclude,
      }),
    );
  }

  /**
   * What was already returned per invoice line: the sum of the quantities of
   * POSTED (not deleted) return lines that point to it. `excludeReturnId`:
   * leave out this return (it is being posted right now).
   */
  private async returnedPerLine(
    db: Tx,
    invoiceLineIds: string[],
    excludeReturnId?: string,
  ): Promise<Map<string, Prisma.Decimal>> {
    const rows = await db.purchaseReturnLine.groupBy({
      by: ['purchaseInvoiceLineId'],
      where: {
        purchaseInvoiceLineId: { in: invoiceLineIds },
        purchaseReturn: {
          status: DocumentStatus.POSTED,
          deletedAt: null,
          ...(excludeReturnId && { id: { not: excludeReturnId } }),
        },
      },
      _sum: { quantity: true },
    });
    return new Map(
      rows.map((r) => [r.purchaseInvoiceLineId!, r._sum.quantity ?? ZERO]),
    );
  }

  /**
   * THE return rule: for every invoice line,
   *   quantity in this return <= bought - already returned (POSTED returns)
   * otherwise 400 QUANTITY_EXCEEDED. Several lines of this return pointing to
   * the same invoice line are added together. Checked when the return is
   * saved AND again when it is posted (inside the posting transaction),
   * because two draft returns can point to the same line.
   */
  private async assertQuantities(
    db: Tx,
    invoiceLines: InvoiceLineQty[],
    lines: { purchaseInvoiceLineId?: string | null; quantity: DecimalInput }[],
    excludeReturnId?: string,
  ) {
    const requested = new Map<
      string,
      { total: Prisma.Decimal; index: number }
    >();
    lines.forEach((line, index) => {
      if (!line.purchaseInvoiceLineId) return;
      const prev = requested.get(line.purchaseInvoiceLineId);
      requested.set(line.purchaseInvoiceLineId, {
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
      const bought = invoiceLines.find((l) => l.id === lineId)!.quantity;
      const already = returned.get(lineId) ?? ZERO;
      const left = bought.minus(already);
      if (total.gt(left)) {
        throw badRequest(
          `Only ${left.toString()} can still be returned on this invoice line (bought ${bought.toString()}, already returned ${already.toString()})`,
          ErrorCode.QUANTITY_EXCEEDED,
          `lines.${index}.quantity`,
        );
      }
    }
  }

  /**
   * Checks a whole return and computes everything to save
   * (used by create and update).
   *
   * LINKED to an invoice (purchaseInvoiceId):
   *   - the invoice must be POSTED; supplier = the invoice's;
   *     branch / warehouse default to the invoice's
   *   - every line points to one of its lines (purchaseInvoiceLineId); product,
   *     unit and factor come from that line, unitCost = its lineTotal / quantity
   *   - quantities: see assertQuantities
   *   - every line's taxPercent = its invoice line's (Week 9 decision 6; a
   *     rate sent on a linked line is ignored, like its productId / unitCost)
   *   - discount: the invoice's share (subTotal x invoice discount / invoice
   *     subTotal), as before
   * NOT linked: the user sends supplier, branch, warehouse, product, unit,
   *   price and discount himself (like an invoice); every line's rate =
   *   lineRates(the line's, input.taxPercent, the product's) (decision 3).
   * Totals: calcDocumentTotals; the header taxPercent = the lines' common
   * rate, or null when they differ.
   */
  private async build(
    input: ReturnInput,
    user: AuthUser,
    excludeReturnId?: string,
  ) {
    const invoice = input.purchaseInvoiceId
      ? await this.prisma.purchaseInvoice.findFirst({
          where: { id: input.purchaseInvoiceId, deletedAt: null },
          include: { lines: true },
        })
      : null;
    if (input.purchaseInvoiceId && !invoice)
      throw doesNotExist('purchaseInvoiceId');
    // Branch scope (Week 5 Task 4): a linked return is in its invoice's branch.
    if (invoice) {
      assertBranchInScope(user, invoice.branchId, 'purchaseInvoiceId');
    }
    if (invoice && invoice.status !== DocumentStatus.POSTED) {
      throw badRequest(
        `purchaseInvoiceId must be a POSTED invoice (this one is ${invoice.status})`,
        ErrorCode.BAD_REQUEST,
        'purchaseInvoiceId',
      );
    }
    // Week 4 decision 18: a linked return can't be dated before its invoice.
    if (invoice) {
      assertNotBefore(
        input.returnDate,
        invoice.invoiceDate,
        'returnDate',
        'invoiceDate',
      );
    }
    if (
      invoice &&
      input.supplierId &&
      input.supplierId !== invoice.supplierId
    ) {
      throw badRequest(
        "supplierId must be the invoice's supplier",
        ErrorCode.BAD_REQUEST,
        'supplierId',
      );
    }

    const supplierId = input.supplierId ?? invoice?.supplierId;
    const branchId = input.branchId ?? invoice?.branchId;
    const warehouseId = input.warehouseId ?? invoice?.warehouseId;
    for (const [field, value] of [
      ['supplierId', supplierId],
      ['branchId', branchId],
      ['warehouseId', warehouseId],
    ] as const) {
      if (!value) {
        throw badRequest(
          [
            `${field} is required for a return that is not linked to an invoice`,
          ],
          ErrorCode.VALIDATION_FAILED,
          field,
        );
      }
    }
    assertBranchInScope(user, branchId);
    await assertExists(this.prisma.supplier, 'supplierId', supplierId!);
    await assertExists(this.prisma.branch, 'branchId', branchId!);
    await assertWarehouseInBranch(this.prisma, warehouseId!, branchId!);

    let lineRows: Prisma.PurchaseReturnLineCreateWithoutPurchaseReturnInput[];
    if (invoice) {
      lineRows = await Promise.all(
        input.lines.map((line, i) =>
          inLine(i, () => {
            if (!line.purchaseInvoiceLineId) {
              throw badRequest(
                [
                  `lines.${i}.purchaseInvoiceLineId is required for a return linked to an invoice`,
                ],
                ErrorCode.VALIDATION_FAILED,
                'purchaseInvoiceLineId',
              );
            }
            const source = invoice.lines.find(
              (l) => l.id === line.purchaseInvoiceLineId,
            );
            if (!source) {
              throw badRequest(
                'purchaseInvoiceLineId is not a line of purchaseInvoiceId',
                ErrorCode.BAD_REQUEST,
                'purchaseInvoiceLineId',
              );
            }
            const quantity = new Prisma.Decimal(line.quantity);
            const unitCost = q4(source.lineTotal.div(source.quantity));
            return {
              purchaseInvoiceLine: { connect: { id: source.id } },
              product: { connect: { id: source.productId } },
              itemUnit: { connect: { id: source.itemUnitId } },
              unitFactor: source.unitFactor,
              quantity,
              baseQuantity: q4(quantity.mul(source.unitFactor)),
              unitCost,
              lineTotal: calcLine(quantity, unitCost),
              // Week 9 decision 6: the invoice line's rate (its snapshot)
              taxPercent: source.taxPercent,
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
    } else {
      input.lines.forEach((line, i) => {
        if (line.purchaseInvoiceLineId) {
          throw badRequest(
            [
              `lines.${i}.purchaseInvoiceLineId is only for a return linked to an invoice (send purchaseInvoiceId)`,
            ],
            ErrorCode.VALIDATION_FAILED,
            `lines.${i}.purchaseInvoiceLineId`,
          );
        }
        for (const field of ['productId', 'itemUnitId', 'unitCost'] as const) {
          if (line[field] === undefined || line[field] === null) {
            throw badRequest(
              [
                `lines.${i}.${field} is required for a return that is not linked to an invoice`,
              ],
              ErrorCode.VALIDATION_FAILED,
              `lines.${i}.${field}`,
            );
          }
        }
      });
      const resolved = await resolveLines(
        this.prisma,
        this.productUnits,
        input.lines.map((l) => ({
          productId: l.productId!,
          itemUnitId: l.itemUnitId!,
          quantity: l.quantity,
          price: l.unitCost!,
        })),
      );
      const rates = lineRates(
        input.lines,
        input.taxPercent,
        resolved.map((r) => r.product),
      );
      lineRows = input.lines.map((l, i) => ({
        product: { connect: { id: l.productId! } },
        itemUnit: { connect: { id: l.itemUnitId! } },
        unitFactor: resolved[i].unitFactor,
        quantity: l.quantity,
        baseQuantity: resolved[i].baseQuantity,
        unitCost: l.unitCost!,
        lineTotal: resolved[i].lineTotal,
        taxPercent: rates[i],
        notes: l.notes ?? null,
      }));
    }

    // totals (calcDocumentTotals, Week 9: every line with its own rate)
    const taxLines = lineRows.map((l) => ({
      lineTotal: l.lineTotal as Prisma.Decimal,
      taxPercent: l.taxPercent as DecimalInput,
    }));
    let t: ReturnType<typeof calcDocumentTotals>;
    let discountPercent: DecimalInput;
    if (invoice) {
      // the same share of discount as on the invoice
      const { subTotal } = calcDocumentTotals(taxLines);
      const discountValue = invoice.subTotal.gt(0)
        ? m2(subTotal.mul(invoice.discountValue).div(invoice.subTotal))
        : ZERO;
      t = calcDocumentTotals(taxLines, undefined, discountValue);
      discountPercent = invoice.discountPercent;
    } else {
      const discount = headerDiscount(
        input.discountPercent,
        input.discountValue,
      );
      t = calcDocumentTotals(taxLines, discount.percent, discount.value);
      discountPercent = discount.percent ?? 0;
    }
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
        reason: input.reason,
        purchaseInvoiceId: invoice?.id ?? null,
        supplierId: supplierId!,
        branchId: branchId!,
        warehouseId: warehouseId!,
        ...totals,
        discountPercent,
        refundAmount,
        notes: input.notes,
      },
      lineRows,
    };
  }

  // ------------------------------------------------------------ CRUD

  /** POST /purchase-returns: a new DRAFT return (no stock effect yet). */
  async create(dto: CreatePurchaseReturnDto, user: AuthUser) {
    const userId = user.sub;
    const built = await this.build(
      {
        returnDate: toDate(dto.returnDate),
        reason: dto.reason ?? null,
        purchaseInvoiceId: dto.purchaseInvoiceId ?? null,
        supplierId: dto.supplierId,
        branchId: dto.branchId,
        warehouseId: dto.warehouseId,
        discountPercent: dto.discountPercent,
        discountValue: dto.discountValue,
        taxPercent: dto.taxPercent,
        refundAmount: dto.refundAmount,
        notes: dto.notes ?? null,
        lines: dto.lines,
      },
      user,
    );
    const { id } = await this.prisma.$transaction(async (tx) => {
      const code = await this.numbering.next(tx, 'PR', built.header.returnDate);
      const created = await tx.purchaseReturn.create({
        data: {
          ...built.header,
          code,
          createdBy: userId,
          lines: { create: built.lineRows },
        },
        select: { id: true, code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.CREATE,
        entityType: 'PurchaseReturn',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok('Purchase return created successfully', await this.getDetail(id));
  }

  /** GET /purchase-returns: filters, newest first, paginated. */
  async findAll(query: PurchaseReturnQueryDto, user: AuthUser) {
    const where: Prisma.PurchaseReturnWhereInput = {
      deletedAt: null,
      supplierId: query.supplierId,
      purchaseInvoiceId: query.purchaseInvoiceId,
      status: query.status,
      returnDate: dateFilter(query.dateFrom, query.dateTo),
      ...branchWhere(user),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.purchaseReturn.findMany({
        where,
        include: listInclude,
        orderBy: [{ returnDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.purchaseReturn.count({ where }),
    ]);
    return ok(
      'Purchase returns returned successfully',
      paginated(items, total, query),
    );
  }

  /** GET /purchase-returns/:id: header + lines + the original invoice. */
  async findOne(id: string, user: AuthUser) {
    await this.getActive(id, user);
    return ok(
      'Purchase return returned successfully',
      await this.getDetail(id),
    );
  }

  /**
   * PATCH /purchase-returns/:id: DRAFT only. The request is merged with what
   * is saved and the WHOLE return is checked and computed again (like a
   * create). "lines", when sent, REPLACES all lines.
   */
  async update(id: string, dto: UpdatePurchaseReturnDto, user: AuthUser) {
    const userId = user.sub;
    const current = await this.getActive(id, user);
    if (current.status !== DocumentStatus.DRAFT) {
      throw invalidStatus(
        `This return is ${current.status}: only a DRAFT return can be edited`,
      );
    }
    // a new invoice brings its own supplier / branch / warehouse defaults
    const relinked = dto.purchaseInvoiceId !== undefined;
    const keep = <T>(value: T | undefined, saved: T) =>
      value !== undefined ? value : relinked ? undefined : saved;

    const built = await this.build(
      {
        returnDate: dto.returnDate
          ? toDate(dto.returnDate)
          : current.returnDate,
        reason: dto.reason !== undefined ? dto.reason : current.reason,
        purchaseInvoiceId: relinked
          ? (dto.purchaseInvoiceId ?? null)
          : current.purchaseInvoiceId,
        supplierId: keep(dto.supplierId, current.supplierId),
        branchId: keep(dto.branchId, current.branchId),
        warehouseId: keep(dto.warehouseId, current.warehouseId),
        discountPercent:
          dto.discountPercent !== undefined
            ? dto.discountPercent
            : dto.discountValue !== undefined
              ? 0
              : current.discountPercent,
        discountValue:
          dto.discountValue !== undefined
            ? dto.discountValue
            : current.discountValue,
        // Week 9: a PATCH line without its own rate -> the header sent now,
        // else the STORED header (if not null), else the product's
        taxPercent: patchHeaderRate(dto.taxPercent, current.taxPercent),
        refundAmount:
          dto.refundAmount !== undefined
            ? dto.refundAmount
            : current.refundAmount,
        notes: dto.notes !== undefined ? dto.notes : current.notes,
        lines:
          dto.lines ??
          current.lines.map((l) => ({
            purchaseInvoiceLineId: l.purchaseInvoiceLineId,
            productId: l.productId,
            itemUnitId: l.itemUnitId,
            quantity: l.quantity,
            unitCost: l.unitCost,
            // Week 9: no lines sent -> the stored line rates, or the header
            // rate sent now for every line (the old meaning)
            taxPercent:
              dto.taxPercent !== undefined ? dto.taxPercent : l.taxPercent,
            notes: l.notes,
          })),
      },
      user,
      id,
    );

    await this.prisma.$transaction(async (tx) => {
      // Re-check DRAFT INSIDE the transaction (locks the row).
      const claimed = await tx.purchaseReturn.updateMany({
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
      const before = await tx.purchaseReturn.findUniqueOrThrow({
        where: { id },
        include: { _count: { select: { lines: true } } },
      });
      const after = await tx.purchaseReturn.update({
        where: { id },
        data: {
          ...built.header,
          lines: { deleteMany: {}, create: built.lineRows },
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'PurchaseReturn',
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
    return ok('Purchase return updated successfully', await this.getDetail(id));
  }

  /** DELETE /purchase-returns/:id: soft delete, DRAFT only. */
  async remove(id: string, user: AuthUser) {
    const current = await this.getActive(id, user);
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.purchaseReturn.updateMany({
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
        entityType: 'PurchaseReturn',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
      });
    });
    return ok('Purchase return deleted successfully', null);
  }

  // ------------------------------------------------------------ post / cancel

  /**
   * POST /purchase-returns/:id/post  (ترحيل) - all in ONE transaction:
   * 1. DRAFT -> POSTED with a conditional update (twice -> 409 INVALID_STATUS).
   * 2. Linked: lock the invoice row (so its cancel, or another return, waits),
   *    check it is still POSTED, and check the quantities AGAIN (another
   *    return may have been posted since this draft was saved).
   * 3. Each STOCK line (sorted by productId): StockService.stockOut
   *    (PURCHASE_RETURN) - the goods leave at the CURRENT average cost and
   *    the average does not change. Not enough stock -> 400 INSUFFICIENT_STOCK
   *    and nothing is posted.
   * Last step: the journal entry (JournalService.recordDocument, Week 4).
   */
  async post(id: string, user: AuthUser) {
    const userId = user.sub;
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.purchaseReturn.updateMany({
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
      const ret = await tx.purchaseReturn.findUniqueOrThrow({
        where: { id },
        include: {
          lines: { include: { product: true }, orderBy: { id: 'asc' } },
        },
      });

      if (ret.purchaseInvoiceId) {
        await tx.$executeRaw`SELECT 1 FROM "PurchaseInvoice" WHERE "id" = ${ret.purchaseInvoiceId} FOR UPDATE`;
        const invoice = await tx.purchaseInvoice.findUniqueOrThrow({
          where: { id: ret.purchaseInvoiceId },
          include: { lines: true },
        });
        if (invoice.status !== DocumentStatus.POSTED || invoice.deletedAt) {
          throw badRequest(
            `purchaseInvoiceId must be a POSTED invoice (this one is ${invoice.status})`,
            ErrorCode.BAD_REQUEST,
            'purchaseInvoiceId',
          );
        }
        assertNotBefore(
          ret.returnDate,
          invoice.invoiceDate,
          'returnDate',
          'invoiceDate',
        );
        await this.assertQuantities(tx, invoice.lines, ret.lines, ret.id);
      }
      await assertExists(tx.inventory, 'warehouseId', ret.warehouseId);

      const ordered = ret.lines
        .map((line, index) => ({ line, index }))
        .sort(
          (a, b) =>
            a.line.productId.localeCompare(b.line.productId) ||
            a.line.id.localeCompare(b.line.id),
        );
      for (const { line, index } of ordered) {
        if (line.product.itemType === ItemType.SERVICE) continue;
        await inLine(index, () =>
          this.stock.stockOut(tx, {
            productId: line.productId,
            warehouseId: ret.warehouseId,
            quantity: line.baseQuantity,
            type: StockMovementType.PURCHASE_RETURN,
            userId,
            sourceType: 'PR',
            sourceId: ret.id,
            sourceLineId: line.id,
            sourceCode: ret.code,
          }),
        );
      }
      // Week 4: the entry, last step, same transaction (rule 3).
      await this.journal.recordDocument(tx, 'PR', id, userId);
      await this.audit.log(tx, {
        user,
        action: AuditAction.POST,
        entityType: 'PurchaseReturn',
        entityId: id,
        entityCode: ret.code,
        branchId: ret.branchId,
      });
    });
    return ok('Purchase return posted successfully', await this.getDetail(id));
  }

  /**
   * POST /purchase-returns/:id/cancel  (إلغاء) - all in ONE transaction:
   * 1. POSTED -> CANCELLED (+ cancelledBy / cancelledDate); not POSTED -> 409.
   * 2. Every PURCHASE_RETURN movement of this return is put back with
   *    StockService.stockIn (PURCHASE_RETURN_CANCEL) at the SAME cost it left
   *    with (from the StockMovement).
   * Last step: the entry is reversed (JournalService.reverseDocument, Week 4).
   */
  async cancel(id: string, user: AuthUser) {
    const userId = user.sub;
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.purchaseReturn.updateMany({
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
      const ret = await tx.purchaseReturn.findUniqueOrThrow({
        where: { id },
        include: { lines: { select: { id: true }, orderBy: { id: 'asc' } } },
      });
      const movements = await tx.stockMovement.findMany({
        where: {
          sourceType: 'PR',
          sourceId: id,
          type: StockMovementType.PURCHASE_RETURN,
        },
        orderBy: [{ productId: 'asc' }, { id: 'asc' }],
      });
      for (const movement of movements) {
        const index = ret.lines.findIndex(
          (l) => l.id === movement.sourceLineId,
        );
        await inLine(index, () =>
          this.stock.stockIn(tx, {
            productId: movement.productId,
            warehouseId: movement.warehouseId,
            quantity: movement.quantity.negated(),
            unitCost: movement.unitCost,
            type: StockMovementType.PURCHASE_RETURN_CANCEL,
            userId,
            sourceType: 'PR',
            sourceId: ret.id,
            sourceLineId: movement.sourceLineId ?? undefined,
            sourceCode: ret.code,
          }),
        );
      }
      // Week 4: reverse the entry, last step, same transaction (rule 4).
      await this.journal.reverseDocument(tx, 'PR', id, userId);
      await this.audit.log(tx, {
        user,
        action: AuditAction.CANCEL,
        entityType: 'PurchaseReturn',
        entityId: id,
        entityCode: ret.code,
        branchId: ret.branchId,
      });
    });
    return ok(
      'Purchase return cancelled successfully',
      await this.getDetail(id),
    );
  }
}
