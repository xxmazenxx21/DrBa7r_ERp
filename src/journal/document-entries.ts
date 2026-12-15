import { Prisma } from '../../generated/prisma/client.js';
import { JournalSource } from '../../generated/prisma/enums.js';
import { SystemAccount } from '../utils/accounting/system-accounts';
import type { JournalLineInput, RecordEntryInput } from './journal.service';

/**
 * The automatic entries of the 4 trade documents (Week 4 Task 4):
 * purchase invoice (PI), purchase return (PR), sales invoice (SI) and sales
 * return (SR).
 *
 * These are PURE functions: they get the numbers that are ALREADY STORED (the
 * document header, its lines, its stock movements, the cash box) and return
 * the RecordEntryInput, line by line, in the order of the task's tables.
 * They never read the database and never recompute a total or a cost:
 * JournalService.recordDocument() loads the data inside the transaction and
 * calls them, at posting AND in the retroactive backfill (Task 6).
 *
 * Rules shared by the 4 builders:
 *  - every amount of the document is turned into the base currency with
 *    m2(amount x rate) (2 decimals, half-up; rule 6). rate = the invoice's
 *    exchangeRate; a return uses its linked invoice's rate; a purchase return
 *    without an invoice uses 1 (decision 15).
 *  - inventory / cost lines come ONLY from the document's stock movements
 *    (sum of movement.totalCost, already in the base currency; rule 7).
 *  - a line with amount 0 is written anyway here and dropped by record()
 *    (no tax -> no tax line, no rounding -> no difference line ...).
 *  - "the difference": whatever the main lines need to balance goes to ONE
 *    line on 5102 INVENTORY_VARIANCE (debit when the credits are bigger,
 *    credit when the debits are bigger), so the entry always balances.
 *  - the paid / refund lines use doc.cashAccountId: the cash box of the
 *    document's branch (decision 8: Branch.cashAccountId, else 1101); a sale /
 *    sales return from a vehicle's warehouse: that vehicle's custody (Week 7
 *    rule 4, JournalService.documentCashAccountId).
 *  - entryDate = the document date, branchId = the document's branch,
 *    sourceCode = the document number, description e.g.
 *    "فاتورة بيع SI-2026-000001 - صيدلية الشفاء".
 */

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);
const ONE = new Prisma.Decimal(1);

/** 2 decimals, half-up (money in the base currency). */
export const m2 = (v: Decimal) =>
  v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

/** A document line, as the builders need it. */
export interface EntryDocLine {
  lineTotal: Decimal; // in the document currency
  isService: boolean; // product.itemType === SERVICE
}

/** A stock movement of the document (PURCHASE, SALE ...). */
export interface EntryMovement {
  totalCost: Decimal; // signed (+ in, - out), base currency, 2 decimals
}

/** What every builder needs about the document. */
interface EntryDocBase {
  id: string;
  code: string;
  date: Date; // invoiceDate / returnDate
  branchId: string;
  warehouseId: string;
  rate: Decimal; // already chosen by the caller (see the rules above)
  subTotal: Decimal;
  discountValue: Decimal;
  taxValue: Decimal;
  netTotal: Decimal;
  cashAccountId: string; // the branch's cash box (a van sale: the van's custody)
  userId: string;
}

export interface PurchaseInvoiceEntryData extends EntryDocBase {
  supplier: { id: string; name: string };
  paidAmount: Decimal;
  lines: EntryDocLine[];
  movements: EntryMovement[]; // type PURCHASE (positive)
}

export interface PurchaseReturnEntryData extends EntryDocBase {
  supplier: { id: string; name: string };
  refundAmount: Decimal;
  lines: EntryDocLine[];
  movements: EntryMovement[]; // type PURCHASE_RETURN (negative)
}

export interface SalesInvoiceEntryData extends EntryDocBase {
  customer: { id: string; name: string };
  paidAmount: Decimal;
  movements: EntryMovement[]; // type SALE (negative)
}

