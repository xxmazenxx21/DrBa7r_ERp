import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../../generated/prisma/client.js';
import {
  AuditAction,
  CostAllocationMethod,
  DocumentStatus,
  ItemType,
  PurchaseCostType,
  StockMovementType,
} from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { AccountsService } from '../accounts/accounts.service';
import { AuditService } from '../audit/audit.service';
import { StockService } from '../stock/stock.service';
import { JournalService } from '../journal/journal.service';
import { m2 } from '../journal/document-entries';
import { auditChangesWithLines } from '../audit/audit-changes';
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
  dateFilter,
  invalidStatus,
  toDate,
} from '../utils/document/document-lines';
import {
  assertOnePayee,
  assertPayeeExists,
  mergePayee,
} from '../utils/document/payee';
import type { DecimalInput } from '../utils/document/document-totals';
import {
  NO_STOCK_LINES,
  allocate,
  allocationWeights,
  displayShare,
  onHandShare,
  splitCost,
  type CostLine,
} from './landed-cost';
import { CreatePurchaseCostDto } from './dto/create-purchase-cost.dto';
import { UpdatePurchaseCostDto } from './dto/update-purchase-cost.dto';
import { PurchaseCostQueryDto } from './dto/purchase-cost-query.dto';
import { PurchaseCostSummaryQueryDto } from './dto/purchase-cost-summary-query.dto';
import { summarizeCosts } from './purchase-cost-summary';
import {
  assertHistoryId,
  reportBranch,
  reportPeriod,
} from '../reports/report-query';

type Tx = Prisma.TransactionClient;

/** One line (بند) as the service works with it (from the DTO or the DB). */
interface CostLineInput {
  type: PurchaseCostType;
  amount: DecimalInput;
  notes?: string | null;
}

/** Everything a purchase cost is made of (after merging a PATCH with the saved row). */
interface CostInput {
  costDate: Date;
  purchaseInvoiceId: string;
  allocationMethod: CostAllocationMethod;
  cashAccountId: string | null;
  supplierId: string | null;
  reference: string | null;
  notes: string | null;
  lines: CostLineInput[];
}

const badRequest = (message: string, field: string) =>
  new BadRequestException(
    errorBody(400, message, ErrorCode.BAD_REQUEST, field),
  );

const ZERO = new Prisma.Decimal(0);

/** A STOCK line of the invoice, as the allocation reads it. */
interface InvoiceStockLine extends CostLine {
  productId: string;
  baseQuantity: Prisma.Decimal;
}

/**
 * The allocation rows of a document (decision 4): `total` spread over the
 * invoice's STOCK lines by allocate(), one row per line in the invoice-line
 * id order, with the line's product and baseQuantity. Used by every save of
 * a DRAFT and again by the post (the same numbers).
 */
function allocationRows(
  method: CostAllocationMethod,
  lines: InvoiceStockLine[],
  total: Prisma.Decimal,
) {
  const shares = allocate(allocationWeights(method, lines), total);
  const byId = new Map(lines.map((line) => [line.id, line]));
  return shares.map((share) => {
    const line = byId.get(share.id)!;
    return {
      purchaseInvoiceLineId: line.id,
      productId: line.productId,
      baseQuantity: line.baseQuantity,
      landedCost: share.landedCost,
    };
  });
}

/** The lock order of the stock rows everywhere: productId, then the invoice-line id. */
const lockOrder = (
  a: { productId: string; purchaseInvoiceLineId: string },
  b: { productId: string; purchaseInvoiceLineId: string },
) =>
  a.productId.localeCompare(b.productId) ||
  a.purchaseInvoiceLineId.localeCompare(b.purchaseInvoiceLineId);

/** The STOCK lines of a purchase invoice (a SERVICE line never takes a share). */
const stockLinesSelect = {
  where: { product: { itemType: { not: ItemType.SERVICE } } },
  select: {
    id: true,
    productId: true,
    baseQuantity: true,
    stockUnitCost: true,
  },
  orderBy: { id: 'asc' },
} satisfies Prisma.PurchaseInvoice$linesArgs;

const code3 = { select: { id: true, code: true, name: true } };
const idName = { select: { id: true, name: true } };

