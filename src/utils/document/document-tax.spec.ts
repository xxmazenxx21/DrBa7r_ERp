import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { calcLine, calcTotals } from './document-totals';
import {
  calcDocumentTotals,
  lineRates,
  lineTaxPercent,
  patchHeaderRate,
  taxBreakdown,
  withTaxes,
  type TaxLine,
} from './document-tax';

// Week 9 Task 1: the calculator of the tax per line (no DB).
const D = (v: string | number) => new Prisma.Decimal(v);
const line = (lineTotal: string | number, taxPercent: string | number) => ({
  lineTotal: D(lineTotal),
  taxPercent: D(taxPercent),
});
/** The answer as plain strings (2-decimal money, like the API). */
const str = (t: ReturnType<typeof calcDocumentTotals>) => ({
  subTotal: t.subTotal.toFixed(2),
  discountValue: t.discountValue.toFixed(2),
  taxValue: t.taxValue.toFixed(2),
  netTotal: t.netTotal.toFixed(2),
  taxPercent: t.taxPercent === null ? null : t.taxPercent.toFixed(2),
  taxes: t.taxes.map((g) => [
    g.taxPercent.toFixed(2),
    g.taxableAmount.toFixed(2),
    g.taxValue.toFixed(2),
  ]),
});
const errorOf = (work: () => unknown) => {
  try {
    work();
  } catch (e) {
    expect(e).toBeInstanceOf(BadRequestException);
    return (e as BadRequestException).getResponse();
  }
  throw new Error('expected a 400');
};

describe('lineTaxPercent (decision 3)', () => {
  it('the line wins, then the header sent in the request, then the product', () => {
    expect(lineTaxPercent(5, 14, 0).toString()).toBe('5');
    expect(lineTaxPercent(0, 14, 14).toString()).toBe('0');
    expect(lineTaxPercent(undefined, 14, 0).toString()).toBe('14');
    expect(lineTaxPercent(null, '12.5', 0).toString()).toBe('12.5');
    expect(lineTaxPercent(undefined, null, D('7.25')).toString()).toBe('7.25');
    expect(lineTaxPercent(null, undefined, 0).toString()).toBe('0');
  });
});

describe('calcDocumentTotals: the examples of Week 9 section 4', () => {
  it('SQ-2 / SI-8: brush 180 + paste 140 @14, electric 650 + fee 150 @0, 5% -> 1106.56', () => {
    const lines = [line(180, 14), line(140, 14), line(650, 0), line(150, 0)];
    expect(str(calcDocumentTotals(lines, 5))).toEqual({
      subTotal: '1120.00',
      discountValue: '56.00',
      taxValue: '42.56',
      netTotal: '1106.56',
      taxPercent: null,
      taxes: [
        ['0.00', '760.00', '0.00'],
        ['14.00', '304.00', '42.56'],
      ],
    });
  });

  it('SR-3: paste 70 @14 + electric 650 @0, discount value 36 -> 693.31', () => {
    const t = calcDocumentTotals([line(70, 14), line(650, 0)], undefined, 36);
    expect(str(t)).toEqual({
      subTotal: '720.00',
      discountValue: '36.00',
      taxValue: '9.31',
      netTotal: '693.31',
      taxPercent: null,
      taxes: [
        ['0.00', '617.50', '0.00'],
        ['14.00', '66.50', '9.31'],
      ],
    });
  });

  it('SI-9: 830 with ONE rate 14 -> 116.20 (the old number), with 14 + 0 -> 25.20', () => {
    const one = calcDocumentTotals([line(180, 14), line(650, 14)]);
    expect(str(one)).toMatchObject({
      subTotal: '830.00',
      taxValue: '116.20',
      netTotal: '946.20',
      taxPercent: '14.00',
      taxes: [['14.00', '830.00', '116.20']],
    });
    const old = calcTotals([180, 650], undefined, undefined, 14);
    expect(one.taxValue.toFixed(2)).toBe(old.taxValue.toFixed(2));

    const mixed = calcDocumentTotals([line(180, 14), line(650, 0)]);
    expect(str(mixed)).toEqual({
      subTotal: '830.00',
      discountValue: '0.00',
      taxValue: '25.20',
      netTotal: '855.20',
      taxPercent: null,
      taxes: [
        ['0.00', '650.00', '0.00'],
        ['14.00', '180.00', '25.20'],
      ],
    });
  });

  it('PI-2: paste 240 @14 + electric 760 @0 -> 1000 / 33.60 / 1033.60', () => {
    expect(
      str(calcDocumentTotals([line(240, 14), line(760, 0)])),
    ).toMatchObject({
      subTotal: '1000.00',
      taxValue: '33.60',
      netTotal: '1033.60',
      taxPercent: null,
    });
  });
});