export interface SalesReturnEntryData extends EntryDocBase {
  customer: { id: string; name: string };
  refundAmount: Decimal;
  movements: EntryMovement[]; // type SALE_RETURN (positive)
}

// ------------------------------------------------------------ helpers

/**
 * x in the base currency: m2(x * rate) (rule 6). Exported for the Week 6
 * reports, so a report turns a document amount into the base currency
 * exactly like its entry did.
 */
export const toBase = (x: Decimal, rate: Decimal) => m2(x.mul(rate));

/**
 * The rate of a return (decision 15): its linked invoice's exchangeRate; a
 * purchase return without an invoice uses 1. (Sales returns are always linked.)
 */
export const returnRate = (
  invoice: { exchangeRate: Decimal } | null | undefined,
): Decimal => invoice?.exchangeRate ?? ONE;

/** x of the document in the base currency: m2(x * rate). */
const base = (doc: EntryDocBase, x: Decimal) => toBase(x, doc.rate);

/** Sum of the movements' totalCost (signed, as stored). */
const sumCost = (movements: EntryMovement[]) =>
  movements.reduce((s, m) => s.plus(m.totalCost), ZERO);

/**
 * The SERVICE lines of a purchase document, in the base currency, after the
 * header discount: m2(sum(lineTotal) x (1 - discountValue / subTotal) x rate).
 * subTotal = 0 -> the discount share is 0.
 */
function serviceShare(doc: EntryDocBase, lines: EntryDocLine[]): Decimal {
  const services = lines
    .filter((l) => l.isService)
    .reduce((s, l) => s.plus(l.lineTotal), ZERO);
  const keep = doc.subTotal.gt(0)
    ? ONE.minus(doc.discountValue.div(doc.subTotal))
    : ONE;
  return m2(services.mul(keep).mul(doc.rate));
}

/**
 * The 5102 line that balances `lines`: total credit - total debit; positive
 * -> a debit, negative -> a credit, 0 -> amount 0 (dropped by record()).
 * Exported for purchase-cost-entries.ts (Week 10).
 */
export function differenceLine(
  lines: JournalLineInput[],
  description: string,
): JournalLineInput {
  const sum = (side: 'debit' | 'credit') =>
    lines.reduce((s, l) => s.plus(new Prisma.Decimal(l[side] ?? 0)), ZERO);
  const diff = sum('credit').minus(sum('debit'));
  return diff.isNegative()
    ? {
        account: SystemAccount.INVENTORY_VARIANCE,
        credit: diff.negated(),
        description,
      }
    : { account: SystemAccount.INVENTORY_VARIANCE, debit: diff, description };
}

/** The header of the entry (date, branch, source, description). */
function header(
  doc: EntryDocBase,
  sourceType: JournalSource,
  label: string,
  partyName: string,
  lines: JournalLineInput[],
): RecordEntryInput {
  return {
    entryDate: doc.date,
    description: `${label} ${doc.code} - ${partyName}`.slice(0, 500),
    sourceType,
    sourceId: doc.id,
    sourceCode: doc.code,
    branchId: doc.branchId,
    userId: doc.userId,
    lines,
  };
}

// ------------------------------------------------------------ builders

/**
 * فاتورة شراء PI:
 *   1 INVENTORY          debit   sum(totalCost) of its PURCHASE movements
 *   2 GENERAL_EXPENSES   debit   SERVICE lines after the discount
 *   3 VAT_INPUT          debit   m2(taxValue x rate)
 *   4 SUPPLIERS          credit  m2(netTotal x rate)
 *   5 INVENTORY_VARIANCE         4 - (1 + 2 + 3) (rounding), if != 0
 *   6 SUPPLIERS          debit   m2(paidAmount x rate)
 *   7 branch cash box    credit  = 6
 */