/** The list: the header + the invoice code + the payee (no lines, no allocations). */
const listInclude = {
  purchaseInvoice: { select: { id: true, code: true } },
  branch: code3,
  warehouse: idName,
  cashAccount: code3,
  supplier: idName,
} satisfies Prisma.PurchaseCostInclude;

const user = { select: { id: true, username: true } };
/** One document: + the invoice (date, supplier), the lines, the allocations by product. */
const detailInclude = {
  ...listInclude,
  purchaseInvoice: {
    select: {
      id: true,
      code: true,
      invoiceDate: true,
      supplier: idName,
    },
  },
  lines: { orderBy: { id: 'asc' } },
  allocations: {
    orderBy: { purchaseInvoiceLineId: 'asc' },
    include: { product: code3 },
  },
  createdByUser: user,
  modifiedByUser: user,
  postedByUser: user,
  cancelledByUser: user,
} satisfies Prisma.PurchaseCostInclude;

/**
 * مصاريف الشراء LC (Week 10, landed cost): shipping, customs, clearance ...
 * paid for ONE POSTED purchase invoice, spread over its STOCK lines.
 * Task 2 = the DRAFT side: create / list / get / PATCH / delete; the
 * allocation (src/purchase-costs/landed-cost.ts) is computed and SAVED on
 * every create / PATCH (one row per stock line of the invoice, in the
 * invoice-line id order; onHandShare / stockCost / cogsCost stay null until
 * the post). Task 3 = post / cancel: the stock (StockService.addCost /
 * removeCost, the ONLY code that changes an average without a quantity)
 * and the entry (JournalService.recordDocument / reverseDocument 'LC'), in
 * ONE transaction each. Every status change is ONE conditional updateMany
 * (409 INVALID_STATUS). Task 4 = summary(), the report (reads only). Branch
 * scope by the document's branchId (= the invoice's).
 */