describe('calcDocumentTotals: edge cases', () => {
  it('all lines 0% -> one 0 group, no tax, taxPercent 0', () => {
    const t = calcDocumentTotals([line(100, 0), line('50.5', 0)], 10);
    expect(str(t)).toEqual({
      subTotal: '150.50',
      discountValue: '15.05',
      taxValue: '0.00',
      netTotal: '135.45',
      taxPercent: '0.00',
      taxes: [['0.00', '135.45', '0.00']],
    });
  });

  it('a group whose lines are 0 gets 0 (first or last)', () => {
    expect(str(calcDocumentTotals([line(0, 0), line(200, 14)])).taxes).toEqual([
      ['0.00', '0.00', '0.00'],
      ['14.00', '200.00', '28.00'],
    ]);
    expect(str(calcDocumentTotals([line(200, 0), line(0, 14)])).taxes).toEqual([
      ['0.00', '200.00', '0.00'],
      ['14.00', '0.00', '0.00'],
    ]);
  });

  it('every line 0 -> every group 0', () => {
    const t = calcDocumentTotals([line(0, 5), line(0, 14)]);
    expect(str(t)).toMatchObject({
      subTotal: '0.00',
      taxValue: '0.00',
      netTotal: '0.00',
      taxes: [
        ['5.00', '0.00', '0.00'],
        ['14.00', '0.00', '0.00'],
      ],
    });
  });

  it('groups are ascending, one per distinct rate (14 = "14.00"), and add up to net', () => {
    const lines: TaxLine[] = [
      { lineTotal: '33.3333', taxPercent: '14.00' },
      { lineTotal: '33.3333', taxPercent: 5 },
      { lineTotal: '33.3334', taxPercent: 14 },
      { lineTotal: '10', taxPercent: '12.5' },
    ];
    const t = calcDocumentTotals(lines, undefined, '0.01');
    expect(t.taxes.map((g) => g.taxPercent.toString())).toEqual([
      '5',
      '12.5',
      '14',
    ]);
    const taxable = t.taxes.reduce((s, g) => s.plus(g.taxableAmount), D(0));
    expect(taxable.toFixed(2)).toBe(
      t.subTotal.minus(t.discountValue).toFixed(2),
    );
    const tax = t.taxes.reduce((s, g) => s.plus(g.taxValue), D(0));
    expect(tax.toFixed(2)).toBe(t.taxValue.toFixed(2));
  });

  it('taxBreakdown of stored lines alone (no checks)', () => {
    expect(
      taxBreakdown([line(70, 14), line(650, 0)], '720.00', '36.00').map((g) => [
        g.taxPercent.toFixed(2),
        g.taxableAmount.toFixed(2),
        g.taxValue.toFixed(2),
      ]),
    ).toEqual([
      ['0.00', '617.50', '0.00'],
      ['14.00', '66.50', '9.31'],
    ]);
    expect(taxBreakdown([], 0, 0)).toEqual([]);
  });

  it('the same 400 errors as calcTotals, plus a line rate outside 0..100', () => {
    expect(
      errorOf(() => calcDocumentTotals([line(100, 14)], 101)),
    ).toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
      field: 'discountPercent',
    });
    expect(
      errorOf(() => calcDocumentTotals([line(100, 14)], undefined, 101)),
    ).toMatchObject({ code: 'BAD_REQUEST', field: 'discountValue' });
    expect(
      errorOf(() => calcDocumentTotals([line(100, 14)], undefined, -1)),
    ).toMatchObject({ code: 'BAD_REQUEST', field: 'discountValue' });
    expect(
      errorOf(() => calcDocumentTotals([line(100, 0), line(5, '100.01')])),
    ).toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
      field: 'lines.1.taxPercent',
      message: 'taxPercent must be between 0 and 100',
    });
    expect(errorOf(() => calcDocumentTotals([line(100, -1)]))).toMatchObject({
      field: 'lines.0.taxPercent',
    });
    // 100 itself is allowed
    expect(calcDocumentTotals([line(100, 100)]).taxValue.toFixed(2)).toBe(
      '100.00',
    );
  });
});

/**
 * THE proof of the week (decision 5): a document whose lines all have ONE
 * rate gives EXACTLY calcTotals' numbers. 20,000 random documents (a fixed
 * seed, so a failure can be replayed), rates 14 / 15 / 5 / 0 / 12.5 / 7.25,
 * 1 - 8 lines with 0 - 4 decimals and line discounts, a header discount
 * percent, value or none.
 */
