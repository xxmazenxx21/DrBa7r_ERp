import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { JournalEntry, Prisma } from '../../generated/prisma/client.js';
import {
  AccountType,
  DocumentStatus,
  ItemType,
  JournalSource,
  MaintenanceStatus,
  StockMovementType,
  VoucherType,
} from '../../generated/prisma/enums.js';
import { NumberingService } from '../numbering/numbering.service';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { DecimalInput } from '../utils/document/document-totals';
import { cairoDate, invalidStatus } from '../utils/document/document-lines';
import { SystemAccount } from '../utils/accounting/system-accounts';
import {
  buildPurchaseInvoiceEntry,
  buildPurchaseReturnEntry,
  buildSalesInvoiceEntry,
  buildSalesReturnEntry,
  returnRate,
} from './document-entries';
import {
  buildOpeningBalanceEntry,
  buildStockAdjustmentEntry,
  buildStockCountEntry,
  buildTransferEntry,
  OpeningParty,
  PartyType,
  stockAdjustmentValue,
} from './stock-entries';
import { buildVoucherEntry } from './voucher-entries';
import { buildCashTransferEntry } from './cash-entries';
import { buildMaintenanceEntry, buildScrapNoteEntry } from './service-entries';
import {
  buildVehicleDayEntry,
  buildVehicleExpenseEntry,
} from './fleet-entries';
import { buildPurchaseCostEntry } from './purchase-cost-entries';
import { buildEmployeeAdvanceEntry, buildPayrollEntry } from './hr-entries';
import { monthText } from '../utils/document/month';
import type { StockResult } from '../stock/stock.service';

type Tx = Prisma.TransactionClient;

/**
 * A branch-scope filter on JournalEntry (Week 5 Task 4): {} = every branch,
 * { branchId } = only that branch (= branchWhere(user) of the caller).
 */
export type EntryScope = { branchId?: string };
const ZERO = new Prisma.Decimal(0);

/** One line given to record() / the manual-entry writes. */
export interface JournalLineInput {
  /** An Account id, or a system key ('CASH', 'CUSTOMERS' ... see SystemAccount). */
  account: string;
  debit?: DecimalInput | null;
  credit?: DecimalInput | null;
  customerId?: string | null; // required on CUSTOMERS (1103), else null
  supplierId?: string | null; // required on SUPPLIERS (2101), else null
  warehouseId?: string | null; // required on INVENTORY (1104), else null
  employeeId?: string | null; // required on EMPLOYEE_RECEIVABLES (1107), else null
  vehicleId?: string | null; // optional, on EXPENSE accounts only
  branchId?: string | null; // default: the entry's branchId
  description?: string | null;
}

/** What record() needs to write an automatic (POSTED) entry. */
export interface RecordEntryInput {
  entryDate: Date; // the DOCUMENT date (@db.Date)
  description: string;
  sourceType: JournalSource;
  sourceId?: string | null;
  sourceCode?: string | null;
  branchId?: string | null;
  userId: string;
  lines: JournalLineInput[];
}

/** The header fields of a manual entry. */
export interface ManualHeaderInput {
  entryDate?: Date;
  description?: string;
  branchId?: string | null;
}

/**
 * A line after resolve(): account id known, amounts as Decimals, zero lines
 * dropped. `index` = its position in the INPUT (for "lines.N.<field>" errors).
 */
export interface ResolvedLine {
  index: number;
  accountId: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  customerId: string | null;
  supplierId: string | null;
  warehouseId: string | null;
  employeeId: string | null;
  vehicleId: string | null;
  branchId: string | null;
  description: string | null;
}

/**
 * The sources that have ONE entry each, found again by sourceKey
 * "<sourceType>:<sourceId>" (documents and stock movements). The others
 * (MANUAL, CUSTOMER_OPENING, SUPPLIER_OPENING) have no key: they can have
 * several entries.
 */
const KEYED_SOURCES: ReadonlySet<JournalSource> = new Set<JournalSource>([
  JournalSource.PI,
  JournalSource.PR,
  JournalSource.SI,
  JournalSource.SR,
  JournalSource.ST,
  JournalSource.SC,
  JournalSource.RV,
  JournalSource.PV,
  JournalSource.VX,
  JournalSource.VD,
  JournalSource.CT,
  JournalSource.SW,
  JournalSource.MO,
  JournalSource.LC,
  JournalSource.EA,
  JournalSource.PY,
  JournalSource.OPENING_STOCK,
  JournalSource.STOCK_ADJUSTMENT,
]);

const SYSTEM_KEYS: ReadonlySet<string> = new Set(Object.values(SystemAccount));

/** The trade documents of Task 4 (purchase / sales invoices and returns). */
type TradeDocumentType = 'PI' | 'PR' | 'SI' | 'SR';

/**
 * The documents that recordDocument() / reverseDocument() handle: the trade
 * documents (Task 4) + stock transfer ST and stock count SC (Task 5) +
 * receipt voucher RV and payment voucher PV (Task 7) + vehicle expense VX
 * (Week 7 Task 2) + vehicle day VD (Week 7 Task 3) + cash transfer CT
 * (Week 8 Task 1) + scrap note SW (Week 8 Task 2) + maintenance order MO
 * (Week 8 Task 3) + purchase cost LC (Week 10 Task 3) +
 * employee advance EA and payroll PY (Week 11).
 */
export type EntryDocumentType =
  | TradeDocumentType
  | 'ST'
  | 'SC'
  | 'RV'
  | 'PV'
  | 'VX'
  | 'VD'
  | 'CT'
  | 'SW'
  | 'MO'
  | 'LC'
  | 'EA'
  | 'PY';

/**
 * A maintenance order that was delivered, as the document it is for the
 * journal: DELIVERED = POSTED, cancelled after the delivery = CANCELLED.
 */
export const deliveredDocStatus = (
  status: MaintenanceStatus,
): DocumentStatus =>
  status === MaintenanceStatus.CANCELLED
    ? DocumentStatus.CANCELLED
    : DocumentStatus.POSTED;

/**
 * The documents whose cancel moves stock (reverseDocument() reads those
 * movements). LC (Week 10): its cancel moves a VALUE (LANDED_COST_CANCEL,
 * quantity 0), read the same way.
 */
type StockDocumentType = TradeDocumentType | 'ST' | 'SW' | 'MO' | 'LC';

/** The voucherType that each voucher document type must have. */
const VOUCHER_TYPE = { RV: VoucherType.RECEIPT, PV: VoucherType.PAYMENT };

/** The stock movements that carry the value of each document's goods. */
const DOCUMENT_MOVEMENT: Record<TradeDocumentType, StockMovementType> = {
  PI: StockMovementType.PURCHASE,
  PR: StockMovementType.PURCHASE_RETURN,
  SI: StockMovementType.SALE,
  SR: StockMovementType.SALE_RETURN,
};

/**
 * The stock movements a document's CANCEL writes. The reversal of its entry
 * takes every INVENTORY amount from them (Week 4 rule 7), not from the
 * original entry: goods that leave on a cancel leave at the CURRENT average
 * (PURCHASE_CANCEL, SALE_RETURN_CANCEL, TRANSFER_IN_CANCEL), so their value
 * can differ from what came in; the difference goes to INVENTORY_VARIANCE.
 */
