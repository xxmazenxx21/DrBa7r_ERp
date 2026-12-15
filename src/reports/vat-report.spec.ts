import { Prisma } from '../../generated/prisma/client.js';
import { calcDocumentTotals } from '../utils/document/document-tax';
import { toBase } from '../journal/document-entries';
import {
  vatParts,
  vatSums,
  type VatDocInput,
  type VatDocType,
} from './vat-report';

// Week 9 Task 4: the numbers of GET /reports/vat (decision 9). No DB.
const D = (v: string | number) => new Prisma.Decimal(v);
const s2 = (v: Prisma.Decimal) => v.toFixed(2);

const l = (lineTotal: number | string, taxPercent: number | string) => ({
  lineTotal: D(lineTotal),
  taxPercent: D(taxPercent),
});

/** A document whose header numbers come from calcDocumentTotals. */
const docOf = (
  type: VatDocType,
  code: string,
  lines: ReturnType<typeof l>[],
  discountPercent: number | null = null,
  over: Partial<VatDocInput> = {},
): VatDocInput => {
  const t = calcDocumentTotals(lines, discountPercent);
  return {
    type,
    id: code,
    code,
    date: new Date('2026-12-07'),
    rate: D(1),
    subTotal: t.subTotal,
    discountValue: t.discountValue,
    taxValue: t.taxValue,
    lines,
    ...over,
  };
};

// the story (Week 9 section 1)
const si8 = () =>
  docOf(
    'SI',
    'SI-2026-000008',
    [l(180, 14), l(140, 14), l(650, 0), l(150, 0)],
    5,
  );
const sr3 = (): VatDocInput => ({
  type: 'SR',
  id: 'SR-2026-000003',
  code: 'SR-2026-000003',
  date: new Date('2026-12-07'),
  rate: D(1),
  subTotal: D(720),
  discountValue: D(36), // its share of the invoice discount
  taxValue: D('9.31'),
  lines: [l(70, 14), l(650, 0)],
});
const pi2 = () => docOf('PI', 'PI-2026-000002', [l(240, 14), l(760, 0)]);

const parts = (d: VatDocInput) =>
  vatParts(d).map((p) => [
    p.taxPercent.toString(),
    s2(p.taxableAmount),
    s2(p.taxValue),
  ]);

describe('vatParts: a document split by its rate groups, base currency', () => {
  it('SI-2026-000008 -> [0, 760.00, 0.00], [14, 304.00, 42.56]', () => {
    expect(parts(si8())).toEqual([
      ['0', '760.00', '0.00'],
      ['14', '304.00', '42.56'],
    ]);
  });

  it('one rate 14 -> one group = toBase(subTotal - discountValue) and toBase(taxValue) (the old numbers)', () => {
    const d = docOf('SI', 'SI-1', [l(600, 14), l(300, '14.00')], 5);
    expect(parts(d)).toEqual([['14', '855.00', '119.70']]);
  });

  it('another currency (rate 50): 10.00 @14 + 5.01 @0 -> the groups add up to toBase(net) / toBase(tax)', () => {
    const d = docOf('SI', 'SI-USD', [l(10, 14), l('5.01', 0)], 3, {
      rate: D(50),
    });
    // net 15.01 - 0.45 = 14.56; 0%: m2(14.56 x 5.01 / 15.01) = 4.86, 14%: 9.70 -> tax 1.36
    expect([s2(d.discountValue), s2(d.taxValue)]).toEqual(['0.45', '1.36']);
    expect(parts(d)).toEqual([
      ['0', '243.00', '0.00'],
      ['14', '485.00', '68.00'],
    ]);
  });
});

