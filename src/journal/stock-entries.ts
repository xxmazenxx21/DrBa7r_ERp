import { Prisma } from '../../generated/prisma/client.js';
import { JournalSource } from '../../generated/prisma/enums.js';
import { SystemAccount } from '../utils/accounting/system-accounts';
import { m2 } from './document-entries';
import type { JournalLineInput, RecordEntryInput } from './journal.service';

/**
 * The automatic entries of the stock and of the opening balances (Week 4
 * Task 5): stock transfer (ST), stock count (SC), the opening stock and the
 * manual adjustment of product-inventory, and the opening balance of a
 * customer / supplier.
 *
 * PURE functions, like document-entries.ts: they get numbers that are ALREADY
 * STORED (stock movements, the party's openingBalance) and return the
 * RecordEntryInput. JournalService loads the data inside the transaction and
 * calls them (at posting and in the backfill of Task 6).
 *  - ST / SC: the value = the movements' totalCost (rule 7), never recomputed.
 *  - product-inventory: the value = m2(newQty x newCost - oldQty x oldCost),
 *    the only exception of rule 7 (a cost change has a value but no quantity).
 *  - A line with amount 0 is dropped by record() (a count with only a
 *    shortage has no surplus lines).
 */

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

/** A stock movement of the document, as stored (signed: + in, - out). */
export interface StockEntryMovement {
  totalCost: Decimal;
}

/** A warehouse, as the entries need it (its branch goes on the lines). */
export interface EntryWarehouse {
  id: string;
  name: string;
  branchId: string;
}

const sumCost = (movements: StockEntryMovement[]) =>
  movements.reduce((s, m) => s.plus(m.totalCost), ZERO);

/**
 * An amount that can be + or -: + -> `plus` is the debit and `minus` the
 * credit; - -> the other way round, with the absolute value. 0 -> two lines
 * of 0 (dropped by record(), so no entry is written).
 */
function signedPair(
  amount: Decimal,
  plus: JournalLineInput,
  minus: JournalLineInput,
): JournalLineInput[] {
  const abs = amount.abs();
  return amount.isNegative()
    ? [
        { ...minus, debit: abs },
        { ...plus, credit: abs },
      ]
    : [
        { ...plus, debit: abs },
        { ...minus, credit: abs },
      ];
}

// ------------------------------------------------------------ ST

export interface TransferEntryData {
  id: string;
  code: string;
  date: Date; // transferDate
  from: EntryWarehouse;
  to: EntryWarehouse;
  outMovements: StockEntryMovement[]; // TRANSFER_OUT (negative)
  inMovements: StockEntryMovement[]; // TRANSFER_IN (positive)
  userId: string;
}

/**
 * تحويل مخزني ST (post):
 *   1 INVENTORY  debit   sum(totalCost) of its TRANSFER_IN movements
 *                        (warehouseId = the destination, its branch)
 *   2 INVENTORY  credit  sum(-totalCost) of its TRANSFER_OUT movements
 *                        (warehouseId = the source, its branch)
 * Both sides have the same quantity x the same unitCost, so they are equal.
 * The entry's branch = the source warehouse's. Cancel = reverseDocument().
 */
export function buildTransferEntry(doc: TransferEntryData): RecordEntryInput {
  const label = `تحويل مخزني ${doc.code}`;
  return {
    entryDate: doc.date,
    description: `${label} - من ${doc.from.name} إلى ${doc.to.name}`.slice(
      0,
      500,
    ),
    sourceType: JournalSource.ST,
    sourceId: doc.id,
    sourceCode: doc.code,
    branchId: doc.from.branchId,
    userId: doc.userId,
    lines: [
      {
        account: SystemAccount.INVENTORY,
        debit: sumCost(doc.inMovements),
        warehouseId: doc.to.id,
        branchId: doc.to.branchId,
        description: `${label} - وارد ${doc.to.name}`.slice(0, 250),
      },
      {
        account: SystemAccount.INVENTORY,
        credit: sumCost(doc.outMovements).negated(),
        warehouseId: doc.from.id,
        branchId: doc.from.branchId,
        description: `${label} - صادر ${doc.from.name}`.slice(0, 250),
      },
    ],
  };
}

// ------------------------------------------------------------ SC

export interface StockCountEntryData {
  id: string;
  code: string;
  date: Date; // countDate
  warehouse: EntryWarehouse;
  movements: StockEntryMovement[]; // its ADJUSTMENT movements (+ and -)
  userId: string;
}

/**
 * جرد SC (post), from its ADJUSTMENT movements:
 *   shortage (العجز) = sum(-totalCost) of the NEGATIVE movements
 *     1 INVENTORY_VARIANCE  debit
 *     2 INVENTORY           credit   (warehouseId)
 *   surplus (الزيادة) = sum(totalCost) of the POSITIVE movements
 *     3 INVENTORY           debit    (warehouseId)
 *     4 INVENTORY_VARIANCE  credit
 * No difference at all -> every amount is 0 -> no entry.
 */
export function buildStockCountEntry(
  doc: StockCountEntryData,
): RecordEntryInput {
  const label = `جرد ${doc.code}`;
  const shortage = sumCost(
    doc.movements.filter((m) => m.totalCost.isNegative()),
  ).negated();
  const surplus = sumCost(doc.movements.filter((m) => m.totalCost.gt(0)));
  const warehouseId = doc.warehouse.id;
  return {
    entryDate: doc.date,
    description: `${label} - ${doc.warehouse.name}`.slice(0, 500),
    sourceType: JournalSource.SC,
    sourceId: doc.id,
    sourceCode: doc.code,
    branchId: doc.warehouse.branchId,
    userId: doc.userId,
    lines: [
      {
        account: SystemAccount.INVENTORY_VARIANCE,
        debit: shortage,
        description: `عجز ${label}`,
      },
      {
        account: SystemAccount.INVENTORY,
        credit: shortage,
        warehouseId,
        description: `عجز ${label}`,
      },
      {
        account: SystemAccount.INVENTORY,
        debit: surplus,
        warehouseId,
        description: `زيادة ${label}`,
      },
      {
        account: SystemAccount.INVENTORY_VARIANCE,
        credit: surplus,
        description: `زيادة ${label}`,
      },
    ],
  };
}