@Injectable()
export class PurchaseCostsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly accounts: AccountsService,
    private readonly audit: AuditService,
    private readonly stock: StockService,
    private readonly journal: JournalService,
  ) {}

  // ------------------------------------------------------------ helpers

  /** The active document in the user's branch scope, or 404. */
  private async getActive(id: string, authUser: AuthUser) {
    const cost = await this.prisma.purchaseCost.findFirst({
      where: { id, deletedAt: null, ...branchWhere(authUser) },
      include: { lines: { orderBy: { id: 'asc' } } },
    });
    if (!cost) {
      throw new NotFoundException(`Purchase cost with id ${id} not found`);
    }
    return cost;
  }

  private getDetail(id: string) {
    return this.prisma.purchaseCost.findUniqueOrThrow({
      where: { id },
      include: detailInclude,
    });
  }

  /** "only a DRAFT purchase cost can be ..." / 404 when it doesn't exist (any more). */
  private async refuse(
    id: string,
    authUser: AuthUser,
    needed: string,
    action: string,
  ) {
    const current = await this.getActive(id, authUser); // 404 if missing / not in scope
    return invalidStatus(
      `This purchase cost is ${current.status}: only a ${needed} purchase cost can be ${action}`,
    );
  }

  /**
   * The purchase invoice of a document, checked in this order (all on field
   * purchaseInvoiceId):
   *   exists (active)            else 400 DOES_NOT_EXIST
   *   POSTED                     else 400 BAD_REQUEST "The purchase invoice must be POSTED"
   *   has a STOCK line           else 400 BAD_REQUEST "The purchase invoice has no stock lines"
   *   of the user's branch scope else 403 FORBIDDEN (like Week 8)
   * Returns it with its STOCK lines (a SERVICE line never takes a share).
   */
  private async invoiceOf(db: Tx, id: string, authUser: AuthUser) {
    await assertExists(db.purchaseInvoice, 'purchaseInvoiceId', id);
    const invoice = await db.purchaseInvoice.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        status: true,
        invoiceDate: true,
        branchId: true,
        warehouseId: true,
        lines: stockLinesSelect,
      },
    });
    if (invoice.status !== DocumentStatus.POSTED) {
      throw badRequest(
        'The purchase invoice must be POSTED',
        'purchaseInvoiceId',
      );
    }
    if (invoice.lines.length === 0) {
      throw badRequest(NO_STOCK_LINES, 'purchaseInvoiceId');
    }
    assertBranchInScope(authUser, invoice.branchId, 'purchaseInvoiceId');
    return invoice;
  }

  /**
   * Every rule of a document (create and PATCH), in this order: the invoice
   * (invoiceOf), costDate >= the invoice's date (assertNotBefore, 400 field
   * costDate), exactly ONE of cashAccountId / supplierId with the checks and
   * messages of VX (src/utils/document/payee.ts), the lines (the DTO checked
   * them: 1 - 20, type, amount > 0 with 2 decimals), then allocate().
   * Returns the columns and the rows to save: nothing is written here, so a
   * refused request uses no number.
   */
  private async build(input: CostInput, authUser: AuthUser) {
    const invoice = await this.invoiceOf(
      this.prisma,
      input.purchaseInvoiceId,
      authUser,
    );
    assertNotBefore(
      input.costDate,
      invoice.invoiceDate,
      'costDate',
      'invoiceDate',
    );
    assertOnePayee(input);
    await assertPayeeExists(this.prisma, this.accounts, input);

    const lineRows = input.lines.map((line) => ({
      type: line.type,
      amount: new Prisma.Decimal(line.amount),
      notes: line.notes ?? null,
    }));
    const totalAmount = lineRows.reduce(
      (sum, line) => sum.plus(line.amount),
      ZERO,
    );

    return {
      header: {
        costDate: input.costDate,
        purchaseInvoiceId: invoice.id,
        branchId: invoice.branchId,
        warehouseId: invoice.warehouseId,
        allocationMethod: input.allocationMethod,
        cashAccountId: input.cashAccountId,
        supplierId: input.supplierId,
        totalAmount,
        reference: input.reference,
        notes: input.notes,
      },
      lineRows,
      allocationRows: allocationRows(
        input.allocationMethod,
        invoice.lines,
        totalAmount,
      ),
    };
  }

  // ------------------------------------------------------------ CRUD

  /** POST: a new DRAFT, number LC-<year of costDate>-NNNNNN (only after every check passed). */
  async create(dto: CreatePurchaseCostDto, authUser: AuthUser) {
    const { header, lineRows, allocationRows } = await this.build(
      {
        costDate: toDate(dto.costDate),
        purchaseInvoiceId: dto.purchaseInvoiceId,
        allocationMethod: dto.allocationMethod ?? CostAllocationMethod.VALUE,
        cashAccountId: dto.cashAccountId ?? null,
        supplierId: dto.supplierId ?? null,
        reference: dto.reference ?? null,
        notes: dto.notes ?? null,
        lines: dto.lines,
      },
      authUser,
    );
    const { id } = await this.prisma.$transaction(async (tx) => {
      const code = await this.numbering.next(tx, 'LC', header.costDate);
      const created = await tx.purchaseCost.create({
        data: {
          ...header,
          code,
          createdBy: authUser.sub,
          lines: { create: lineRows },
          allocations: { create: allocationRows },
        },
        select: { id: true, code: true, branchId: true },
      });
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.CREATE,
        entityType: 'PurchaseCost',
        entityId: created.id,
        entityCode: created.code,
        branchId: created.branchId,
      });
      return created;
    });
    return ok('Purchase cost created successfully', await this.getDetail(id));
  }

  /** GET: filters + search (code / reference), newest first, paginated. */
  async findAll(query: PurchaseCostQueryDto, authUser: AuthUser) {
    const search = query.search
      ? { contains: query.search, mode: 'insensitive' as const }
      : undefined;
    const where: Prisma.PurchaseCostWhereInput = {
      deletedAt: null,
      status: query.status,
      purchaseInvoiceId: query.purchaseInvoiceId,
      supplierId: query.supplierId,
      branchId: query.branchId,
      costDate: dateFilter(query.dateFrom, query.dateTo),
      AND: [branchWhere(authUser)],
      ...(search && { OR: [{ code: search }, { reference: search }] }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.purchaseCost.findMany({
        where,
        include: listInclude,
        orderBy: [{ costDate: 'desc' }, { createdDate: 'desc' }],
        ...pageArgs(query),
      }),
      this.prisma.purchaseCost.count({ where }),
    ]);
    return ok(
      'Purchase costs returned successfully',
      paginated(items, total, query),
    );
  }

  /**
   * GET /summary (تقرير مصاريف الشراء, Week 10 Task 4): the POSTED purchase
   * costs of the period, by costDate. Reads only; the checks and the branch
   * scope of the Week 6 reports (reportPeriod, reportBranch,
   * assertHistoryId). supplierId = the purchase INVOICE's supplier (owner
   * decision: what the goods of this supplier cost us on top, paid in cash or
   * on credit), not the payee like in findAll(). The numbers:
   * summarizeCosts().
   */
  async summary(query: PurchaseCostSummaryQueryDto, authUser: AuthUser) {
    reportPeriod(query); // dateFrom after dateTo -> 400
    const branchId = await reportBranch(this.prisma, authUser, query.branchId);
    await assertHistoryId(this.prisma.supplier, 'Supplier', query.supplierId);
    const costs = await this.prisma.purchaseCost.findMany({
      where: {
        status: DocumentStatus.POSTED,
        deletedAt: null,
        costDate: dateFilter(query.dateFrom, query.dateTo),
        ...(branchId && { branchId }),
        ...(query.supplierId && {
          purchaseInvoice: { supplierId: query.supplierId },
        }),
      },
      select: {
        totalAmount: true,
        lines: { select: { type: true, amount: true } },
        allocations: { select: { stockCost: true, cogsCost: true } },
        purchaseInvoice: {
          select: {
            id: true,
            code: true,
            supplier: { select: { name: true } },
          },
        },
      },
    });
    return ok(
      'Purchase costs summary returned successfully',
      summarizeCosts(costs),
    );
  }

  /** GET /:id: the header + the invoice + the payee + the lines + the allocations. */
  async findOne(id: string, authUser: AuthUser) {
    await this.getActive(id, authUser);
    return ok('Purchase cost returned successfully', await this.getDetail(id));
  }

  /**
   * PATCH /:id: DRAFT only. Merged with the saved document, then checked and
   * computed again like a create (the allocation too):
   *  - "lines", when sent, REPLACES all the lines;
   *  - a new purchaseInvoiceId brings its branch, warehouse and stock lines;
   *  - sending cashAccountId clears supplierId and the other way round,
   *    unless both are sent (like VX).
   */
  async update(id: string, dto: UpdatePurchaseCostDto, authUser: AuthUser) {
    const current = await this.getActive(id, authUser);
    if (current.status !== DocumentStatus.DRAFT) {
      throw await this.refuse(id, authUser, 'DRAFT', 'edited');
    }
    const { header, lineRows, allocationRows } = await this.build(
      {
        costDate: dto.costDate ? toDate(dto.costDate) : current.costDate,
        purchaseInvoiceId: dto.purchaseInvoiceId ?? current.purchaseInvoiceId,
        allocationMethod: dto.allocationMethod ?? current.allocationMethod,
        ...mergePayee(dto, current),
        reference:
          dto.reference !== undefined ? dto.reference : current.reference,
        notes: dto.notes !== undefined ? dto.notes : current.notes,
        lines: dto.lines ?? current.lines,
      },
      authUser,
    );
    await this.prisma.$transaction(async (tx) => {
      // Re-check DRAFT INSIDE the transaction (claims the row).
      const claimed = await tx.purchaseCost.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(authUser),
        },
        data: { modifiedBy: authUser.sub },
      });
      if (claimed.count === 0) {
        throw await this.refuse(id, authUser, 'DRAFT', 'edited');
      }
      const before = await tx.purchaseCost.findUniqueOrThrow({
        where: { id },
        include: { _count: { select: { lines: true } } },
      });
      // The lines of a still-editable document (and its server-made
      // allocation rows) are replaced: the only deleteMany allowed.
      const after = await tx.purchaseCost.update({
        where: { id },
        data: {
          ...header,
          lines: { deleteMany: {}, create: lineRows },
          allocations: { deleteMany: {}, create: allocationRows },
        },
      });
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.UPDATE,
        entityType: 'PurchaseCost',
        entityId: id,
        entityCode: after.code,
        branchId: after.branchId,
        changes: auditChangesWithLines(
          before,
          after,
          before._count.lines,
          lineRows.length,
        ),
      });
    });
    return ok('Purchase cost updated successfully', await this.getDetail(id));
  }

  /** DELETE /:id: soft delete, DRAFT only (a POSTED one is cancelled, Task 3). */
  async remove(id: string, authUser: AuthUser) {
    const current = await this.getActive(id, authUser);
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.purchaseCost.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(authUser),
        },
        data: { deletedAt: new Date(), modifiedBy: authUser.sub },
      });
      if (deleted.count === 0) {
        throw await this.refuse(id, authUser, 'DRAFT', 'deleted');
      }
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.DELETE,
        entityType: 'PurchaseCost',
        entityId: id,
        entityCode: current.code,
        branchId: current.branchId,
      });
    });
    return ok('Purchase cost deleted successfully', null);
  }

  // ------------------------------------------------------------ post / cancel

  /**
   * POST /:id/post (ترحيل), ONE transaction (Week 10 Task 3):
   * a. DRAFT -> POSTED (+ postedBy / postedDate), ONE conditional updateMany
   *    (not DRAFT -> 409 INVALID_STATUS; missing / out of scope -> 404).
   * b. The purchase invoice row is locked (FOR NO KEY UPDATE): an invoice
   *    cancel and this post can't run at the same moment (the cancel counts
   *    the POSTED purchase costs). It must still be POSTED, else 400
   *    BAD_REQUEST field purchaseInvoiceId; the payee is checked again (like
   *    VX: a supplier / cash account deleted since the draft -> 400).
   * c. The allocation is computed again from the invoice (the same numbers,
   *    the invoice can't change while POSTED) and saved.
   * d. For every allocation, in the lock order (productId, then the invoice
   *    line id): the line's PURCHASE movement -> share = onHandShare() of
   *    the movements after it (StockService.movementsAfter, which locks the
   *    balance row first) -> splitCost() -> onHandShare (6 decimals, display
   *    only), stockCost, cogsCost saved on the row -> stockCost > 0:
   *    StockService.addCost (LANDED_COST, quantity 0, sourceLineId = the
   *    allocation id). The average is computed ONLY by StockService.
   * e. The entry (JournalService.recordDocument 'LC', built from the stored
   *    numbers by buildPurchaseCostEntry), then the audit line POST.
   */
  async post(id: string, authUser: AuthUser) {
    const userId = authUser.sub;
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.purchaseCost.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.DRAFT,
          ...branchWhere(authUser),
        },
        data: {
          status: DocumentStatus.POSTED,
          postedBy: userId,
          postedDate: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw await this.refuse(id, authUser, 'DRAFT', 'posted');
      }
      const cost = await tx.purchaseCost.findUniqueOrThrow({
        where: { id },
        include: { allocations: true },
      });

      // b. the invoice: locked, still POSTED; the payee still there
      await tx.$executeRaw`SELECT 1 FROM "PurchaseInvoice" WHERE "id" = ${cost.purchaseInvoiceId} FOR NO KEY UPDATE`;
      const invoice = await tx.purchaseInvoice.findUniqueOrThrow({
        where: { id: cost.purchaseInvoiceId },
        select: {
          id: true,
          status: true,
          deletedAt: true,
          lines: stockLinesSelect,
        },
      });
      if (invoice.status !== DocumentStatus.POSTED || invoice.deletedAt) {
        throw badRequest(
          'The purchase invoice must be POSTED',
          'purchaseInvoiceId',
        );
      }
      await assertPayeeExists(tx, this.accounts, cost);

      // c. the allocation again (the same numbers as the draft's)
      const fresh = new Map(
        allocationRows(
          cost.allocationMethod,
          invoice.lines,
          cost.totalAmount,
        ).map((row) => [row.purchaseInvoiceLineId, row]),
      );
      if (
        fresh.size !== cost.allocations.length ||
        cost.allocations.some((a) => !fresh.has(a.purchaseInvoiceLineId))
      ) {
        throw new InternalServerErrorException(
          `The allocation of ${cost.code} does not match the stock lines of its invoice`,
        );
      }

      // d. every line: its share still in the warehouse -> the stock / 5101
      for (const row of [...cost.allocations].sort(lockOrder)) {
        const landedCost = fresh.get(row.purchaseInvoiceLineId)!.landedCost;
        const purchase = await tx.stockMovement.findFirst({
          where: {
            sourceType: 'PI',
            sourceId: invoice.id,
            sourceLineId: row.purchaseInvoiceLineId,
            type: StockMovementType.PURCHASE,
          },
          orderBy: { id: 'asc' },
        });
        if (!purchase) {
          throw new InternalServerErrorException(
            `The purchase movement of invoice line ${row.purchaseInvoiceLineId} is missing`,
          );
        }
        const share = onHandShare(
          await this.stock.movementsAfter(tx, purchase),
        );
        const { stockCost, cogsCost } = splitCost(landedCost, share);
        await tx.purchaseCostAllocation.update({
          where: { id: row.id },
          data: {
            landedCost,
            onHandShare: displayShare(share),
            stockCost,
            cogsCost,
          },
        });
        if (stockCost.gt(0)) {
          await this.stock.addCost(tx, {
            productId: purchase.productId,
            warehouseId: purchase.warehouseId,
            value: stockCost,
            type: StockMovementType.LANDED_COST,
            userId,
            sourceType: 'LC',
            sourceId: id,
            sourceLineId: row.id,
            sourceCode: cost.code,
          });
        }
      }

      // e. the entry, last step, same transaction (Week 4 rule 3)
      await this.journal.recordDocument(tx, 'LC', id, userId);
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.POST,
        entityType: 'PurchaseCost',
        entityId: id,
        entityCode: cost.code,
        branchId: cost.branchId,
      });
    });
    return ok('Purchase cost posted successfully', await this.getDetail(id));
  }

  /**
   * POST /:id/cancel (إلغاء), ONE transaction (decision 7):
   * 1. POSTED -> CANCELLED (+ cancelledBy / cancelledDate), ONE conditional
   *    updateMany (not POSTED -> 409 INVALID_STATUS).
   * 2. For every allocation with stockCost > 0, in the lock order: its
   *    LANDED_COST movement -> share = onHandShare() of the movements after
   *    it (what is still in the warehouse of that cost) ->
   *    StockService.removeCost(m2(stockCost x share)) (LANDED_COST_CANCEL;
   *    StockService never removes more than the stock is worth).
   * 3. The entry is reversed (JournalService.reverseDocument 'LC'): its
   *    INVENTORY line = the LANDED_COST_CANCEL movements, the rest (the part
   *    already charged to the goods sold through the higher average) -> 5102
   *    (cancelReversalLines, Week 4 rule 7). Then the audit line CANCEL.
   * The allocations stay as they were posted.
   */
  async cancel(id: string, authUser: AuthUser) {
    const userId = authUser.sub;
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.purchaseCost.updateMany({
        where: {
          id,
          deletedAt: null,
          status: DocumentStatus.POSTED,
          ...branchWhere(authUser),
        },
        data: {
          status: DocumentStatus.CANCELLED,
          cancelledBy: userId,
          cancelledDate: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw await this.refuse(id, authUser, 'POSTED', 'cancelled');
      }
      const cost = await tx.purchaseCost.findUniqueOrThrow({
        where: { id },
        include: { allocations: true },
      });

      const onStock = cost.allocations
        .filter((row) => row.stockCost?.gt(0))
        .sort(lockOrder);
      for (const row of onStock) {
        const landed = await tx.stockMovement.findFirst({
          where: {
            sourceType: 'LC',
            sourceId: id,
            sourceLineId: row.id,
            type: StockMovementType.LANDED_COST,
          },
        });
        if (!landed) {
          throw new InternalServerErrorException(
            `The LANDED_COST movement of ${cost.code} (allocation ${row.id}) is missing`,
          );
        }
        const share = onHandShare(await this.stock.movementsAfter(tx, landed));
        await this.stock.removeCost(tx, {
          productId: landed.productId,
          warehouseId: landed.warehouseId,
          value: m2(row.stockCost!.times(share)),
          type: StockMovementType.LANDED_COST_CANCEL,
          userId,
          sourceType: 'LC',
          sourceId: id,
          sourceLineId: row.id,
          sourceCode: cost.code,
        });
      }

      // the reversal, last step, same transaction (Week 4 rule 4)
      await this.journal.reverseDocument(tx, 'LC', id, userId);
      await this.audit.log(tx, {
        user: authUser,
        action: AuditAction.CANCEL,
        entityType: 'PurchaseCost',
        entityId: id,
        entityCode: cost.code,
        branchId: cost.branchId,
      });
    });
    return ok('Purchase cost cancelled successfully', await this.getDetail(id));
  }
}