describe('vatSums', () => {
  it('the story day (SI-8, SR-3, PI-2): documents, exempt, byRate', () => {
    const r = vatSums([pi2(), sr3(), si8()]);
    expect(
      r.documents.map((d) => [
        d.code,
        s2(d.taxableAmount),
        s2(d.exemptAmount),
        s2(d.taxValue),
      ]),
    ).toEqual([
      ['PI-2026-000002', '240.00', '760.00', '33.60'],
      ['SI-2026-000008', '304.00', '760.00', '42.56'],
      ['SR-2026-000003', '-66.50', '-617.50', '-9.31'],
    ]);
    expect(
      [
        r.taxableSales,
        r.taxablePurchases,
        r.exemptSales,
        r.exemptPurchases,
        r.salesTax,
        r.purchasesTax,
      ].map(s2),
    ).toEqual(['237.50', '240.00', '142.50', '760.00', '33.25', '33.60']);
    expect(
      r.byRate.map((x) => [
        x.taxPercent.toString(),
        s2(x.taxableSales),
        s2(x.salesTax),
        s2(x.taxablePurchases),
        s2(x.purchasesTax),
      ]),
    ).toEqual([
      ['0', '142.50', '0.00', '760.00', '0.00'],
      ['14', '237.50', '33.25', '240.00', '33.60'],
    ]);
  });

  it('one-rate documents keep the old numbers: taxableAmount = toBase(subTotal - discountValue), exemptAmount 0.00 (the November of W6-14)', () => {
    const nov = (
      type: VatDocType,
      code: string,
      date: string,
      net: number,
      tax: string,
      over: Partial<VatDocInput> = {},
    ) => ({
      type,
      id: code,
      code,
      date: new Date(date),
      rate: D(1),
      subTotal: D(net),
      discountValue: D(0),
      taxValue: D(tax),
      lines: [l(net, 14)],
      ...over,
    });
    const r = vatSums([
      nov('SI', 'SI-2026-000003', '2026-11-30', 684, '95.76'),
      nov('SI', 'SI-2026-000001', '2026-11-27', 900, '119.70', {
        discountValue: D(45),
        lines: [l(600, 14), l(300, 14)],
      }),
      nov('SR', 'SR-2026-000001', '2026-11-27', 171, '23.94'),
      nov('PI', 'PI-2026-000001', '2026-11-24', 1350, '189.00'),
    ]);
    expect(
      r.documents.map((d) => [
        d.code,
        s2(d.taxableAmount),
        s2(d.exemptAmount),
        s2(d.taxValue),
      ]),
    ).toEqual([
      ['PI-2026-000001', '1350.00', '0.00', '189.00'],
      ['SI-2026-000001', '855.00', '0.00', '119.70'],
      ['SR-2026-000001', '-171.00', '0.00', '-23.94'],
      ['SI-2026-000003', '684.00', '0.00', '95.76'],
    ]);
    expect(
      [r.taxableSales, r.taxablePurchases, r.salesTax, r.purchasesTax].map(s2),
    ).toEqual(['1368.00', '1350.00', '191.52', '189.00']);
    expect([s2(r.exemptSales), s2(r.exemptPurchases)]).toEqual([
      '0.00',
      '0.00',
    ]);
    expect(r.byRate.map((x) => x.taxPercent.toString())).toEqual(['14']);
  });

  it('a document with taxValue 0 (every line 0%) is NOT in documents[] but counts in exempt and byRate 0%; a foreign one at its rate', () => {
    const zero = docOf('SI', 'SI-0', [l(500, 0)], 10);
    const pr = docOf('PR', 'PR-0', [l(100, 0)], null, { rate: D(2) });
    const r = vatSums([zero, pr, si8()]);
    expect(r.documents.map((d) => d.code)).toEqual(['SI-2026-000008']);
    expect([s2(r.exemptSales), s2(r.exemptPurchases)]).toEqual([
      '1210.00', // 450 + 760
      '-200.00', // a purchase return of 100 x 2
    ]);
    expect([s2(r.taxableSales), s2(r.salesTax)]).toEqual(['304.00', '42.56']);
    expect(
      r.byRate.map((x) => [
        x.taxPercent.toString(),
        s2(x.taxableSales),
        s2(x.taxablePurchases),
      ]),
    ).toEqual([
      ['0', '1210.00', '-200.00'],
      ['14', '304.00', '0.00'],
    ]);
  });

  it('14 + 5 + 0 -> byRate ascending 0 / 5 / 14; the rows add up to the documents', () => {
    const d = docOf(
      'SI',
      'SI-X',
      [l(1000, 14), l(500, 5), l(300, 0), l(200, 14)],
      10,
    );
    const r = vatSums([d]);
    expect(
      r.byRate.map((x) => [
        x.taxPercent.toString(),
        s2(x.taxableSales),
        s2(x.salesTax),
      ]),
    ).toEqual([
      ['0', '270.00', '0.00'],
      ['5', '450.00', '22.50'],
      ['14', '1080.00', '151.20'],
    ]);
    const [doc] = r.documents;
    expect([
      s2(doc.taxableAmount),
      s2(doc.exemptAmount),
      s2(doc.taxValue),
    ]).toEqual(['1530.00', '270.00', '173.70']);
  });

  it('property: 3,000 random one-rate documents (rates 14 / 5 / 12.5, exchange rate 1 or 48.75, returns too) -> taxableAmount = toBase(subTotal - discountValue) x sign, exemptAmount 0', () => {
    let seed = 99;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (max: number) => Math.floor(random() * (max + 1));
    for (let n = 0; n < 3000; n++) {
      const rate = ['14', '5', '12.5'][int(2)];
      const type = (['SI', 'SR', 'PI', 'PR'] as const)[int(3)];
      const lines = Array.from({ length: 1 + int(5) }, () =>
        l(D(1 + int(500000)).div(100), rate),
      );
      const d = docOf(type, `D${n}`, lines, int(1) ? int(30) : null, {
        rate: int(1) ? D(1) : D('48.75'),
      });
      const sign = type === 'SR' || type === 'PR' ? -1 : 1;
      const [row] = vatSums([d]).documents;
      expect(s2(row.taxableAmount)).toBe(
        s2(toBase(d.subTotal.minus(d.discountValue), d.rate).times(sign)),
      );
      expect(row.exemptAmount.isZero()).toBe(true);
    }
  });
});
