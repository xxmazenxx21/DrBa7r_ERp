import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { ErrorCode, errorBody } from '../errors/error-codes';
import { DecimalInput, discountOf } from './document-totals';

/**
 * Week 9: the tax rate per LINE (الضريبة لكل صنف). PURE functions, no
 * database: the ONE place that computes a document's totals once the lines
 * carry their own rate. All 6 documents compute here (sales since Task 2,
 * purchases since Task 3); calcTotals of document-totals.ts stays only as
 * the reference of the old one-rate formula (the property test of the spec).
 *
 *   lineTotal      = calcLine(...)                     (4 decimals, unchanged)
 *   subTotal       = sum of the line totals              (2 decimals)
 *   discountValue  = subTotal x discountPercent / 100,
 *                    or the value sent                   (2 decimals)
 *   net            = subTotal - discountValue
 *   groups         = the distinct line rates, ASCENDING; a group's weight =
 *                    the sum of its line totals
 *   taxableAmount  = net spread over the groups by weight (m2 each, the LAST
 *                    group takes the rest; all weights 0 -> all 0)
 *   group taxValue = m2(taxableAmount x rate / 100)
 *   taxValue       = the sum of the groups' taxValue
 *   netTotal       = net + taxValue
 *
 * With ONE rate there is one group, its taxableAmount is the whole net, and
 * the numbers are EXACTLY calcTotals' (the property test of the spec proves
 * it on 20,000 random documents): no old number changes.
 *
 * Example (Week 9 section 1): brush 180 @14, paste 140 @14, electric 650 @0,
 * fee 150 @0, discount 5%
 *   subTotal 1120.00, discount 56.00, net 1064.00
 *   0%  group: weight 800 -> m2(1064 x 800 / 1120) = 760.00 -> tax 0.00
 *   14% group: the rest 1064 - 760 = 304.00           -> tax 42.56
 *   taxValue 42.56, netTotal 1106.56, taxPercent null (the rates differ)
 */

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);
const HUNDRED = new Prisma.Decimal(100);

const m2 = (value: Decimal) =>
  value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

const toDecimal = (value: DecimalInput | null | undefined) =>
  value === null || value === undefined ? ZERO : new Prisma.Decimal(value);

/** A line as the calculator needs it: its total and its rate. */
export interface TaxLine {
  lineTotal: DecimalInput;
  taxPercent: DecimalInput;
}

/** One row of the breakdown: one per distinct rate (0 included). */
export interface TaxGroup {
  taxPercent: Decimal;
  taxableAmount: Decimal;
  taxValue: Decimal;
}

export interface DocumentTaxTotals {
  subTotal: Decimal;
  discountValue: Decimal;
  taxValue: Decimal;
  netTotal: Decimal;
  /** The rate shared by ALL the lines, or null when they differ (decision 4). */
  taxPercent: Decimal | null;
  /** The breakdown per rate, ascending (decision 5). */
  taxes: TaxGroup[];
}

/**
 * The rate of a line (decision 3): the first one that is not undefined /
 * null of (the rate sent on the line, the header rate sent in the same
 * request (old screens), the product's rate).
 * @example lineTaxPercent(undefined, 14, 0)   // 14 (an old screen)
 * @example lineTaxPercent(0, 14, 14)          // 0  (the line wins)
 * @example lineTaxPercent(undefined, null, 5) // 5  (the product)
 */
export function lineTaxPercent(
  sentOnLine: DecimalInput | null | undefined,
  sentOnHeader: DecimalInput | null | undefined,
  productTaxPercent: DecimalInput,
): Decimal {
  for (const rate of [sentOnLine, sentOnHeader]) {
    if (rate !== undefined && rate !== null) return new Prisma.Decimal(rate);
  }
  return new Prisma.Decimal(productTaxPercent);
}

/**
 * The rate of every line of a request (decision 3, Week 9 Task 2):
 * lineTaxPercent(the line's rate, the header rate SENT IN THIS REQUEST, the
 * line's product's rate). `products[i]` = the product of `lines[i]` (as
 * resolveLines returns it).
 */
export function lineRates(
  lines: { taxPercent?: DecimalInput | null }[],
  sentOnHeader: DecimalInput | null | undefined,
  products: { taxPercent: DecimalInput }[],
): Decimal[] {
  return lines.map((line, i) =>
    lineTaxPercent(line.taxPercent, sentOnHeader, products[i].taxPercent),
  );
}

/**
 * The header rate a PATCH WITH lines falls back on (Week 9 Task 2, the
 * owner's correction of the task's PATCH rule): the header taxPercent sent in
 * this request, else the STORED header taxPercent (null = the lines differ:
 * none). Give it to lineRates as `sentOnHeader`, so a PATCH line's rate =
 * the line's -> the header sent now -> the stored header -> the product's.
 * (Create and convert have no stored header: decision 3 as written.)
 * @example patchHeaderRate(undefined, 14)   // 14  (W4-16: "the tax stays")
 * @example patchHeaderRate(0, 14)           // 0
 * @example patchHeaderRate(undefined, null) // undefined -> the product's
 */
