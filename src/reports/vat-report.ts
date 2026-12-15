import { Prisma } from '../../generated/prisma/client.js';
import { toBase } from '../journal/document-entries';
import { taxBreakdown } from '../utils/document/document-tax';
import { spreadByWeight } from './report-query';

/**
 * The numbers of GET /reports/vat (تقرير الضريبة), PURE (no database): the
 * service loads the POSTED SI / SR / PI / PR of the period with their lines'
 * lineTotal / taxPercent, this file splits and sums them. Unit tests:
 * vat-report.spec.ts.
 *
 * Week 9 Task 4 (decision 9): every document is split by its RATE GROUPS
 * (taxBreakdown of its stored lines, in the document currency), then put in
 * the base currency the same way as its entry:
 *   taxable of the groups = toBase(subTotal - discountValue, rate) spread
 *                           over the groups by their taxableAmount
 *   tax of the groups     = toBase(taxValue, rate) spread over the groups by
 *                           their taxValue
 *   (spreadByWeight both times: the last group (the highest rate) takes the
 *   rest, so the groups add up EXACTLY to the old numbers.)
 * A document's taxableAmount = its groups with a rate > 0, exemptAmount = its
 * 0% group; a return is negative (sign -1). With ONE rate > 0 there is one
 * group: taxableAmount = toBase(subTotal - discountValue) as before Week 9.
 *
 *   documents[]        the documents with taxValue != 0 (as before), by date
 *                      then code
 *   taxableSales       sum of documents[] SI + SR taxableAmount (as before)
 *   taxablePurchases   sum of documents[] PI + PR taxableAmount (as before)
 *   exemptSales        the 0% part of ALL the sales documents (SI - SR), also
 *                      those with taxValue 0 (new)
 *   exemptPurchases    the same for PI - PR (new)
 *   byRate             one row per rate of ALL the documents, ascending, 0%
 *                      included: taxableSales / salesTax (SI - SR),
 *                      taxablePurchases / purchasesTax (PI - PR) (new)
 *   salesTax / purchasesTax   the documents' tax (for matchesLedger)
 */

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);

export type VatDocType = 'SI' | 'SR' | 'PI' | 'PR';

/** One POSTED document as the VAT report needs it. */
export interface VatDocInput {
  type: VatDocType;
  id: string;
  code: string;
  date: Date; // invoiceDate / returnDate (@db.Date)
  rate: Decimal; // invoice exchangeRate, a return: returnRate(its invoice)
  subTotal: Decimal;
  discountValue: Decimal;
  taxValue: Decimal;
  lines: { lineTotal: Decimal; taxPercent: Decimal }[];
}

/** One rate group of a document in the base currency, NOT signed. */
export interface VatPart {
  taxPercent: Decimal;
  taxableAmount: Decimal;
  taxValue: Decimal;
}

/** A row of documents[] (signed: a return is negative). */
export interface VatDocRow {
  type: VatDocType;
  id: string;
  code: string;
  date: Date;
  taxableAmount: Decimal; // the part with a rate > 0
  exemptAmount: Decimal; // the 0% part
  taxValue: Decimal;
}

/** A row of byRate (signed sums: SI - SR, PI - PR). */
export interface VatRateRow {
  taxPercent: Decimal;
  taxableSales: Decimal;
  salesTax: Decimal;
  taxablePurchases: Decimal;
  purchasesTax: Decimal;
}

export interface VatSums {
  documents: VatDocRow[];
  taxableSales: Decimal;
  taxablePurchases: Decimal;
  exemptSales: Decimal;
  exemptPurchases: Decimal;
  salesTax: Decimal;
  purchasesTax: Decimal;
  byRate: VatRateRow[];
}

const isReturn = (type: VatDocType) => type === 'SR' || type === 'PR';
const isSales = (type: VatDocType) => type === 'SI' || type === 'SR';

/**
 * The rate groups of one document in the base currency (see the top).
 * @example SI-2026-000008 (1120 / 56 / 42.56, rate 1)
 *   -> [{ 0, 760.00, 0.00 }, { 14, 304.00, 42.56 }]
 */
export function vatParts(doc: VatDocInput): VatPart[] {
  const groups = taxBreakdown(doc.lines, doc.subTotal, doc.discountValue);
  const taxable = spreadByWeight(
    toBase(doc.subTotal.minus(doc.discountValue), doc.rate),
    groups.map((g) => g.taxableAmount),
  );
  const tax = spreadByWeight(
    toBase(doc.taxValue, doc.rate),
    groups.map((g) => g.taxValue),
  );
  return groups.map((g, i) => ({
    taxPercent: g.taxPercent,
    taxableAmount: taxable[i],
    taxValue: tax[i],
  }));
}

/** All the numbers of the VAT report from its documents (see the top). */
export function vatSums(docs: VatDocInput[]): VatSums {
  const all: VatDocRow[] = [];
  const rates = new Map<string, VatRateRow>();
  let exemptSales = ZERO;
  let exemptPurchases = ZERO;

  for (const doc of docs) {
    const sign = isReturn(doc.type) ? -1 : 1;
    const sales = isSales(doc.type);
    let taxable = ZERO;
    let exempt = ZERO;
    for (const part of vatParts(doc)) {
      const amount = part.taxableAmount.times(sign);
      const tax = part.taxValue.times(sign);
      if (part.taxPercent.isZero()) exempt = exempt.plus(amount);
      else taxable = taxable.plus(amount);

      const key = part.taxPercent.toString(); // "14" for 14 and "14.00"
      const row = rates.get(key) ?? {
        taxPercent: part.taxPercent,
        taxableSales: ZERO,
        salesTax: ZERO,
        taxablePurchases: ZERO,
        purchasesTax: ZERO,
      };
      if (sales) {
        row.taxableSales = row.taxableSales.plus(amount);
        row.salesTax = row.salesTax.plus(tax);
      } else {
        row.taxablePurchases = row.taxablePurchases.plus(amount);
        row.purchasesTax = row.purchasesTax.plus(tax);
      }
      rates.set(key, row);
    }
    if (sales) exemptSales = exemptSales.plus(exempt);
    else exemptPurchases = exemptPurchases.plus(exempt);
    all.push({
      type: doc.type,
      id: doc.id,
      code: doc.code,
      date: doc.date,
      taxableAmount: taxable,
      exemptAmount: exempt,
      taxValue: toBase(doc.taxValue, doc.rate).times(sign),
    });
  }

  // documents[]: the old filter (taxValue != 0) and the old order
  const documents = all
    .filter((d) => !d.taxValue.isZero())
    .sort(
      (a, b) =>
        a.date.getTime() - b.date.getTime() || a.code.localeCompare(b.code),
    );
  const sum = (types: VatDocType[], key: 'taxableAmount' | 'taxValue') =>
    documents
      .filter((d) => types.includes(d.type))
      .reduce((s, d) => s.plus(d[key]), ZERO);

  return {
    documents,
    taxableSales: sum(['SI', 'SR'], 'taxableAmount'),
    taxablePurchases: sum(['PI', 'PR'], 'taxableAmount'),
    exemptSales,
    exemptPurchases,
    salesTax: sum(['SI', 'SR'], 'taxValue'),
    purchasesTax: sum(['PI', 'PR'], 'taxValue'),
    byRate: [...rates.values()].sort((a, b) =>
      a.taxPercent.comparedTo(b.taxPercent),
    ),
  };
}