const CANCEL_MOVEMENTS: Record<
  StockDocumentType,
  readonly StockMovementType[]
> = {
  PI: [StockMovementType.PURCHASE_CANCEL],
  PR: [StockMovementType.PURCHASE_RETURN_CANCEL],
  SI: [StockMovementType.SALE_CANCEL],
  SR: [StockMovementType.SALE_RETURN_CANCEL],
  ST: [
    StockMovementType.TRANSFER_OUT_CANCEL,
    StockMovementType.TRANSFER_IN_CANCEL,
  ],
  SW: [StockMovementType.SCRAP_CANCEL], // the cost they left with
  MO: [StockMovementType.MAINTENANCE_CANCEL], // the cost they left with
  // Week 10 decision 7: only the part still in the warehouse is taken off
  // the average; the rest (already charged to the goods sold) -> 5102.
  LC: [StockMovementType.LANDED_COST_CANCEL],
};

/** A line of a reversing entry (no index: it is never a user's input). */
type ReversalLine = Omit<ResolvedLine, 'index'>;

/** An entry with its lines, as reverse() reads it. */
type EntryWithLines = Prisma.JournalEntryGetPayload<{
  include: { lines: true };
}>;

/** The pure mirror of an entry's lines: debit <-> credit, same order. */
const mirrorLines = (original: EntryWithLines): ReversalLine[] =>
  original.lines.map((l) => ({
    accountId: l.accountId,
    debit: l.credit,
    credit: l.debit,
    customerId: l.customerId,
    supplierId: l.supplierId,
    warehouseId: l.warehouseId,
    employeeId: l.employeeId,
    vehicleId: l.vehicleId,
    branchId: l.branchId,
    description: l.description,
  }));

/** A document that has (or had) an effect: POSTED, or POSTED then CANCELLED. */
const HAS_EFFECT: ReadonlySet<DocumentStatus> = new Set<DocumentStatus>([
  DocumentStatus.POSTED,
  DocumentStatus.CANCELLED,
]);

const isService = (l: { product: { itemType: ItemType } }) =>
  l.product.itemType === ItemType.SERVICE;

/** "<sourceType>:<sourceId>" for a keyed source, else null. */
export function sourceKeyOf(
  sourceType: JournalSource,
  sourceId?: string | null,
): string | null {
  return sourceId && KEYED_SOURCES.has(sourceType)
    ? `${sourceType}:${sourceId}`
    : null;
}

/**
 * Does the entry have at least one amount? false = nothing to record (a
 * document whose amounts are all 0, a stock count with no difference):
 * recordDocument() writes NO entry for it, on purpose.
 */
export function hasAmounts(input: RecordEntryInput): boolean {
  return input.lines.some(
    (l) =>
      !new Prisma.Decimal(l.debit ?? 0).isZero() ||
      !new Prisma.Decimal(l.credit ?? 0).isZero(),
  );
}

const fail = (message: string, code: ErrorCode, field: string) =>
  new BadRequestException(errorBody(400, message, code, field));

/**
 * Journal entries (قيود اليومية). THE ONLY code that writes JournalEntry and
 * JournalLine (Week 4 rule 1), like StockService for the stock.
 *
 * - record(tx, input): an automatic entry, POSTED, inside the CALLER's
 *   transaction (rule 3: after the stock movements of the post / cancel).
 * - reverse(tx, entryId, userId): cancel = the original becomes CANCELLED
 *   and a reversing entry (same date, debit <-> credit) is POSTED (rule 4).
 * - reverseBySource(tx, sourceType, sourceId, userId): the same, found by the
 *   document; nothing to do for an old document that has no entry.
 * - recordDocument(tx, 'PI' | 'PR' | 'SI' | 'SR', id, userId) /
 *   reverseDocument(...): the entry of a purchase / sales invoice or return,
 *   built by document-entries.ts from what is stored in the db (Task 4);
 *   also 'ST' | 'SC' (stock transfer / count, stock-entries.ts, Task 5),
 *   'RV' | 'PV' (receipt / payment voucher, voucher-entries.ts, Task 7),
 *   'VX' / 'VD' (vehicle expense / day, fleet-entries.ts, Week 7 Tasks 2, 3)
 *   'CT' (cash transfer, cash-entries.ts, Week 8 Task 1), 'SW' (scrap
 *   note, service-entries.ts, Week 8 Task 2), 'LC' (purchase cost,
 *   purchase-cost-entries.ts, Week 10 Task 3), 'EA' (employee advance) and
 *   'PY' (payroll), both hr-entries.ts, Week 11.
 * - recordStockAdjustment(tx, result, 'OPENING' | 'ADJUSTMENT', userId): the
 *   entry of POST / PATCH / DELETE product-inventory (Task 5).
 * - recordPartyOpening / replacePartyOpening: the opening balance of a
 *   customer / supplier (Task 5).
 * - createDraft / updateDraft / deleteDraft / postDraft: the manual entry
 *   (JournalEntriesService checks the request, then calls these).
 * None of them opens its own transaction: they take `tx` from the caller.
 */