describe('property: ONE rate = calcTotals, on 20,000 random documents', () => {
  // mulberry32: a small seeded PRNG
  let seed = 20261213;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (max: number) => Math.floor(random() * (max + 1));
  const pick = <T>(items: T[]) => items[int(items.length - 1)];
  const amount = (max: number, decimals: number) =>
    D(int(max * 10 ** decimals)).div(10 ** decimals);

  it('subTotal, discountValue, taxValue, netTotal are identical', () => {
    const rates = ['14', '15', '5', '0', '12.5', '7.25'];
    let withDiscount = 0;
    for (let doc = 0; doc < 20000; doc++) {
      const rate = pick(rates);
      const lineTotals = Array.from({ length: 1 + int(7) }, () => {
        const qty = amount(500, pick([0, 1, 2, 4]));
        const price = amount(2000, pick([0, 2, 4]));
        const kind = int(2);
        return kind === 0
          ? calcLine(qty, price)
          : kind === 1
            ? calcLine(qty, price, amount(100, 2))
            : calcLine(
                qty,
                price,
                undefined,
                qty.mul(price).mul(random()).toDecimalPlaces(4, 1),
              );
      });
      const subTotal = lineTotals
        .reduce((s, l) => s.plus(l), D(0))
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const discount = int(2);
      const percent = discount === 1 ? amount(100, 2) : undefined;
      const value =
        discount === 2
          ? subTotal.mul(random()).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN)
          : undefined;
      if (discount !== 0) withDiscount++;

      const old = calcTotals(lineTotals, percent, value, rate);
      const now = calcDocumentTotals(
        lineTotals.map((lineTotal) => ({ lineTotal, taxPercent: rate })),
        percent,
        value,
      );
      const same =
        now.subTotal.eq(old.subTotal) &&
        now.discountValue.eq(old.discountValue) &&
        now.taxValue.eq(old.taxValue) &&
        now.netTotal.eq(old.netTotal) &&
        now.taxPercent !== null &&
        now.taxPercent.eq(rate) &&
        now.taxes.length === 1;
      if (!same) {
        throw new Error(
          `document ${doc} differs: ${JSON.stringify({ lineTotals, percent, value, rate, old, now })}`,
        );
      }
    }
    // both kinds were really tried
    expect(withDiscount).toBeGreaterThan(10000);
    expect(withDiscount).toBeLessThan(20000);
  });
});

// Week 9 Task 2: the helpers of the sales documents.
describe('lineRates (decision 3 for every line of a request)', () => {
  const products = [{ taxPercent: D(14) }, { taxPercent: D(0) }];
  it('the line, else the header sent in the request, else the product', () => {
    const rates = (lines: { taxPercent?: number | null }[], header?: number) =>
      lineRates(lines, header, products).map((r) => r.toString());
    expect(rates([{}, {}])).toEqual(['14', '0']); // the products
    expect(rates([{}, { taxPercent: null }], 14)).toEqual(['14', '14']); // an old screen
    expect(rates([{ taxPercent: 0 }, {}], 14)).toEqual(['0', '14']);
    expect(rates([{ taxPercent: 5 }, { taxPercent: 0 }])).toEqual(['5', '0']);
  });
});

describe('patchHeaderRate (a PATCH with lines: the stored header rate stays)', () => {
  it('sent now -> stored (if not null) -> none (the product)', () => {
    expect(patchHeaderRate(undefined, D(14))?.toString()).toBe('14'); // W4-16
    expect(patchHeaderRate(0, D(14))?.toString()).toBe('0');
    expect(patchHeaderRate(null, D(14))?.toString()).toBe('14');
    expect(patchHeaderRate(undefined, null)).toBeUndefined();
    const products = [{ taxPercent: D(0) }];
    const rate = (sent?: number) =>
      lineRates([{}], patchHeaderRate(sent, D(14)), products)[0].toString();
    expect(rate()).toBe('14'); // the stored header wins over the product
    const mixed = lineRates([{}], patchHeaderRate(undefined, null), products);
    expect(mixed[0].toString()).toBe('0'); // a mixed draft: the product
  });
});

describe('withTaxes (the taxes of a stored document, never stored)', () => {
  it('SI-2026-000006: one line 1300 @14 -> [{ "14", "1300.00", "182.00" }]', () => {
    const doc = withTaxes({
      code: 'SI-2026-000006',
      subTotal: D(1300),
      discountValue: D(0),
      lines: [{ lineTotal: D(1300), taxPercent: D(14) }],
    });
    expect(doc.code).toBe('SI-2026-000006'); // the rest of the answer stays
    expect(JSON.parse(JSON.stringify(doc.taxes))).toEqual([
      { taxPercent: '14', taxableAmount: '1300.00', taxValue: '182.00' },
    ]);
  });

  it('SQ-2 / SI-8 as stored (subTotal 1120, discount 56): the 0 row and the 14 row', () => {
    const lines = [line(180, 14), line(140, 14), line(650, 0), line(150, 0)];
    const doc = withTaxes({ subTotal: D(1120), discountValue: D(56), lines });
    expect(JSON.parse(JSON.stringify(doc.taxes))).toEqual([
      { taxPercent: '0', taxableAmount: '760.00', taxValue: '0.00' },
      { taxPercent: '14', taxableAmount: '304.00', taxValue: '42.56' },
    ]);
    // the rows add up to what calcDocumentTotals saved on the header
    const saved = calcDocumentTotals(lines, 5);
    const sum = doc.taxes.reduce((a, t) => a + Number(t.taxValue), 0);
    expect(sum.toFixed(2)).toBe(saved.taxValue.toFixed(2));
  });
});