export function buildPurchaseInvoiceEntry(
  doc: PurchaseInvoiceEntryData,
): RecordEntryInput {
  const label = `فاتورة شراء ${doc.code}`;
  const supplierId = doc.supplier.id;
  const paid = base(doc, doc.paidAmount);
  const main: JournalLineInput[] = [
    {
      account: SystemAccount.INVENTORY,
      debit: sumCost(doc.movements),
      warehouseId: doc.warehouseId,
      description: label,
    },
    {
      account: SystemAccount.GENERAL_EXPENSES,
      debit: serviceShare(doc, doc.lines),
      description: 'خدمات في فاتورة شراء',
    },
    {
      account: SystemAccount.VAT_INPUT,
      debit: base(doc, doc.taxValue),
      description: 'ضريبة مشتريات',
    },
    {
      account: SystemAccount.SUPPLIERS,
      credit: base(doc, doc.netTotal),
      supplierId,
      description: label,
    },
  ];
  return header(doc, JournalSource.PI, 'فاتورة شراء', doc.supplier.name, [
    ...main,
    differenceLine(main, 'فرق تقريب'),
    {
      account: SystemAccount.SUPPLIERS,
      debit: paid,
      supplierId,
      description: 'مدفوع مع الفاتورة',
    },
    {
      account: doc.cashAccountId,
      credit: paid,
      description: `مدفوع مع الفاتورة ${doc.code}`,
    },
  ]);
}

/**
 * مرتجع شراء PR:
 *   1 SUPPLIERS          debit   m2(netTotal x rate)
 *   2 INVENTORY          credit  sum(-totalCost) of its PURCHASE_RETURN movements
 *   3 GENERAL_EXPENSES   credit  SERVICE lines after the discount
 *   4 VAT_INPUT          credit  m2(taxValue x rate)
 *   5 INVENTORY_VARIANCE         1 - (2 + 3 + 4): the goods leave at the
 *                                CURRENT average, not at the purchase price
 *                                (13.64 credit in the example)
 *   6 branch cash box    debit   m2(refundAmount x rate)
 *   7 SUPPLIERS          credit  = 6
 */
export function buildPurchaseReturnEntry(
  doc: PurchaseReturnEntryData,
): RecordEntryInput {
  const label = `مرتجع شراء ${doc.code}`;
  const supplierId = doc.supplier.id;
  const refund = base(doc, doc.refundAmount);
  const main: JournalLineInput[] = [
    {
      account: SystemAccount.SUPPLIERS,
      debit: base(doc, doc.netTotal),
      supplierId,
      description: label,
    },
    {
      account: SystemAccount.INVENTORY,
      credit: sumCost(doc.movements).negated(),
      warehouseId: doc.warehouseId,
      description: label,
    },
    {
      account: SystemAccount.GENERAL_EXPENSES,
      credit: serviceShare(doc, doc.lines),
      description: 'خدمات في مرتجع شراء',
    },
    {
      account: SystemAccount.VAT_INPUT,
      credit: base(doc, doc.taxValue),
      description: 'ضريبة مشتريات مرتجعة',
    },
  ];
  return header(doc, JournalSource.PR, 'مرتجع شراء', doc.supplier.name, [
    ...main,
    differenceLine(main, 'فرق تكلفة مرتجع الشراء'),
    {
      account: doc.cashAccountId,
      debit: refund,
      description: 'مبلغ مسترد من المورد',
    },
    {
      account: SystemAccount.SUPPLIERS,
      credit: refund,
      supplierId,
      description: 'مبلغ مسترد',
    },
  ]);
}

/**
 * فاتورة بيع SI:
 *   1 CUSTOMERS          debit   m2(netTotal x rate)
 *   2 SALES              credit  m2((subTotal - discountValue) x rate)
 *   3 VAT_OUTPUT         credit  m2(taxValue x rate)
 *   4 INVENTORY_VARIANCE         1 - (2 + 3) (rounding), if != 0
 *   5 cash account       debit   m2(paidAmount x rate) (a van sale: its custody)
 *   6 CUSTOMERS          credit  = 5
 *   7 COGS               debit   sum(-totalCost) of its SALE movements
 *                                (= the invoice's totalCost)
 *   8 INVENTORY          credit  = 7
 */
