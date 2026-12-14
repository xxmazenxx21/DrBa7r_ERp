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
  PaymentType,
  QuotationStatus,
  StockMovementType,
} from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { ProductUnitsService } from '../product-units/product-units.service';
import { StockService } from '../stock/stock.service';
import { JournalService } from '../journal/journal.service';
import { assertNotDamaged } from '../inventory/damaged-warehouse';
import type { AuthUser } from '../guards/auth.guard';
import {
  assertBranchInScope,
  branchWhere,
} from '../utils/permissions/branch-scope';
import { customerBalance } from '../journal/balances';
import { ok } from '../utils/response/response';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { assertExists, doesNotExist } from '../utils/exists/assert-exists';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import { DecimalInput } from '../utils/document/document-totals';
import {
  calcDocumentTotals,
  lineRates,
  patchHeaderRate,
  TaxLine,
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
  ResolvedLine,
  toDate,
} from '../utils/document/document-lines';
import { resolveCurrency } from '../utils/document/document-currency';
import { CreateSalesInvoiceDto } from './dto/create-sales-invoice.dto';
import { UpdateSalesInvoiceDto } from './dto/update-sales-invoice.dto';
import { SalesInvoiceQueryDto } from './dto/sales-invoice-query.dto';
import { AuditService } from '../audit/audit.service';
import { auditChanges, auditChangesWithLines } from '../audit/audit-changes';
import { AuditAction } from '../../generated/prisma/enums.js';

type Tx = Prisma.TransactionClient;
const ZERO = new Prisma.Decimal(0);
const m2 = (v: Prisma.Decimal) =>
  v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

/** What convert-to-invoice sends (ConvertToInvoiceDto of sales-quotations). */
export interface FromQuotationInput {
  paymentType: PaymentType;
  warehouseId?: string;
  invoiceDate: string;
}

/** The sales quotation (with its lines) that becomes an invoice. */
export interface QuotationForInvoice {
  customerId: string;
  branchId: string;
  warehouseId: string | null;
  discountPercent: Prisma.Decimal;
  discountValue: Prisma.Decimal;
  // Week 9 decision 7: no header taxPercent here; every line brings its own.
  notes: string | null;
  lines: {
    productId: string;
    itemUnitId: string;
    quantity: Prisma.Decimal;
    unitPrice: Prisma.Decimal;
    discountPercent: Prisma.Decimal | null;
    discountValue: Prisma.Decimal | null;
    taxPercent: Prisma.Decimal; // the quotation line's rate (Week 9)
    notes: string | null;
  }[];
}

/** A line as the service needs it (from the API or from a quotation). */
interface SalesInvoiceLineInput {
  productId: string;
  itemUnitId: string;
  quantity: DecimalInput;
  unitPrice: DecimalInput;
  discountPercent?: DecimalInput | null;
  discountValue?: DecimalInput | null;
  taxPercent?: DecimalInput | null; // the line's own rate (Week 9), if any
  notes?: string | null;
}

/** A whole invoice as the service needs it (from the API or from a quotation). */
interface SalesInvoiceInput {
  invoiceDate: Date;
  dueDate: Date | null;
  paymentType: PaymentType;
  customerId: string;
  branchId: string;
  warehouseId: string;
  currencyId?: string;
  exchangeRate?: DecimalInput;
  discountPercent?: DecimalInput | null;
  discountValue?: DecimalInput | null;
  taxPercent?: DecimalInput | null; // the header rate SENT (old screens)
  paidAmount?: DecimalInput | null;
  notes: string | null;
  lines: SalesInvoiceLineInput[];
}

const listInclude = {
  customer: { select: { id: true, code: true, name: true } },
  branch: { select: { id: true, code: true, name: true } },
  warehouse: { select: { id: true, name: true } },
  currency: { select: { id: true, code: true, name: true, symbol: true } },
  _count: { select: { lines: true } },
} satisfies Prisma.SalesInvoiceInclude;