// ------------------------------------------------------------ product-inventory

/**
 * The value of a manual stock change (POST / PATCH / DELETE product-inventory):
 *   m2(newQty x newCost - oldQty x oldCost)
 * e.g. W2-15: 218 x 10.6818 - 220 x 10.6818 = -21.3636 -> -21.36.
 * A cost-only change (same quantity) still has a value: 218 x (11 - 10.6818).
 */
export function stockAdjustmentValue(
  previous: { quantity: Decimal; costPrice: Decimal },
  balance: { quantity: Decimal; costPrice: Decimal },
): Decimal {
  return m2(
    balance.quantity
      .mul(balance.costPrice)
      .minus(previous.quantity.mul(previous.costPrice)),
  );
}

export interface StockAdjustmentEntryData {
  type: 'OPENING' | 'ADJUSTMENT';
  movementId: string;
  date: Date; // today in Cairo (the movement has no document date)
  value: Decimal; // stockAdjustmentValue(), + or -
  warehouse: EntryWarehouse;
  product: { code: string; name: string };
  reason: string | null; // the movement's reason
  userId: string;
}

/**
 * OPENING (POST product-inventory, رصيد افتتاحي لصنف), sourceType OPENING_STOCK:
 *   value + : INVENTORY debit / OPENING_BALANCE (3102) credit (- : reversed)
 * ADJUSTMENT (PATCH / DELETE product-inventory, تسوية), STOCK_ADJUSTMENT:
 *   value + : INVENTORY debit / INVENTORY_VARIANCE (5102) credit
 *   value - : INVENTORY_VARIANCE debit / INVENTORY credit
 * sourceId = the stock movement's id (one entry per movement).
 */
export function buildStockAdjustmentEntry(
  data: StockAdjustmentEntryData,
): RecordEntryInput {
  const opening = data.type === 'OPENING';
  const label = opening ? 'رصيد افتتاحي لصنف' : 'تسوية مخزن';
  const item = `${data.product.code} - ${data.product.name}`;
  const reason = data.reason && !opening ? ` (${data.reason})` : '';
  const description = `${label} ${item} - ${data.warehouse.name}${reason}`;
  return {
    entryDate: data.date,
    description: description.slice(0, 500),
    sourceType: opening
      ? JournalSource.OPENING_STOCK
      : JournalSource.STOCK_ADJUSTMENT,
    sourceId: data.movementId,
    sourceCode: null,
    branchId: data.warehouse.branchId,
    userId: data.userId,
    lines: signedPair(
      data.value,
      {
        account: SystemAccount.INVENTORY,
        warehouseId: data.warehouse.id,
        description: `${label} ${item}`.slice(0, 250),
      },
      {
        account: opening
          ? SystemAccount.OPENING_BALANCE
          : SystemAccount.INVENTORY_VARIANCE,
        description: `${label} ${item}`.slice(0, 250),
      },
    ),
  };
}

// ------------------------------------------------------------ customer / supplier

export type PartyType = 'CUSTOMER' | 'SUPPLIER';

/** A customer / supplier, as stored (openingBalance is signed). */
export interface OpeningParty {
  id: string;
  code: string;
  name: string;
  openingBalance: Decimal;
}

/**
 * رصيد افتتاحي لعميل (CUSTOMER_OPENING), openingBalance + = he owes us:
 *   + : CUSTOMERS (1103, customerId) debit / OPENING_BALANCE (3102) credit
 *   - : OPENING_BALANCE debit / CUSTOMERS credit
 * رصيد افتتاحي لمورد (SUPPLIER_OPENING), openingBalance + = we owe him:
 *   + : OPENING_BALANCE debit / SUPPLIERS (2101, supplierId) credit
 *   - : SUPPLIERS debit / OPENING_BALANCE credit
 * sourceId = the customer / supplier id, sourceCode = its code, no branch.
 * openingBalance 0 -> amounts 0 -> no entry.
 */
export function buildOpeningBalanceEntry(
  type: PartyType,
  party: OpeningParty,
  date: Date,
  userId: string,
): RecordEntryInput {
  const customer = type === 'CUSTOMER';
  const label = customer ? 'رصيد افتتاحي للعميل' : 'رصيد افتتاحي للمورد';
  const description = `${label} ${party.code} - ${party.name}`;
  const partyLine: JournalLineInput = customer
    ? {
        account: SystemAccount.CUSTOMERS,
        customerId: party.id,
        description: description.slice(0, 250),
      }
    : {
        account: SystemAccount.SUPPLIERS,
        supplierId: party.id,
        description: description.slice(0, 250),
      };
  const openingLine: JournalLineInput = {
    account: SystemAccount.OPENING_BALANCE,
    description: description.slice(0, 250),
  };
  return {
    entryDate: date,
    description: description.slice(0, 500),
    sourceType: customer
      ? JournalSource.CUSTOMER_OPENING
      : JournalSource.SUPPLIER_OPENING,
    sourceId: party.id,
    sourceCode: party.code,
    branchId: null,
    userId,
    // customer +: the customer is the debit; supplier +: 3102 is the debit
    lines: customer
      ? signedPair(party.openingBalance, partyLine, openingLine)
      : signedPair(party.openingBalance, openingLine, partyLine),
  };
}