export function buildSalesInvoiceEntry(
  doc: SalesInvoiceEntryData,
): RecordEntryInput {
  const label = `فاتورة بيع ${doc.code}`;
  const customerId = doc.customer.id;
  const paid = base(doc, doc.paidAmount);
  const cost = sumCost(doc.movements).negated();
  const main: JournalLineInput[] = [
    {
      account: SystemAccount.CUSTOMERS,
      debit: base(doc, doc.netTotal),
      customerId,
      description: label,
    },
    {
      account: SystemAccount.SALES,
      credit: base(doc, doc.subTotal.minus(doc.discountValue)),
      description: `مبيعات ${doc.code}`,
    },
    {
      account: SystemAccount.VAT_OUTPUT,
      credit: base(doc, doc.taxValue),
      description: 'ضريبة مبيعات',
    },
  ];
  return header(doc, JournalSource.SI, 'فاتورة بيع', doc.customer.name, [
    ...main,
    differenceLine(main, 'فرق تقريب'),
    {
      account: doc.cashAccountId,
      debit: paid,
      description: `مقبوض مع الفاتورة ${doc.code}`,
    },
    {
      account: SystemAccount.CUSTOMERS,
      credit: paid,
      customerId,
      description: 'مدفوع مع الفاتورة',
    },
    {
      account: SystemAccount.COGS,
      debit: cost,
      description: `تكلفة مبيعات ${doc.code}`,
    },
    {
      account: SystemAccount.INVENTORY,
      credit: cost,
      warehouseId: doc.warehouseId,
      description: `تكلفة مبيعات ${doc.code}`,
    },
  ]);
}

/**
 * مرتجع بيع SR:
 *   1 SALES_RETURNS      debit   m2((subTotal - discountValue) x rate)
 *   2 VAT_OUTPUT         debit   m2(taxValue x rate)
 *   3 CUSTOMERS          credit  m2(netTotal x rate)
 *   4 INVENTORY_VARIANCE         3 - (1 + 2) (rounding), if != 0
 *   5 CUSTOMERS          debit   m2(refundAmount x rate)
 *   6 cash account       credit  = 5 (a van's return: its custody)
 *   7 INVENTORY          debit   sum(totalCost) of its SALE_RETURN movements
 *   8 COGS               credit  = 7
 */
export function buildSalesReturnEntry(
  doc: SalesReturnEntryData,
): RecordEntryInput {
  const label = `مرتجع بيع ${doc.code}`;
  const customerId = doc.customer.id;
  const refund = base(doc, doc.refundAmount);
  const cost = sumCost(doc.movements);
  const main: JournalLineInput[] = [
    {
      account: SystemAccount.SALES_RETURNS,
      debit: base(doc, doc.subTotal.minus(doc.discountValue)),
      description: label,
    },
    {
      account: SystemAccount.VAT_OUTPUT,
      debit: base(doc, doc.taxValue),
      description: 'ضريبة مبيعات مرتجعة',
    },
    {
      account: SystemAccount.CUSTOMERS,
      credit: base(doc, doc.netTotal),
      customerId,
      description: label,
    },
  ];
  return header(doc, JournalSource.SR, 'مرتجع بيع', doc.customer.name, [
    ...main,
    differenceLine(main, 'فرق تقريب'),
    {
      account: SystemAccount.CUSTOMERS,
      debit: refund,
      customerId,
      description: 'مبلغ مردود للعميل',
    },
    {
      account: doc.cashAccountId,
      credit: refund,
      description: `مبلغ مردود ${doc.code}`,
    },
    {
      account: SystemAccount.INVENTORY,
      debit: cost,
      warehouseId: doc.warehouseId,
      description: `بضاعة راجعة ${doc.code}`,
    },
    {
      account: SystemAccount.COGS,
      credit: cost,
      description: `بضاعة راجعة ${doc.code}`,
    },
  ]);
}