const user = { select: { id: true, username: true } };
const detailInclude = {
  customer: { select: { id: true, code: true, name: true } },
  branch: { select: { id: true, code: true, name: true } },
  warehouse: { select: { id: true, name: true } },
  currency: { select: { id: true, code: true, name: true, symbol: true } },
  createdByUser: user,
  modifiedByUser: user,
  postedByUser: user,
  cancelledByUser: user,
  convertedFromQuotation: { select: { id: true, code: true } },
  salesReturns: {
    where: { deletedAt: null },
    select: {
      id: true,
      code: true,
      returnDate: true,
      status: true,
      netTotal: true,
    },
    orderBy: { createdDate: 'asc' },
  },
  lines: {
    include: {
      product: { select: { id: true, code: true, name: true, itemType: true } },
      itemUnit: { select: { id: true, code: true, name: true } },
    },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.SalesInvoiceInclude;

const badRequest = (
  message: string | string[],
  code: ErrorCode,
  field: string,
) => new BadRequestException(errorBody(400, message, code, field));

/**
 * grossProfit (مجمل الربح), computed, never stored:
 *   (subTotal - discountValue) x exchangeRate - totalCost      (2 decimals)
 * = what we sold for (without tax, in the default currency) minus what the
 * goods cost us. null while DRAFT (there is no cost before posting).
 */
const withGrossProfit = <
  T extends {
    status: DocumentStatus;
    subTotal: Prisma.Decimal;
    discountValue: Prisma.Decimal;
    exchangeRate: Prisma.Decimal;
    totalCost: Prisma.Decimal;
  },
>(
  invoice: T,
) => ({
  ...invoice,
  grossProfit:
    invoice.status === DocumentStatus.DRAFT
      ? null
      : m2(
          invoice.subTotal
            .minus(invoice.discountValue)
            .mul(invoice.exchangeRate)
            .minus(invoice.totalCost),
        ),
});

@Injectable()
export class SalesInvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly productUnits: ProductUnitsService,
    private readonly stock: StockService,
    private readonly journal: JournalService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------ helpers

  /** The invoice, if it exists AND is in the user's branch scope (else 404). */
  private async getActive(id: string, user: AuthUser) {
    const invoice = await this.prisma.salesInvoice.findFirst({
      where: { id, deletedAt: null, ...branchWhere(user) },
      include: { lines: { orderBy: { id: 'asc' } } },
    });
    if (!invoice) {
      throw new NotFoundException(`Sales invoice with id ${id} not found`);
    }
    return invoice;
  }

  /** The answer of ONE invoice: + grossProfit + taxes (Week 9, never stored). */
  private async getDetail(id: string) {
    const invoice = await this.prisma.salesInvoice.findFirstOrThrow({
      where: { id, deletedAt: null },
      include: detailInclude,
    });
    return withTaxes(withGrossProfit(invoice));
  }

  /**
   * The rows to save for the lines. taxPercent = rates[i], the line's own rate
   * (Week 9 decision 3, see lineRates): a snapshot, kept even if the
   * product's rate changes later.
   */
  private lineRows(
    lines: SalesInvoiceLineInput[],
    resolved: ResolvedLine[],
    rates: DecimalInput[],
  ) {
    return lines.map((l, i) => ({
      productId: l.productId,
      itemUnitId: l.itemUnitId,
      unitFactor: resolved[i].unitFactor,
      quantity: l.quantity,
      baseQuantity: resolved[i].baseQuantity,
      unitPrice: l.unitPrice,
      discountPercent: l.discountPercent ?? null,
      discountValue: l.discountValue ?? null,
      lineTotal: resolved[i].lineTotal,
      taxPercent: rates[i],
      notes: l.notes ?? null,
      // stockUnitCost / lineCost stay 0 until the invoice is posted
    }));
  }

  /**
   * Totals (calcDocumentTotals, Week 9: every line with its own rate) +
   * paid / remaining:
   *   CASH   -> paidAmount = netTotal
   *   CREDIT -> paidAmount 0..netTotal (default 0)
   *   remainingAmount = netTotal - paidAmount (what the customer still owes)
   * taxPercent = the rate shared by all the lines, or null when they differ
   * (decision 4); the breakdown (taxes) is not saved.
   */
  private totals(
    lines: TaxLine[],
    discountPercent: DecimalInput | null | undefined,
    discountValue: DecimalInput | null | undefined,
    paymentType: PaymentType,
    paidAmount: DecimalInput | null | undefined,
  ) {
    const discount = headerDiscount(discountPercent, discountValue);
    const t = calcDocumentTotals(lines, discount.percent, discount.value);
    const paid =
      paymentType === PaymentType.CASH
        ? t.netTotal
        : new Prisma.Decimal(paidAmount ?? 0);
    if (paid.gt(t.netTotal)) {
      throw badRequest(
        `paidAmount must not be more than netTotal (${t.netTotal.toString()})`,
        ErrorCode.BAD_REQUEST,
        'paidAmount',
      );
    }
    return {
      subTotal: t.subTotal,
      discountPercent: discount.percent ?? 0,
      discountValue: t.discountValue,
      taxPercent: t.taxPercent,
      taxValue: t.taxValue,
      netTotal: t.netTotal,
      paidAmount: paid,
      remainingAmount: t.netTotal.minus(paid),
    };
  }

  /**
   * Checks a whole new invoice and computes everything to save (used by
   * create and createFromQuotation).
   */
  private async build(input: SalesInvoiceInput) {
    await assertExists(this.prisma.customer, 'customerId', input.customerId);
    await assertExists(this.prisma.branch, 'branchId', input.branchId);
    await assertWarehouseInBranch(
      this.prisma,
      input.warehouseId,
      input.branchId,
    );
    await assertNotDamaged(this.prisma, input.warehouseId);
    assertNotBefore(input.dueDate, input.invoiceDate, 'dueDate', 'invoiceDate');
    const currency = await resolveCurrency(
      this.prisma,
      input.currencyId,
      input.exchangeRate,
    );

    const resolved = await resolveLines(
      this.prisma,
      this.productUnits,
      input.lines.map((l) => ({ ...l, price: l.unitPrice })),
    );
    const rates = lineRates(
      input.lines,
      input.taxPercent,
      resolved.map((r) => r.product),
    );
    const totals = this.totals(
      resolved.map((r, i) => ({
        lineTotal: r.lineTotal,
        taxPercent: rates[i],
      })),
      input.discountPercent,
      input.discountValue,
      input.paymentType,
      input.paidAmount,
    );
    return {
      header: {
        invoiceDate: input.invoiceDate,
        dueDate: input.dueDate,
        paymentType: input.paymentType,
        customerId: input.customerId,
        branchId: input.branchId,
        warehouseId: input.warehouseId,
        ...currency,
        ...totals,
        notes: input.notes,
      },
      lineRows: this.lineRows(input.lines, resolved, rates),
    };
  }

  /**
   * Saves a built invoice inside `tx`: takes the next SI number (same
   * transaction, so a failed save doesn't use a number) and creates the
   * header with its lines. Shared by create and createFromQuotation.
   */
  private async insertInvoice(
    tx: Tx,
    built: Awaited<ReturnType<SalesInvoicesService['build']>>,
    user: AuthUser,
  ) {
    const code = await this.numbering.next(tx, 'SI', built.header.invoiceDate);
    const created = await tx.salesInvoice.create({
      data: {
        ...built.header,
        code,
        createdBy: user.sub,
        lines: { create: built.lineRows },
      },
      select: { id: true, code: true, branchId: true },
    });
    await this.audit.log(tx, {
      user,
      action: AuditAction.CREATE,
      entityType: 'SalesInvoice',
      entityId: created.id,
      entityCode: created.code,
      branchId: created.branchId,
    });
    return { id: created.id, code: created.code };
  }

  // ------------------------------------------------------------ CRUD

  /** POST /sales-invoices: a new DRAFT invoice (no stock effect yet). */
  async create(dto: CreateSalesInvoiceDto, user: AuthUser) {
    assertBranchInScope(user, dto.branchId);
    const built = await this.build({
      invoiceDate: toDate(dto.invoiceDate),
      dueDate: dto.dueDate ? toDate(dto.dueDate) : null,
      paymentType: dto.paymentType,
      customerId: dto.customerId,
      branchId: dto.branchId,
      warehouseId: dto.warehouseId,
      currencyId: dto.currencyId,
      exchangeRate: dto.exchangeRate,
      discountPercent: dto.discountPercent,
      discountValue: dto.discountValue,
      taxPercent: dto.taxPercent,
      paidAmount: dto.paidAmount,
      notes: dto.notes ?? null,
      lines: dto.lines,
    });
    const { id } = await this.prisma.$transaction((tx) =>
      this.insertInvoice(tx, built, user),
    );
    return ok('Sales invoice created successfully', await this.getDetail(id));
  }

  /**
   * Used ONLY by convert-to-invoice (no API here): like create, but the data
   * comes from an ACCEPTED sales quotation (customer, branch, lines,
   * discounts, notes; every line with its quotation line's taxPercent, and
   * NO header rate: Week 9 decision 7). Runs in the CALLER's transaction, so the new
   * invoice and the quotation's CONVERTED status are saved together.
   * Currency = the default one (rate 1). dueDate = none (edit the DRAFT).
   * The warehouse: dto.warehouseId if sent, else the quotation's; none at
   * all -> 400 VALIDATION_FAILED field warehouseId. build() re-checks
   * everything (customer, branch, warehouse in the branch, products that
   * were deleted since the quotation -> lines.N.productId).
   */
  async createFromQuotation(
    tx: Tx,
    quotation: QuotationForInvoice,
    dto: FromQuotationInput,
    user: AuthUser,
  ) {
    assertBranchInScope(user, quotation.branchId);
    const warehouseId = dto.warehouseId ?? quotation.warehouseId;
    if (!warehouseId) {
      throw badRequest(
        ['warehouseId is required: the quotation has no warehouse'],
        ErrorCode.VALIDATION_FAILED,
        'warehouseId',
      );
    }
    const built = await this.build({
      invoiceDate: toDate(dto.invoiceDate),
      dueDate: null,
      paymentType: dto.paymentType,
      customerId: quotation.customerId,
      branchId: quotation.branchId,
      warehouseId,
      discountPercent: quotation.discountPercent,
      discountValue: quotation.discountValue,
      notes: quotation.notes,
      lines: quotation.lines.map((l) => ({
        productId: l.productId,
        itemUnitId: l.itemUnitId,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discountPercent: l.discountPercent,
        discountValue: l.discountValue,
        taxPercent: l.taxPercent,
        notes: l.notes,
      })),
    });
    return this.insertInvoice(tx, built, user);
  }

  /** GET /sales-invoices: filters + search, newest first, paginated. */
  async findAll(query: SalesInvoiceQueryDto, user: AuthUser) {
    const search = query.search
      ? { contains: query.search, mode: 'insensitive' as const }
      : undefined;
    const where: Prisma.SalesInvoiceWhereInput = {
      deletedAt: null,
      customerId: query.customerId,
      branchId: query.branchId,
      warehouseId: query.warehouseId,
      status: query.status,
      paymentType: query.paymentType,
      invoiceDate: dateFilter(query.dateFrom, query.dateTo),
      AND: [branchWhere(user)],
      ...(search && {
        OR: [
          { code: search },
          { customer: { name: search } },
          { notes: search },
        ],
      }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.salesInvoice.findMany({
        where,
        include: listInclude,
        orderBy: [{ invoiceDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.salesInvoice.count({ where }),
    ]);
    return ok(
      'Sales invoices returned successfully',
      paginated(items, total, query),
    );
  }

  /** GET /sales-invoices/:id: header + lines + grossProfit + salesReturns. */
  async findOne(id: string, user: AuthUser) {
    await this.getActive(id, user);
    return ok('Sales invoice returned successfully', await this.getDetail(id));
  }

  /**
   * PATCH /sales-invoices/:id: DRAFT only (409 INVALID_STATUS otherwise).
   * "lines", when sent, REPLACES all lines. Totals and paid / remaining are
   * always computed again. Only the parts that changed are re-checked.
   */
  async update(id: string, dto: UpdateSalesInvoiceDto, user: AuthUser) {
    const userId = user.sub;
    const current = await this.getActive(id, user);
    if (dto.branchId !== undefined) assertBranchInScope(user, dto.branchId);
    if (current.status !== DocumentStatus.DRAFT) {
      throw invalidStatus(
        `This invoice is ${current.status}: only a DRAFT invoice can be edited`,
      );
    }

    const branchId = dto.branchId ?? current.branchId;
    const warehouseId = dto.warehouseId ?? current.warehouseId;
    if (dto.customerId !== undefined) {
      await assertExists(this.prisma.customer, 'customerId', dto.customerId);
    }
    if (dto.branchId !== undefined) {
      await assertExists(this.prisma.branch, 'branchId', dto.branchId);
    }
    if (dto.warehouseId !== undefined || dto.branchId !== undefined) {
      await assertWarehouseInBranch(this.prisma, warehouseId, branchId);
      await assertNotDamaged(this.prisma, warehouseId);
    }
    const invoiceDate = dto.invoiceDate
      ? toDate(dto.invoiceDate)
      : current.invoiceDate;
    const dueDate =
      dto.dueDate === undefined
        ? current.dueDate
        : dto.dueDate === null
          ? null
          : toDate(dto.dueDate);
    assertNotBefore(dueDate, invoiceDate, 'dueDate', 'invoiceDate');

    const currency =
      dto.currencyId !== undefined || dto.exchangeRate !== undefined
        ? await resolveCurrency(
            this.prisma,
            dto.currencyId ?? current.currencyId,
            dto.exchangeRate !== undefined
              ? dto.exchangeRate
              : dto.currencyId !== undefined
                ? undefined
                : current.exchangeRate,
          )
        : {};

    // The line rates (Week 9): new lines -> the line, the header sent now,
    // the STORED header (if not null), the product (patchHeaderRate: "the tax
    // stays", W4-16); no lines but a header rate -> every current line takes
    // it (the old meaning); neither -> the stored line rates.
    const resolved = dto.lines
      ? await resolveLines(
          this.prisma,
          this.productUnits,
          dto.lines.map((l) => ({ ...l, price: l.unitPrice })),
        )
      : null;
    const rates =
      dto.lines && resolved
        ? lineRates(
            dto.lines,
            patchHeaderRate(dto.taxPercent, current.taxPercent),
            resolved.map((r) => r.product),
          )
        : null;
    const paymentType = dto.paymentType ?? current.paymentType;
    const totals = this.totals(
      resolved && rates
        ? resolved.map((r, i) => ({
            lineTotal: r.lineTotal,
            taxPercent: rates[i],
          }))
        : current.lines.map((l) => ({
            lineTotal: l.lineTotal,
            taxPercent:
              dto.taxPercent !== undefined ? dto.taxPercent : l.taxPercent,
          })),
      dto.discountPercent !== undefined
        ? dto.discountPercent
        : dto.discountValue !== undefined
          ? 0
          : current.discountPercent,
      dto.discountValue !== undefined
        ? dto.discountValue
        : current.discountValue,
      paymentType,
      dto.paidAmount !== undefined
        ? dto.paidAmount
        : paymentType === current.paymentType
          ? current.paidAmount
          : 0, // CASH -> CREDIT without paidAmount: nothing paid yet
    );

    await this.prisma.$transaction(async (tx) => {
      // Re-check DRAFT INSIDE the transaction (locks the row): a post at the
      // same moment can't slip in between.
      const claimed = await tx.salesInvoice.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(user),
        },
        data: { modifiedBy: userId },
      });
      if (claimed.count === 0) {
        throw invalidStatus('Only a DRAFT invoice can be edited');
      }
      const before = await tx.salesInvoice.findUniqueOrThrow({
        where: { id },
        include: { _count: { select: { lines: true } } },
      });
      const after = await tx.salesInvoice.update({
        where: { id },
        data: {
          invoiceDate,
          dueDate,
          paymentType,
          customerId: dto.customerId,
          branchId: dto.branchId,
          warehouseId: dto.warehouseId,
          ...currency,
          ...totals,
          notes: dto.notes,
          ...(dto.lines && resolved && rates
            ? {
                lines: {
                  deleteMany: {},
                  create: this.lineRows(dto.lines, resolved, rates),
                },
              }
            : // a new header rate without lines: the lines take it too
              dto.taxPercent !== undefined && {
                lines: {
                  updateMany: {
                    where: {},
                    data: { taxPercent: dto.taxPercent },
                  },
                },
              }),
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.UPDATE,
        entityType: 'SalesInvoice',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: resolved
          ? auditChangesWithLines(
              before,
              after,
              before._count.lines,
              resolved.length,
            )
          : auditChanges(before, after),
      });
    });
    return ok('Sales invoice updated successfully', await this.getDetail(id));
  }

  /**
   * DELETE /sales-invoices/:id: soft delete, DRAFT only. In ONE transaction:
   * 1. DRAFT -> deleted with a conditional update (0 rows = not DRAFT -> 409).
   * 2. If the invoice came from a quotation (convert-to-invoice), that
   *    quotation goes back to ACCEPTED with convertedToInvoiceId = null, so
   *    it can be converted again. (Cancel of a POSTED invoice does NOT do
   *    this: the quotation stays CONVERTED and keeps the link.)
   */
  async remove(id: string, user: AuthUser) {
    const userId = user.sub;
    const current = await this.getActive(id, user);
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.salesInvoice.updateMany({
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
          'Only a DRAFT invoice can be deleted (cancel a POSTED invoice instead)',
        );
      }
      await tx.salesQuotation.updateMany({
        where: { convertedToInvoiceId: id },
        data: {
          status: QuotationStatus.ACCEPTED,
          convertedToInvoiceId: null,
          modifiedBy: userId,
        },
      });
      await this.audit.log(tx, {
        user,
        action: AuditAction.DELETE,
        entityType: 'SalesInvoice',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
      });
    });
    return ok('Sales invoice deleted successfully', null);
  }

  // ------------------------------------------------------------ post / cancel

  /**
   * POST /sales-invoices/:id/post  (ترحيل) - the goods LEAVE the warehouse.
   * All in ONE transaction:
   * 1. DRAFT -> POSTED with a conditional update. 0 rows changed = it wasn't
   *    DRAFT -> 404 / 409 INVALID_STATUS (pressing twice can't post twice).
   * 2. The credit limit (Week 4 Task 8, decision 10): see assertCreditLimit.
   *    Over the limit -> 400 CREDIT_LIMIT_EXCEEDED and everything rolls back
   *    (the invoice stays DRAFT).
   *    Re-check that the warehouse and the products still exist.
   * 3. Lines sorted by productId (same lock order everywhere = no deadlock).
   *    SERVICE lines: nothing (no stock, cost 0).
   * 4. Each STOCK line: StockService.stockOut (SALE movement) at the CURRENT
   *    average cost. Not enough stock -> 400 INSUFFICIENT_STOCK (field
   *    lines.N.quantity) and the whole transaction is rolled back.
   * 5. The cost comes from the movement, never from the client:
   *      stockUnitCost = movement.unitCost
   *      lineCost      = -movement.totalCost (the movement is negative)
   *    and the header totalCost = the sum of lineCost.
   * Last step: the journal entry (JournalService.recordDocument, Week 4).
   */
  async post(id: string, user: AuthUser) {
    const userId = user.sub;
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.salesInvoice.updateMany({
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
          `This invoice is ${current.status}: only a DRAFT invoice can be posted`,
        );
      }

      const invoice = await tx.salesInvoice.findUniqueOrThrow({
        where: { id },
        include: {
          lines: { include: { product: true }, orderBy: { id: 'asc' } },
        },
      });
      await this.assertCreditLimit(tx, invoice);
      await assertExists(tx.inventory, 'warehouseId', invoice.warehouseId);

      const ordered = invoice.lines
        .map((line, index) => ({ line, index }))
        .sort(
          (a, b) =>
            a.line.productId.localeCompare(b.line.productId) ||
            a.line.id.localeCompare(b.line.id),
        );

      let totalCost = ZERO;
      for (const { line, index } of ordered) {
        await inLine(index, async () => {
          if (line.product.deletedAt) throw doesNotExist('productId');
          if (line.product.itemType === ItemType.SERVICE) return; // cost 0
          const { movement } = await this.stock.stockOut(tx, {
            productId: line.productId,
            warehouseId: invoice.warehouseId,
            quantity: line.baseQuantity,
            type: StockMovementType.SALE,
            userId,
            sourceType: 'SI',
            sourceId: invoice.id,
            sourceLineId: line.id,
            sourceCode: invoice.code,
          });
          const lineCost = movement!.totalCost.negated();
          await tx.salesInvoiceLine.update({
            where: { id: line.id },
            data: { stockUnitCost: movement!.unitCost, lineCost },
          });
          totalCost = totalCost.plus(lineCost);
        });
      }
      await tx.salesInvoice.update({ where: { id }, data: { totalCost } });
      // Week 4: the entry, last step, same transaction (rule 3).
      await this.journal.recordDocument(tx, 'SI', id, userId);
      await this.audit.log(tx, {
        user,
        action: AuditAction.POST,
        entityType: 'SalesInvoice',
        entityId: id,
        entityCode: invoice.code,
        branchId: invoice.branchId,
      });
    });
    return ok('Sales invoice posted successfully', await this.getDetail(id));
  }

  /**
   * The credit limit (الحد الائتماني, Week 4 Task 8, decision 10), inside
   * post() after the DRAFT -> POSTED claim and before the stock. Only when
   * the invoice leaves something to pay (remainingAmount > 0) and the
   * customer has a limit (creditLimit > 0; 0 = no limit):
   *  - lock the customer row (FOR NO KEY UPDATE) until the transaction ends,
   *    so two invoices of the same customer can't both pass on the same
   *    balance (the second waits and then sees the first one's entry);
   *  - balance (balances.ts, counted lines) + m2(remainingAmount x rate) >
   *    creditLimit -> 400 CREDIT_LIMIT_EXCEEDED field customerId
   *    "Credit limit exceeded: balance 79.76 + this invoice 974.70 =
   *    1054.46 > limit 1000.00".
   * Posted invoices are never checked again (e.g. when the limit is lowered).
   */
  private async assertCreditLimit(
    tx: Tx,
    invoice: {
      customerId: string;
      remainingAmount: Prisma.Decimal;
      exchangeRate: Prisma.Decimal;
    },
  ) {
    if (!invoice.remainingAmount.gt(0)) return;
    const before = await tx.customer.findUniqueOrThrow({
      where: { id: invoice.customerId },
      select: { creditLimit: true },
    });
    if (!before.creditLimit.gt(0)) return;
    await tx.$executeRaw`SELECT 1 FROM "Customer" WHERE "id" = ${invoice.customerId} FOR NO KEY UPDATE`;
    // read again under the lock (a PATCH of the customer takes the same lock)
    const { creditLimit } = await tx.customer.findUniqueOrThrow({
      where: { id: invoice.customerId },
      select: { creditLimit: true },
    });
    if (!creditLimit.gt(0)) return;
    const balance = await customerBalance(tx, invoice.customerId);
    const amount = m2(invoice.remainingAmount.mul(invoice.exchangeRate));
    const total = balance.plus(amount);
    if (total.gt(creditLimit)) {
      throw new BadRequestException(
        errorBody(
          400,
          `Credit limit exceeded: balance ${balance.toFixed(2)} + this invoice ${amount.toFixed(2)} = ${total.toFixed(2)} > limit ${creditLimit.toFixed(2)}`,
          ErrorCode.CREDIT_LIMIT_EXCEEDED,
          'customerId',
        ),
      );
    }
  }

  /**
   * POST /sales-invoices/:id/cancel  (إلغاء) - the goods come BACK.
   * All in ONE transaction:
   * 1. POSTED -> CANCELLED (+ cancelledBy / cancelledDate) with a conditional
   *    update; not POSTED -> 409 INVALID_STATUS.
   * 2. Every SALE movement this invoice wrote is put back with
   *    StockService.stockIn (SALE_CANCEL), same quantity, at the movement's
   *    unitCost = the SAME cost the goods left with (not today's average).
   * Nothing else changes (totals, totalCost, line costs stay as they were).
   * Refused (400, field status) while a POSTED sales return points to the
   * invoice: cancel the return first.
   * Last step: the entry is reversed (JournalService.reverseDocument, Week 4).
   */
  async cancel(id: string, user: AuthUser) {
    const userId = user.sub;
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.salesInvoice.updateMany({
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
          `This invoice is ${current.status}: only a POSTED invoice can be cancelled`,
        );
      }

      // Refused while a POSTED sales return points to this invoice (its
      // goods came back; cancel the return first). A return being posted
      // locks this invoice row, so the two can't happen at the same moment.
      const postedReturns = await tx.salesReturn.count({
        where: {
          salesInvoiceId: id,
          status: DocumentStatus.POSTED,
          deletedAt: null,
        },
      });
      if (postedReturns > 0) {
        throw badRequest(
          `This invoice has ${postedReturns} POSTED sales return(s): cancel the return(s) first`,
          ErrorCode.BAD_REQUEST,
          'status',
        );
      }

      const invoice = await tx.salesInvoice.findUniqueOrThrow({
        where: { id },
        include: { lines: { select: { id: true }, orderBy: { id: 'asc' } } },
      });
      const movements = await tx.stockMovement.findMany({
        where: { sourceType: 'SI', sourceId: id, type: StockMovementType.SALE },
        orderBy: [{ productId: 'asc' }, { id: 'asc' }],
      });
      for (const movement of movements) {
        const index = invoice.lines.findIndex(
          (l) => l.id === movement.sourceLineId,
        );
        await inLine(index, () =>
          this.stock.stockIn(tx, {
            productId: movement.productId,
            warehouseId: movement.warehouseId,
            quantity: movement.quantity.negated(), // SALE is negative
            unitCost: movement.unitCost, // the cost it left with
            type: StockMovementType.SALE_CANCEL,
            userId,
            sourceType: 'SI',
            sourceId: invoice.id,
            sourceLineId: movement.sourceLineId ?? undefined,
            sourceCode: invoice.code,
          }),
        );
      }
      // Week 4: reverse the entry, last step, same transaction (rule 4).
      await this.journal.reverseDocument(tx, 'SI', id, userId);
      await this.audit.log(tx, {
        user,
        action: AuditAction.CANCEL,
        entityType: 'SalesInvoice',
        entityId: id,
        entityCode: invoice.code,
        branchId: invoice.branchId,
      });
    });
    return ok('Sales invoice cancelled successfully', await this.getDetail(id));
  }

  /**
   * GET /sales-invoices/:id/returnable: for every line, in the line's unit:
   * sold (quantity), already returned, still returnable.
   * returned = sum of the POSTED (not deleted) sales-return lines that
   * point to the line (DRAFT returns don't count yet).
   */
  async returnable(id: string, user: AuthUser) {
    await this.getActive(id, user);
    const invoice = await this.getDetail(id);
    const rows = await this.prisma.salesReturnLine.groupBy({
      by: ['salesInvoiceLineId'],
      where: {
        salesInvoiceLineId: { in: invoice.lines.map((l) => l.id) },
        salesReturn: { status: DocumentStatus.POSTED, deletedAt: null },
      },
      _sum: { quantity: true },
    });
    const returned = new Map(
      rows.map((r) => [r.salesInvoiceLineId, r._sum.quantity ?? ZERO]),
    );
    return ok('Returnable quantities returned successfully', {
      invoiceId: invoice.id,
      code: invoice.code,
      status: invoice.status,
      lines: invoice.lines.map((line) => ({
        lineId: line.id,
        productId: line.productId,
        product: line.product,
        itemUnitId: line.itemUnitId,
        itemUnit: line.itemUnit,
        unitFactor: line.unitFactor,
        quantity: line.quantity,
        returnedQuantity: returned.get(line.id) ?? ZERO,
        remainingQuantity: line.quantity.minus(returned.get(line.id) ?? ZERO),
      })),
    });
  }
}