@Injectable()
export class JournalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
  ) {}

  // ------------------------------------------------------------ accounts

  /** The id of a system account (SystemAccount.CASH -> 'acc-1101'). */
  async accountId(tx: Tx, key: SystemAccount): Promise<string> {
    const account = await tx.account.findFirst({
      where: { systemKey: key, deletedAt: null },
      select: { id: true },
    });
    if (!account) {
      // The migration inserts them and they can't be deleted: a broken DB.
      throw new InternalServerErrorException(
        `System account ${key} is missing`,
      );
    }
    return account.id;
  }

  /**
   * The cash box of a branch (decision 8): Branch.cashAccountId, or the main
   * cash box 1101 when the branch has none (or no branch is given).
   */
  async branchCashAccountId(tx: Tx, branchId?: string | null) {
    if (branchId) {
      const branch = await tx.branch.findUnique({
        where: { id: branchId },
        select: { cashAccountId: true },
      });
      if (branch?.cashAccountId) return branch.cashAccountId;
    }
    return this.accountId(tx, SystemAccount.CASH);
  }

  /**
   * The cash account of a SALES invoice / return (rule 4 of Week 7): THE ONLY
   * place that decides it. A vehicle's warehouse -> the vehicle's custody
   * account (a van sale: the cash is with the driver), anything else -> the
   * branch's cash box, as before. Used by tradeEntryInput(), so posting, the
   * backfill and the integrity check all agree. Purchases don't use it.
   */
  async documentCashAccountId(
    tx: Tx,
    branchId: string | null,
    warehouseId: string | null,
  ): Promise<string> {
    if (warehouseId) {
      // No deletedAt filter: the old documents of a deleted vehicle keep its custody.
      const vehicle = await tx.vehicle.findFirst({
        where: { warehouseId },
        select: { custodyAccountId: true },
      });
      if (vehicle) return vehicle.custodyAccountId;
    }
    return this.branchCashAccountId(tx, branchId);
  }

  // ------------------------------------------------------------ lines

  /**
   * Turns input lines into ResolvedLines: a system key becomes its account
   * id, null amounts become 0, and lines with debit = credit = 0 are dropped
   * (an entry of a document with no tax simply has no tax line).
   */
  async resolve(tx: Tx, lines: JournalLineInput[]): Promise<ResolvedLine[]> {
    const resolved: ResolvedLine[] = [];
    for (const [index, line] of lines.entries()) {
      const debit = new Prisma.Decimal(line.debit ?? 0);
      const credit = new Prisma.Decimal(line.credit ?? 0);
      if (debit.isZero() && credit.isZero()) continue;
      resolved.push({
        index,
        accountId: SYSTEM_KEYS.has(line.account)
          ? await this.accountId(tx, line.account as SystemAccount)
          : line.account,
        debit,
        credit,
        customerId: line.customerId ?? null,
        supplierId: line.supplierId ?? null,
        warehouseId: line.warehouseId ?? null,
        employeeId: line.employeeId ?? null,
        vehicleId: line.vehicleId ?? null,
        branchId: line.branchId ?? null,
        description: line.description ?? null,
      });
    }
    return resolved;
  }

  /**
   * The rules of every entry (rule 2), automatic or manual. Errors carry
   * "lines.N.<field>" (N = the position in the input):
   *  - every line: debit OR credit (not both), never negative
   *    -> 400 UNBALANCED_ENTRY; at most 2 decimals -> 400 BAD_REQUEST
   *  - the account: active (else 400 DOES_NOT_EXIST lines.N.accountId) and a
   *    LEAF (a group -> 400 BAD_REQUEST lines.N.accountId)
   *  - customerId required on CUSTOMERS (1103) and forbidden elsewhere; the
   *    same for supplierId / SUPPLIERS (2101), warehouseId / INVENTORY
   *    (1104) and employeeId / EMPLOYEE_RECEIVABLES (1107)
   *    -> 400 BAD_REQUEST on that field
   *  - vehicleId: optional, on an EXPENSE account only -> 400 BAD_REQUEST
   *    lines.N.vehicleId (Week 7 rule 3)
   *  - at least 2 lines, total debit = total credit -> 400 UNBALANCED_ENTRY
   *    field "lines" (the message has both totals)
   */
  async assertLines(tx: Tx, lines: ResolvedLine[]): Promise<void> {
    for (const line of lines) {
      const at = (field: string) => `lines.${line.index}.${field}`;
      for (const side of ['debit', 'credit'] as const) {
        if (line[side].isNegative()) {
          throw fail(
            `${side} can't be negative`,
            ErrorCode.UNBALANCED_ENTRY,
            at(side),
          );
        }
        if (line[side].decimalPlaces() > 2) {
          throw fail(
            `${side} must have at most 2 decimal places`,
            ErrorCode.BAD_REQUEST,
            at(side),
          );
        }
      }
      if (line.debit.gt(0) && line.credit.gt(0)) {
        throw fail(
          'A line is a debit OR a credit, not both',
          ErrorCode.UNBALANCED_ENTRY,
          `lines.${line.index}`,
        );
      }

      const account = await tx.account.findFirst({
        where: { id: line.accountId, deletedAt: null },
        select: { isGroup: true, systemKey: true, type: true },
      });
      if (!account) {
        throw fail(
          'accountId does not exist',
          ErrorCode.DOES_NOT_EXIST,
          at('accountId'),
        );
      }
      if (account.isGroup) {
        throw fail(
          'accountId must be a leaf account (entries never go on a group account)',
          ErrorCode.BAD_REQUEST,
          at('accountId'),
        );
      }
      const parties = [
        ['customerId', SystemAccount.CUSTOMERS, 'customers', '1103'],
        ['supplierId', SystemAccount.SUPPLIERS, 'suppliers', '2101'],
        ['warehouseId', SystemAccount.INVENTORY, 'inventory', '1104'],
        ['employeeId', SystemAccount.EMPLOYEE_RECEIVABLES, 'employees', '1107'],
      ] as const;
      for (const [field, key, name, code] of parties) {
        const onIt = account.systemKey === key;
        if (onIt && !line[field]) {
          throw fail(
            `${field} is required on the ${name} account (${code})`,
            ErrorCode.BAD_REQUEST,
            at(field),
          );
        }
        if (!onIt && line[field]) {
          throw fail(
            `${field} is only allowed on the ${name} account (${code})`,
            ErrorCode.BAD_REQUEST,
            at(field),
          );
        }
      }
      if (line.vehicleId && account.type !== AccountType.EXPENSE) {
        throw fail(
          'vehicleId is only allowed on an expense account',
          ErrorCode.BAD_REQUEST,
          at('vehicleId'),
        );
      }
    }

    if (lines.length < 2) {
      throw fail(
        'An entry needs at least 2 lines with an amount (a debit and a credit)',
        ErrorCode.UNBALANCED_ENTRY,
        'lines',
      );
    }
    const { debit, credit } = this.totals(lines);
    if (!debit.eq(credit)) {
      throw fail(
        `The entry is not balanced: total debit ${debit.toFixed(2)} != total credit ${credit.toFixed(2)}`,
        ErrorCode.UNBALANCED_ENTRY,
        'lines',
      );
    }
  }

  private totals(lines: { debit: Prisma.Decimal; credit: Prisma.Decimal }[]) {
    return {
      debit: lines.reduce((s, l) => s.plus(l.debit), ZERO),
      credit: lines.reduce((s, l) => s.plus(l.credit), ZERO),
    };
  }

  /** Line rows for a nested create, numbered 1, 2, 3 ... */
  private lineRows(lines: ResolvedLine[], branchId: string | null) {
    return lines.map((l, i) => ({
      lineNo: i + 1,
      accountId: l.accountId,
      debit: l.debit,
      credit: l.credit,
      customerId: l.customerId,
      supplierId: l.supplierId,
      warehouseId: l.warehouseId,
      employeeId: l.employeeId,
      vehicleId: l.vehicleId,
      branchId: l.branchId ?? branchId,
      description: l.description,
    }));
  }

  // ------------------------------------------------------------ automatic entries

  /**
   * Writes an automatic entry, POSTED, in the caller's transaction.
   * Idempotent: a keyed source (see KEYED_SOURCES) that already has its entry
   * gets that entry back and nothing is written (a double call, the backfill
   * of Task 6). Lines are resolved and checked (assertLines); the number is
   * JE-<year of entryDate>-NNNNNN.
   */
  async record(tx: Tx, input: RecordEntryInput): Promise<JournalEntry> {
    const key = sourceKeyOf(input.sourceType, input.sourceId);
    if (key) {
      const existing = await tx.journalEntry.findUnique({
        where: { sourceKey: key },
      });
      if (existing) return existing;
    }
    const lines = await this.resolve(tx, input.lines);
    await this.assertLines(tx, lines);
    const { debit } = this.totals(lines);
    const branchId = input.branchId ?? null;
    const code = await this.numbering.next(tx, 'JE', input.entryDate);
    return tx.journalEntry.create({
      data: {
        code,
        entryDate: input.entryDate,
        description: input.description,
        status: DocumentStatus.POSTED,
        postedBy: input.userId,
        postedDate: new Date(),
        sourceType: input.sourceType,
        sourceId: input.sourceId ?? null,
        sourceCode: input.sourceCode ?? null,
        sourceKey: key,
        branchId,
        totalDebit: debit,
        totalCredit: debit,
        createdBy: input.userId,
        lines: { create: this.lineRows(lines, branchId) },
      },
    });
  }

  /**
   * Cancels a POSTED entry (rule 4): ONE conditional write POSTED -> CANCELLED
   * (twice -> 409 INVALID_STATUS), then a new POSTED entry with the same
   * lines, debit <-> credit, the SAME entryDate (decision 11), isReversal,
   * reversalOfId, description "عكس قيد JE-...", sourceKey "<key>:REVERSAL".
   * A reversing entry itself can't be reversed (400 field isReversal).
   * Returns the reversing entry. Used by the manual entry and the vouchers;
   * a document with stock uses reverseDocument() (inventory from the cancel
   * movements).
   */
  async reverse(
    tx: Tx,
    entryId: string,
    userId: string,
    scope: EntryScope = {},
  ) {
    return this.reverseWith(
      tx,
      entryId,
      userId,
      (original) => Promise.resolve(mirrorLines(original)),
      scope,
    );
  }

  /**
   * reverse() with the reversing lines built by `buildLines` from the
   * original (after the claim, so the original is locked). The lines are
   * checked like any entry (assertLines: balanced, leaf accounts ...).
   * `scope` = the caller's branch scope (Week 5 Task 4, manual entry): an
   * entry outside it is 404, like a missing one.
   */
  private async reverseWith(
    tx: Tx,
    entryId: string,
    userId: string,
    buildLines: (original: EntryWithLines) => Promise<ReversalLine[]>,
    scope: EntryScope = {},
  ) {
    const claimed = await tx.journalEntry.updateMany({
      where: {
        id: entryId,
        deletedAt: null,
        status: DocumentStatus.POSTED,
        isReversal: false,
        ...scope,
      },
      data: {
        status: DocumentStatus.CANCELLED,
        cancelledBy: userId,
        cancelledDate: new Date(),
        modifiedBy: userId,
      },
    });
    if (claimed.count === 0) {
      const entry = await this.getActive(tx, entryId, scope);
      if (entry.isReversal) {
        throw fail(
          "A reversing entry can't be cancelled",
          ErrorCode.BAD_REQUEST,
          'isReversal',
        );
      }
      throw invalidStatus(
        `This entry is ${entry.status}: only a POSTED entry can be cancelled`,
      );
    }
    const original = await tx.journalEntry.findUniqueOrThrow({
      where: { id: entryId },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    const lines = (await buildLines(original))
      .filter((l) => !l.debit.isZero() || !l.credit.isZero())
      .map((l, index) => ({ ...l, index }));
    await this.assertLines(tx, lines);
    const { debit } = this.totals(lines);
    const code = await this.numbering.next(tx, 'JE', original.entryDate);
    return tx.journalEntry.create({
      data: {
        code,
        entryDate: original.entryDate,
        description: `عكس قيد ${original.code}`,
        status: DocumentStatus.POSTED,
        postedBy: userId,
        postedDate: new Date(),
        sourceType: original.sourceType,
        sourceId: original.sourceId,
        sourceCode: original.sourceCode,
        sourceKey: original.sourceKey ? `${original.sourceKey}:REVERSAL` : null,
        isReversal: true,
        reversalOfId: original.id,
        branchId: original.branchId,
        totalDebit: debit,
        totalCredit: debit,
        createdBy: userId,
        lines: { create: this.lineRows(lines, original.branchId) },
      },
    });
  }

  /**
   * The reversing lines of a document whose cancel moved stock (PI PR SI SR
   * ST SW MO, and LC: a value without a quantity): the mirror of the original, but every INVENTORY line is replaced by
   * the value of the document's CANCEL movements in that warehouse
   * (Σ totalCost: + = goods came back in = debit, - = goods went out =
   * credit; the line keeps the original line's place, branch and
   * description). Whatever is then needed to balance -> ONE
   * INVENTORY_VARIANCE line "فرق تكلفة إلغاء <code>" (debit or credit).
   * A cancel at the SAME cost (PR, SI, SW, MO) gives difference 0 = the pure mirror.
   */
  private async cancelReversalLines(
    tx: Tx,
    type: StockDocumentType,
    id: string,
    original: EntryWithLines,
  ): Promise<ReversalLine[]> {
    const inventoryId = await this.accountId(tx, SystemAccount.INVENTORY);
    const moved = await tx.stockMovement.groupBy({
      by: ['warehouseId'],
      where: {
        sourceType: type,
        sourceId: id,
        type: { in: [...CANCEL_MOVEMENTS[type]] },
      },
      _sum: { totalCost: true },
      orderBy: { warehouseId: 'asc' },
    });
    const value = new Map(
      moved.map((m) => [m.warehouseId, m._sum.totalCost ?? ZERO]),
    );
    const side = (v: Prisma.Decimal) => ({
      debit: v.gt(0) ? v : ZERO,
      credit: v.isNegative() ? v.neg() : ZERO,
    });

    const lines: ReversalLine[] = [];
    const placed = new Set<string>();
    for (const line of mirrorLines(original)) {
      if (line.accountId !== inventoryId) {
        lines.push(line);
        continue;
      }
      const warehouseId = line.warehouseId!;
      if (placed.has(warehouseId)) continue; // one line per warehouse
      placed.add(warehouseId);
      lines.push({ ...line, ...side(value.get(warehouseId) ?? ZERO) });
    }
    for (const [warehouseId, v] of value) {
      if (placed.has(warehouseId)) continue; // not expected: no original line
      lines.push({
        accountId: inventoryId,
        ...side(v),
        customerId: null,
        supplierId: null,
        warehouseId,
        employeeId: null,
        vehicleId: null,
        branchId: original.branchId,
        description: null,
      });
    }

    const { debit, credit } = this.totals(lines);
    const difference = debit.minus(credit);
    if (!difference.isZero()) {
      lines.push({
        accountId: await this.accountId(tx, SystemAccount.INVENTORY_VARIANCE),
        debit: difference.isNegative() ? difference.neg() : ZERO,
        credit: difference.gt(0) ? difference : ZERO,
        customerId: null,
        supplierId: null,
        warehouseId: null,
        employeeId: null,
        vehicleId: null,
        branchId: original.branchId,
        description: `فرق تكلفة إلغاء ${original.sourceCode ?? original.code}`,
      });
    }
    return lines;
  }

  /**
   * Reverses the entry of a document (sourceKey "<sourceType>:<sourceId>").
   * No entry (an old document from before the backfill) -> does nothing and
   * returns null. Already reversed -> returns that reversal (idempotent).
   */
  async reverseBySource(
    tx: Tx,
    sourceType: JournalSource,
    sourceId: string,
    userId: string,
  ): Promise<JournalEntry | null> {
    const key = sourceKeyOf(sourceType, sourceId);
    if (!key) return null;
    const original = await tx.journalEntry.findUnique({
      where: { sourceKey: key },
    });
    if (!original) return null;
    const done = await tx.journalEntry.findUnique({
      where: { sourceKey: `${key}:REVERSAL` },
    });
    if (done) return done;
    return this.reverse(tx, original.id, userId);
  }

  // ------------------------------------------------------------ document entries

  /**
   * The automatic entry of a purchase / sales invoice or return (Task 4),
   * of a stock transfer ST or a stock count SC (Task 5, stock-entries.ts).
   * Called as the LAST step of the document's post(), in the same
   * transaction (after its stock movements), and by the backfill (Task 6)
   * for old documents. It loads everything from the db with `tx` (the
   * document, its lines + product.itemType, its stock movements, the linked
   * invoice's exchangeRate for a return, the cash account), builds the
   * entry with the pure builders of document-entries.ts and writes it with
   * record() (idempotent: a document that already has its entry gets it back).
   * Works for any POSTED or CANCELLED document (a CANCELLED one keeps its
   * original movements; the backfill then reverses the entry).
   * A document where every amount is 0 has nothing to record: returns null.
   */
  async recordDocument(
    tx: Tx,
    type: EntryDocumentType,
    id: string,
    userId: string,
  ): Promise<JournalEntry | null> {
    return this.recordIfAny(
      tx,
      await this.buildDocumentEntry(tx, type, id, userId),
    );
  }

  /**
   * The entry recordDocument() would write for this document, WITHOUT
   * writing it (reads only). The integrity check (Task 8) uses it to tell a
   * document whose entry is missing from one that has none on purpose
   * (every amount 0: hasAmounts() false).
   */
  async buildDocumentEntry(
    tx: Tx,
    type: EntryDocumentType,
    id: string,
    userId: string,
  ): Promise<RecordEntryInput> {
    return type === 'ST'
      ? await this.transferEntryInput(tx, id, userId)
      : type === 'SC'
        ? await this.stockCountEntryInput(tx, id, userId)
        : type === 'RV' || type === 'PV'
          ? await this.voucherEntryInput(tx, type, id, userId)
          : type === 'VX'
            ? await this.vehicleExpenseEntryInput(tx, id, userId)
            : type === 'VD'
              ? await this.vehicleDayEntryInput(tx, id, userId)
              : type === 'CT'
                ? await this.cashTransferEntryInput(tx, id, userId)
                : type === 'SW'
                  ? await this.scrapNoteEntryInput(tx, id, userId)
                  : type === 'MO'
                    ? await this.maintenanceEntryInput(tx, id, userId)
                    : type === 'LC'
                      ? await this.purchaseCostEntryInput(tx, id, userId)
                      : type === 'EA'
                        ? await this.employeeAdvanceEntryInput(tx, id, userId)
                        : type === 'PY'
                          ? await this.payrollEntryInput(tx, id, userId)
                          : await this.tradeEntryInput(tx, type, id, userId);
  }

  /** Writes the entry, unless every amount is 0 (then nothing, null). */
  private recordIfAny(
    tx: Tx,
    input: RecordEntryInput,
  ): Promise<JournalEntry | null> {
    // e.g. free goods, a count with no difference
    if (!hasAmounts(input)) return Promise.resolve(null);
    return this.record(tx, input);
  }

  /** PI / PR / SI / SR (Task 4): the document, its lines and movements. */
  private async tradeEntryInput(
    tx: Tx,
    type: TradeDocumentType,
    id: string,
    userId: string,
  ): Promise<RecordEntryInput> {
    const movements = await tx.stockMovement.findMany({
      where: { sourceType: type, sourceId: id, type: DOCUMENT_MOVEMENT[type] },
      select: { totalCost: true },
      orderBy: { id: 'asc' },
    });
    const lineSelect = {
      select: { lineTotal: true, product: { select: { itemType: true } } },
      orderBy: { id: 'asc' as const },
    };
    const party = { select: { id: true, name: true } };
    let input: RecordEntryInput;

    if (type === 'PI') {
      const doc = await tx.purchaseInvoice.findUniqueOrThrow({
        where: { id },
        include: { supplier: party, lines: lineSelect },
      });
      this.assertHasEffect(type, doc);
      input = buildPurchaseInvoiceEntry({
        ...doc,
        date: doc.invoiceDate,
        rate: doc.exchangeRate,
        cashAccountId: await this.branchCashAccountId(tx, doc.branchId),
        userId,
        lines: doc.lines.map((l) => ({
          lineTotal: l.lineTotal,
          isService: isService(l),
        })),
        movements,
      });
    } else if (type === 'PR') {
      const doc = await tx.purchaseReturn.findUniqueOrThrow({
        where: { id },
        include: {
          supplier: party,
          lines: lineSelect,
          purchaseInvoice: { select: { exchangeRate: true } },
        },
      });
      this.assertHasEffect(type, doc);
      input = buildPurchaseReturnEntry({
        ...doc,
        date: doc.returnDate,
        // decision 15: the linked invoice's rate, not linked = 1
        rate: returnRate(doc.purchaseInvoice),
        cashAccountId: await this.branchCashAccountId(tx, doc.branchId),
        userId,
        lines: doc.lines.map((l) => ({
          lineTotal: l.lineTotal,
          isService: isService(l),
        })),
        movements,
      });
    } else if (type === 'SI') {
      const doc = await tx.salesInvoice.findUniqueOrThrow({
        where: { id },
        include: { customer: party },
      });
      this.assertHasEffect(type, doc);
      input = buildSalesInvoiceEntry({
        ...doc,
        date: doc.invoiceDate,
        rate: doc.exchangeRate,
        // a van's warehouse -> its custody (Week 7 rule 4)
        cashAccountId: await this.documentCashAccountId(
          tx,
          doc.branchId,
          doc.warehouseId,
        ),
        userId,
        movements,
      });
    } else {
      const doc = await tx.salesReturn.findUniqueOrThrow({
        where: { id },
        include: {
          customer: party,
          salesInvoice: { select: { exchangeRate: true } },
        },
      });
      this.assertHasEffect(type, doc);
      input = buildSalesReturnEntry({
        ...doc,
        date: doc.returnDate,
        rate: returnRate(doc.salesInvoice), // always linked
        // a van's warehouse -> its custody (Week 7 rule 4)
        cashAccountId: await this.documentCashAccountId(
          tx,
          doc.branchId,
          doc.warehouseId,
        ),
        userId,
        movements,
      });
    }
    return input;
  }

  /**
   * ST (Task 5): the transfer, its two warehouses (+ branch) and its
   * TRANSFER_OUT / TRANSFER_IN movements (not the *_CANCEL ones: a cancelled
   * transfer keeps its original movements, its entry is reversed).
   */
  private async transferEntryInput(
    tx: Tx,
    id: string,
    userId: string,
  ): Promise<RecordEntryInput> {
    const warehouse = { select: { id: true, name: true, branchId: true } };
    const doc = await tx.stockTransfer.findUniqueOrThrow({
      where: { id },
      include: { fromWarehouse: warehouse, toWarehouse: warehouse },
    });
    this.assertHasEffect('ST', doc);
    const movements = await tx.stockMovement.findMany({
      where: {
        sourceType: 'ST',
        sourceId: id,
        type: {
          in: [StockMovementType.TRANSFER_OUT, StockMovementType.TRANSFER_IN],
        },
      },
      select: { type: true, totalCost: true },
      orderBy: { id: 'asc' },
    });
    return buildTransferEntry({
      id: doc.id,
      code: doc.code,
      date: doc.transferDate,
      from: doc.fromWarehouse,
      to: doc.toWarehouse,
      outMovements: movements.filter(
        (m) => m.type === StockMovementType.TRANSFER_OUT,
      ),
      inMovements: movements.filter(
        (m) => m.type === StockMovementType.TRANSFER_IN,
      ),
      userId,
    });
  }

  /** SC (Task 5): the count, its warehouse (+ branch), its ADJUSTMENT movements. */
  private async stockCountEntryInput(
    tx: Tx,
    id: string,
    userId: string,
  ): Promise<RecordEntryInput> {
    const doc = await tx.stockCount.findUniqueOrThrow({
      where: { id },
      include: {
        warehouse: { select: { id: true, name: true, branchId: true } },
      },
    });
    this.assertHasEffect('SC', doc);
    const movements = await tx.stockMovement.findMany({
      where: {
        sourceType: 'SC',
        sourceId: id,
        type: StockMovementType.ADJUSTMENT,
      },
      select: { totalCost: true },
      orderBy: { id: 'asc' },
    });
    return buildStockCountEntry({
      id: doc.id,
      code: doc.code,
      date: doc.countDate,
      warehouse: doc.warehouse,
      movements,
      userId,
    });
  }

  /** RV / PV (Task 7): the voucher + the name of its party. */
  private async voucherEntryInput(
    tx: Tx,
    type: 'RV' | 'PV',
    id: string,
    userId: string,
  ): Promise<RecordEntryInput> {
    const name = { select: { name: true } };
    const doc = await tx.voucher.findUniqueOrThrow({
      where: { id },
      include: {
        customer: name,
        supplier: name,
        account: name,
        employee: { select: { fullName: true } },
      },
    });
    this.assertHasEffect(type, doc);
    if (doc.voucherType !== VOUCHER_TYPE[type]) {
      throw new InternalServerErrorException(
        `${doc.code} is a ${doc.voucherType} voucher, not ${type}`,
      );
    }
    return buildVoucherEntry({
      ...doc,
      date: doc.voucherDate,
      partyName:
        (doc.customer ?? doc.supplier ?? doc.account)?.name ??
        doc.employee?.fullName ??
        doc.partyType,
      userId,
    });
  }

  /** VX (Week 7 Task 2): the vehicle expense + its vehicle's plate number. */
  private async vehicleExpenseEntryInput(
    tx: Tx,
    id: string,
    userId: string,
  ): Promise<RecordEntryInput> {
    const doc = await tx.vehicleExpense.findUniqueOrThrow({
      where: { id },
      include: { vehicle: { select: { plateNumber: true } } },
    });
    this.assertHasEffect('VX', doc);
    return buildVehicleExpenseEntry({
      ...doc,
      date: doc.expenseDate,
      plateNumber: doc.vehicle.plateNumber,
      userId,
    });
  }

  /**
   * VD (Week 7 Task 3): the vehicle day (its stored amounts), its vehicle's
   * plate and custody, its driver's name, and the cash box that received:
   * cashAccountId, or the branch's when the day has none.
   */
  private async vehicleDayEntryInput(
    tx: Tx,
    id: string,
    userId: string,
  ): Promise<RecordEntryInput> {
    const doc = await tx.vehicleDay.findUniqueOrThrow({
      where: { id },
      include: {
        vehicle: { select: { plateNumber: true, custodyAccountId: true } },
        driver: { select: { fullName: true } },
      },
    });
    this.assertHasEffect('VD', doc);
    return buildVehicleDayEntry({
      ...doc,
      date: doc.dayDate,
      plateNumber: doc.vehicle.plateNumber,
      custodyAccountId: doc.vehicle.custodyAccountId,
      cashAccountId:
        doc.cashAccountId ?? (await this.branchCashAccountId(tx, doc.branchId)),
      driverName: doc.driver.fullName,
      // set by the close, always there on a POSTED / CANCELLED day
      expectedAmount: doc.expectedAmount ?? ZERO,
      handedAmount: doc.handedAmount ?? ZERO,
      cashShortage: doc.cashShortage ?? ZERO,
      userId,
    });
  }

  /** EA (Week 11): the employee advance + the employee's name. */
  private async employeeAdvanceEntryInput(
    tx: Tx,
    id: string,
    userId: string,
  ): Promise<RecordEntryInput> {
    const doc = await tx.employeeAdvance.findUniqueOrThrow({
      where: { id },
      include: { employee: { select: { fullName: true } } },
    });
    this.assertHasEffect('EA', doc);
    return buildEmployeeAdvanceEntry({
      ...doc,
      date: doc.advanceDate,
      employeeName: doc.employee.fullName,
      userId,
    });
  }

  /** PY (Week 11): the payroll as posting stored it: the header and its lines. */
  private async payrollEntryInput(
    tx: Tx,
    id: string,
    userId: string,
  ): Promise<RecordEntryInput> {
    const doc = await tx.payroll.findUniqueOrThrow({
      where: { id },
      include: {
        branch: { select: { name: true } },
        lines: {
          orderBy: [{ employee: { fullName: 'asc' } }, { employeeId: 'asc' }],
        },
      },
    });
    this.assertHasEffect('PY', doc);
    return buildPayrollEntry({
      ...doc,
      date: doc.payDate!, // a posted payroll always has both
      cashAccountId: doc.cashAccountId!,
      month: monthText(doc.month),
      branchName: doc.branch.name,
      userId,
    });
  }

  /** CT (Week 8 Task 1): the cash transfer + the names of its two accounts. */
  private async cashTransferEntryInput(
    tx: Tx,
    id: string,
    userId: string,
  ): Promise<RecordEntryInput> {
    const name = { select: { name: true } };
    const doc = await tx.cashTransfer.findUniqueOrThrow({
      where: { id },
      include: { fromAccount: name, toAccount: name },
    });
    this.assertHasEffect('CT', doc);
    return buildCashTransferEntry({
      ...doc,
      date: doc.transferDate,
      fromName: doc.fromAccount.name,
      toName: doc.toAccount.name,
      userId,
    });
  }

  /** SW (Week 8 Task 2): the scrap note, its warehouse, its SCRAP movements. */
  private async scrapNoteEntryInput(
    tx: Tx,
    id: string,
    userId: string,
  ): Promise<RecordEntryInput> {
    const doc = await tx.scrapNote.findUniqueOrThrow({
      where: { id },
      include: {
        warehouse: { select: { id: true, name: true, branchId: true } },
      },
    });
    this.assertHasEffect('SW', doc);
    const movements = await tx.stockMovement.findMany({
      where: { sourceType: 'SW', sourceId: id, type: StockMovementType.SCRAP },
      select: { totalCost: true },
      orderBy: { id: 'asc' },
    });
    return buildScrapNoteEntry({
      id: doc.id,
      code: doc.code,
      date: doc.scrapDate,
      branchId: doc.branchId,
      warehouse: doc.warehouse,
      movements,
      userId,
    });
  }

  /**
   * MO (Week 8 Task 3): the order, the names of its customer and product, its
   * MAINTENANCE movements. Only an order that was DELIVERED has them
   * (deliveredBy stays on a delivered order that was cancelled later).
   */
  private async maintenanceEntryInput(
    tx: Tx,
    id: string,
    userId: string,
  ): Promise<RecordEntryInput> {
    const name = { select: { name: true } };
    const doc = await tx.maintenanceOrder.findUniqueOrThrow({
      where: { id },
      include: { customer: name, product: name },
    });
    if (!doc.deliveredBy || !doc.deliveredDate || doc.deletedAt) {
      throw new InternalServerErrorException(
        `MO ${doc.code} is ${doc.status}: only a DELIVERED order has an entry`,
      );
    }
    const movements = await tx.stockMovement.findMany({
      where: {
        sourceType: 'MO',
        sourceId: id,
        type: StockMovementType.MAINTENANCE,
      },
      select: { totalCost: true, warehouseId: true },
      orderBy: [{ warehouseId: 'asc' }, { id: 'asc' }],
    });
    return buildMaintenanceEntry({
      id: doc.id,
      code: doc.code,
      date: doc.deliveredDate,
      branchId: doc.branchId,
      customerName: doc.customer.name,
      productName: doc.product.name,
      movements,
      userId,
    });
  }

  /**
   * LC (Week 10 Task 3): the purchase cost as posting stored it: the header,
   * its invoice's code, the payee's name (supplier or cash account), the
   * cogsCost of its allocations and its LANDED_COST movements (the value
   * that really went on the stock, Week 4 rule 7). Nothing is recomputed.
   */
  private async purchaseCostEntryInput(
    tx: Tx,
    id: string,
    userId: string,
  ): Promise<RecordEntryInput> {
    const name = { select: { name: true } };
    const doc = await tx.purchaseCost.findUniqueOrThrow({
      where: { id },
      include: {
        purchaseInvoice: { select: { code: true } },
        supplier: name,
        cashAccount: name,
        allocations: { select: { cogsCost: true }, orderBy: { id: 'asc' } },
      },
    });
    this.assertHasEffect('LC', doc);
    const movements = await tx.stockMovement.findMany({
      where: {
        sourceType: 'LC',
        sourceId: id,
        type: StockMovementType.LANDED_COST,
      },
      select: { totalCost: true },
      orderBy: { id: 'asc' },
    });
    return buildPurchaseCostEntry({
      id: doc.id,
      code: doc.code,
      date: doc.costDate,
      branchId: doc.branchId,
      warehouseId: doc.warehouseId,
      invoiceCode: doc.purchaseInvoice.code,
      payeeName: (doc.supplier ?? doc.cashAccount)?.name ?? '',
      cashAccountId: doc.cashAccountId,
      supplierId: doc.supplierId,
      totalAmount: doc.totalAmount,
      movements,
      allocations: doc.allocations,
      userId,
    });
  }

  /**
   * Cancels the automatic entry of a document: the LAST step of its cancel(),
   * in the same transaction, AFTER its cancel movements (the backfill of
   * Task 6 calls it too, for CANCELLED documents). The entry becomes
   * CANCELLED and a reversing entry with the same date is POSTED.
   * PI PR SI SR ST SW MO LC: the reversal's INVENTORY lines = the document's CANCEL
   * movements, the difference -> one 5102 line (cancelReversalLines, rule 7).
   * RV PV VX VD CT EA PY (no stock): the pure mirror (reverseBySource). SC has no cancel.
   * A document with no entry (posted before Task 4 and not backfilled yet)
   * -> nothing, null. Already reversed -> that reversal (idempotent).
   */
  async reverseDocument(
    tx: Tx,
    type: EntryDocumentType,
    id: string,
    userId: string,
  ): Promise<JournalEntry | null> {
    if (
      type === 'RV' ||
      type === 'PV' ||
      type === 'SC' ||
      type === 'VX' ||
      type === 'VD' ||
      type === 'CT' ||
      type === 'EA' ||
      type === 'PY'
    ) {
      return this.reverseBySource(tx, type, id, userId);
    }
    const key = sourceKeyOf(type, id)!;
    const original = await tx.journalEntry.findUnique({
      where: { sourceKey: key },
    });
    if (!original) return null;
    const done = await tx.journalEntry.findUnique({
      where: { sourceKey: `${key}:REVERSAL` },
    });
    if (done) return done;
    return this.reverseWith(tx, original.id, userId, (entry) =>
      this.cancelReversalLines(tx, type, id, entry),
    );
  }

  // ------------------------------------------------------------ stock adjustments

  /**
   * The entry of a manual stock change of product-inventory (Task 5), called
   * right after StockService.adjust() in the same transaction:
   *   POST   -> 'OPENING'    (OPENING_STOCK, INVENTORY / OPENING_BALANCE)
   *   PATCH / DELETE -> 'ADJUSTMENT' (STOCK_ADJUSTMENT, INVENTORY / 5102)
   * value = m2(newQty x newCost - oldQty x oldCost) from result.previous and
   * result.balance (rule 7's exception: a cost-only change has a value).
   * No movement (nothing changed) or value 0 -> no entry, null.
   * sourceId = the movement id; entryDate = today in Cairo (`date`: the
   * backfill of Task 6 passes the old movement's day instead, and builds
   * previous / balance from the stock movements: balanceAfter x avgCostAfter).
   * NOT for a stock count: its movements belong to the SC document, which has
   * its own entry (recordDocument 'SC') -> a movement with a sourceType is
   * skipped here.
   */
  async recordStockAdjustment(
    tx: Tx,
    result: Pick<StockResult, 'movement' | 'previous'> & {
      balance: { quantity: Prisma.Decimal; costPrice: Prisma.Decimal };
    },
    type: 'OPENING' | 'ADJUSTMENT',
    userId: string,
    date: Date = cairoDate(),
  ): Promise<JournalEntry | null> {
    const { movement, previous, balance } = result;
    if (!movement || !previous || movement.sourceType) return null;
    const value = stockAdjustmentValue(previous, balance);
    if (value.isZero()) return null;
    // One after the other: a transaction is ONE connection, which can't run
    // two queries at the same time (pg warns "client.query() when the client
    // is already executing a query").
    const warehouse = await tx.inventory.findUniqueOrThrow({
      where: { id: movement.warehouseId },
      select: { id: true, name: true, branchId: true },
    });
    const product = await tx.product.findUniqueOrThrow({
      where: { id: movement.productId },
      select: { code: true, name: true },
    });
    return this.record(
      tx,
      buildStockAdjustmentEntry({
        type,
        movementId: movement.id,
        date,
        value,
        warehouse,
        product,
        reason: movement.reason,
        userId,
      }),
    );
  }

  // ------------------------------------------------------------ opening balances

  /**
   * The opening-balance entry of a customer / supplier (Task 5), from its
   * STORED openingBalance (CUSTOMER_OPENING / SUPPLIER_OPENING; see
   * buildOpeningBalanceEntry). entryDate = the party's creation date (Cairo).
   * openingBalance 0 -> no entry, null. Called by create() in its transaction.
   */
  async recordPartyOpening(
    tx: Tx,
    type: PartyType,
    party: OpeningParty & { createdAt: Date },
    userId: string,
  ): Promise<JournalEntry | null> {
    return this.recordIfAny(
      tx,
      buildOpeningBalanceEntry(type, party, cairoDate(party.createdAt), userId),
    );
  }

  /**
   * After openingBalance changed (the party row is already updated, in the
   * caller's transaction): the last active opening entry of the party (if
   * any) is reversed (CANCELLED + a reversing entry, same date), then the new
   * one is recorded (if != 0). The caller checks the lock first.
   */
  async replacePartyOpening(
    tx: Tx,
    type: PartyType,
    party: OpeningParty & { createdAt: Date },
    userId: string,
  ): Promise<JournalEntry | null> {
    const last = await tx.journalEntry.findFirst({
      where: {
        sourceType:
          type === 'CUSTOMER'
            ? JournalSource.CUSTOMER_OPENING
            : JournalSource.SUPPLIER_OPENING,
        sourceId: party.id,
        status: DocumentStatus.POSTED,
        isReversal: false,
        deletedAt: null,
      },
      orderBy: [{ createdDate: 'desc' }, { code: 'desc' }],
    });
    if (last) await this.reverse(tx, last.id, userId);
    return this.recordPartyOpening(tx, type, party, userId);
  }

  /** Only a document that was posted has an entry (a bug otherwise: 500). */
  private assertHasEffect(
    type: EntryDocumentType,
    doc: { code: string; status: DocumentStatus; deletedAt: Date | null },
  ) {
    if (!HAS_EFFECT.has(doc.status) || doc.deletedAt) {
      throw new InternalServerErrorException(
        `${type} ${doc.code} is ${doc.status}: only a POSTED or CANCELLED document has an entry`,
      );
    }
  }

  // ------------------------------------------------------------ manual entries

  /**
   * A new MANUAL entry, DRAFT. The lines are checked now too (an unbalanced
   * draft is not saved). The number is taken now, like every document.
   */
  async createDraft(
    tx: Tx,
    header: Required<ManualHeaderInput>,
    lines: JournalLineInput[],
    userId: string,
  ): Promise<JournalEntry> {
    const resolved = await this.resolve(tx, lines);
    await this.assertLines(tx, resolved);
    const { debit } = this.totals(resolved);
    const code = await this.numbering.next(tx, 'JE', header.entryDate);
    return tx.journalEntry.create({
      data: {
        code,
        entryDate: header.entryDate,
        description: header.description,
        status: DocumentStatus.DRAFT,
        sourceType: JournalSource.MANUAL,
        branchId: header.branchId,
        totalDebit: debit,
        totalCredit: debit,
        createdBy: userId,
        lines: { create: this.lineRows(resolved, header.branchId) },
      },
    });
  }

  /**
   * Edits a MANUAL DRAFT: claims it with ONE conditional write (not DRAFT ->
   * 409), then saves the header fields sent; `lines`, when given, REPLACE all
   * lines (checked like a create) and the totals.
   */
  async updateDraft(
    tx: Tx,
    id: string,
    header: ManualHeaderInput,
    lines: JournalLineInput[] | undefined,
    userId: string,
    scope: EntryScope = {},
  ): Promise<void> {
    await this.claimDraft(tx, id, { modifiedBy: userId }, 'edited', scope);
    const current = await tx.journalEntry.findUniqueOrThrow({
      where: { id },
    });
    const branchId =
      header.branchId !== undefined ? header.branchId : current.branchId;
    let lineData: Prisma.JournalEntryUpdateInput = {};
    if (lines) {
      const resolved = await this.resolve(tx, lines);
      await this.assertLines(tx, resolved);
      const { debit } = this.totals(resolved);
      lineData = {
        totalDebit: debit,
        totalCredit: debit,
        lines: { deleteMany: {}, create: this.lineRows(resolved, branchId) },
      };
    } else if (header.branchId !== undefined) {
      // The lines follow the entry's branch.
      await tx.journalLine.updateMany({
        where: { journalEntryId: id },
        data: { branchId },
      });
    }
    await tx.journalEntry.update({
      where: { id },
      data: {
        entryDate: header.entryDate,
        description: header.description,
        branch:
          header.branchId === undefined
            ? undefined
            : header.branchId
              ? { connect: { id: header.branchId } }
              : { disconnect: true },
        ...lineData,
      },
    });
  }

  /** Soft-deletes a MANUAL DRAFT (ONE conditional write). */
  async deleteDraft(
    tx: Tx,
    id: string,
    userId: string,
    scope: EntryScope = {},
  ): Promise<void> {
    await this.claimDraft(
      tx,
      id,
      { deletedAt: new Date(), modifiedBy: userId },
      'deleted',
      scope,
    );
  }

  /**
   * Posts a MANUAL DRAFT: ONE conditional write DRAFT -> POSTED, then the
   * saved lines are checked again (an account may have changed since the
   * save). Returns the lines, so the caller can add its own checks in the
   * same transaction.
   */
  async postDraft(tx: Tx, id: string, userId: string, scope: EntryScope = {}) {
    await this.claimDraft(
      tx,
      id,
      {
        status: DocumentStatus.POSTED,
        postedBy: userId,
        postedDate: new Date(),
        modifiedBy: userId,
      },
      'posted',
      scope,
    );
    const lines = await tx.journalLine.findMany({
      where: { journalEntryId: id },
      orderBy: { lineNo: 'asc' },
    });
    await this.assertLines(
      tx,
      lines.map((l, index) => ({ ...l, index })),
    );
    return lines;
  }

  /**
   * ONE conditional write on a MANUAL DRAFT entry. When it doesn't match:
   * missing / deleted / outside `scope` -> 404, automatic entry -> 400 field
   * sourceType, other status -> 409 INVALID_STATUS.
   */
  private async claimDraft(
    tx: Tx,
    id: string,
    data: Prisma.JournalEntryUncheckedUpdateManyInput,
    action: string,
    scope: EntryScope = {},
  ) {
    const claimed = await tx.journalEntry.updateMany({
      where: {
        id,
        deletedAt: null,
        status: DocumentStatus.DRAFT,
        sourceType: JournalSource.MANUAL,
        ...scope,
      },
      data,
    });
    if (claimed.count > 0) return;
    const entry = await this.getActive(tx, id, scope);
    if (entry.sourceType !== JournalSource.MANUAL) throw automaticEntry(entry);
    throw invalidStatus(
      `This entry is ${entry.status}: only a DRAFT entry can be ${action}`,
    );
  }

  /**
   * The active entry or 404. `scope` = the caller's branch scope
   * (branchWhere(user), Week 5 Task 4): an entry outside it is 404 too.
   */
  async getActive(
    db: Tx,
    id: string,
    scope: EntryScope = {},
  ): Promise<JournalEntry> {
    const entry = await db.journalEntry.findFirst({
      where: { id, deletedAt: null, ...scope },
    });
    if (!entry) {
      throw new NotFoundException(`Journal entry with id ${id} not found`);
    }
    return entry;
  }
}

/**
 * 400 field sourceType: an automatic entry is changed only through its
 * document (post / cancel the invoice, the voucher ...), never by hand.
 */
export function automaticEntry(entry: {
  sourceType: JournalSource;
  sourceCode: string | null;
}): BadRequestException {
  const from = entry.sourceCode
    ? `${entry.sourceType} ${entry.sourceCode}`
    : entry.sourceType;
  return fail(
    `This is an automatic entry (${from}): cancel the document itself`,
    ErrorCode.BAD_REQUEST,
    'sourceType',
  );
}