export function patchHeaderRate(
  sent: DecimalInput | null | undefined,
  stored: DecimalInput | null,
): DecimalInput | undefined {
  if (sent !== undefined && sent !== null) return sent;
  return stored ?? undefined;
}

/**
 * `total` spread over `weights`: m2(total x weight / sum) each, the LAST one
 * takes the rest (so the parts always add up to `total`). All weights 0 ->
 * every part 0. (The rule of spreadByWeight of the reports, except the
 * all-zero case.)
 */
function spread(total: Decimal, weights: Decimal[]): Decimal[] {
  const sum = weights.reduce((a, w) => a.plus(w), ZERO);
  if (sum.isZero()) return weights.map(() => ZERO);
  const parts: Decimal[] = [];
  let given = ZERO;
  weights.forEach((weight, i) => {
    const part =
      i === weights.length - 1
        ? total.minus(given)
        : m2(total.mul(weight).div(sum));
    parts.push(part);
    given = given.plus(part);
  });
  return parts;
}

/**
 * The tax per rate (decision 5): net = subTotal - discountValue is spread
 * over the rate groups (ascending) by the sum of their line totals; each
 * group's tax = m2(taxableAmount x rate / 100). One row per distinct rate,
 * 0 included. No checks: the lines are already checked (or stored).
 */
export function taxBreakdown(
  lines: TaxLine[],
  subTotal: DecimalInput,
  discountValue: DecimalInput,
): TaxGroup[] {
  const weights = new Map<string, { rate: Decimal; weight: Decimal }>();
  for (const line of lines) {
    const rate = new Prisma.Decimal(line.taxPercent);
    const key = rate.toString(); // "14" for 14, 14.0 and "14.00"
    const group = weights.get(key) ?? { rate, weight: ZERO };
    group.weight = group.weight.plus(toDecimal(line.lineTotal));
    weights.set(key, group);
  }
  const groups = [...weights.values()].sort((a, b) =>
    a.rate.comparedTo(b.rate),
  );
  const net = toDecimal(subTotal).minus(toDecimal(discountValue));
  const taxable = spread(
    net,
    groups.map((g) => g.weight),
  );
  return groups.map((g, i) => ({
    taxPercent: g.rate,
    taxableAmount: taxable[i],
    taxValue: m2(taxable[i].mul(g.rate).div(HUNDRED)),
  }));
}

/** One row of `taxes` in a document's answer (amounts with 2 decimals). */
export interface TaxRow {
  taxPercent: Decimal;
  taxableAmount: string;
  taxValue: string;
}

/**
 * The `taxes` of a document's answer (Week 9 Task 2): the breakdown of its
 * STORED lines, header subTotal and discountValue, computed when the
 * document is read, never stored. taxPercent as the line rates ("14", "0"),
 * the amounts with 2 decimals ("304.00"). Their taxValue add up to the
 * stored header taxValue (the same taxBreakdown made it).
 * @example withTaxes(SI-2026-000006).taxes
 *   // [{ taxPercent: "14", taxableAmount: "1300.00", taxValue: "182.00" }]
 */
export function withTaxes<
  T extends {
    subTotal: DecimalInput;
    discountValue: DecimalInput;
    lines: TaxLine[];
  },
>(document: T): T & { taxes: TaxRow[] } {
  const taxes = taxBreakdown(
    document.lines,
    document.subTotal,
    document.discountValue,
  ).map((g) => ({
    taxPercent: g.taxPercent,
    taxableAmount: g.taxableAmount.toFixed(2),
    taxValue: g.taxValue.toFixed(2),
  }));
  return { ...document, taxes };
}

/**
 * The header totals of a document whose lines carry their own rate.
 * Same rounding and the same 400 errors as calcTotals (a discount percent
 * wins over a value; percent outside 0-100 or a value below 0 / above the
 * subTotal -> 400), plus: a line rate outside 0-100 -> 400 BAD_REQUEST field
 * "lines.N.taxPercent".
 */
export function calcDocumentTotals(
  lines: TaxLine[],
  discountPercent?: DecimalInput | null,
  discountValue?: DecimalInput | null,
): DocumentTaxTotals {
  const subTotal = m2(
    lines.reduce<Decimal>((sum, l) => sum.plus(toDecimal(l.lineTotal)), ZERO),
  );
  const discount = m2(discountOf(subTotal, discountPercent, discountValue));

  lines.forEach((line, i) => {
    const rate = new Prisma.Decimal(line.taxPercent);
    if (rate.lt(0) || rate.gt(100)) {
      throw new BadRequestException(
        errorBody(
          400,
          'taxPercent must be between 0 and 100',
          ErrorCode.BAD_REQUEST,
          `lines.${i}.taxPercent`,
        ),
      );
    }
  });

  const taxes = taxBreakdown(lines, subTotal, discount);
  const taxValue = taxes.reduce((sum, g) => sum.plus(g.taxValue), ZERO);
  return {
    subTotal,
    discountValue: discount,
    taxValue,
    netTotal: subTotal.minus(discount).plus(taxValue),
    taxPercent: taxes.length === 1 ? taxes[0].taxPercent : null,
    taxes,
  };
}
