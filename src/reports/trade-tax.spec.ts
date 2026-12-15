import { Prisma } from '../../generated/prisma/client.js';
import { calcDocumentTotals } from '../utils/document/document-tax';
import { toBase } from '../journal/document-entries';
import { spreadByWeight } from './report-query';
import {
  groupTrade,
  spreadDoc,
  spreadTax,
  type Named,
  type TradeDoc,
  type TradeLine,
} from './trade-grouping';

// Week 9 Task 4: the tax of the sales / purchases reports goes to the taxed
// lines only (spreadTax, decision 9). No DB.
const D = (v: string | number) => new Prisma.Decimal(v);
const s2 = (v: Prisma.Decimal) => v.toFixed(2);

const named = (id: string): Named => ({ id, code: id, name: id });
const cat = named('cat');

const line = (
  product: string,
  lineTotal: number | string,
  taxPercent: number | string,
): TradeLine => ({
  lineTotal: D(lineTotal),
  taxPercent: D(taxPercent),
  baseQuantity: D(1),
  lineCost: D(0),
  product: named(product),
  category: cat,
});

const doc = (over: Partial<TradeDoc> & Pick<TradeDoc, 'lines'>): TradeDoc => ({
  id: 'doc',
  isReturn: false,
  date: new Date('2026-12-07'),
  rate: D(1),
  subTotal: D(0),
  discountValue: D(0),
  taxValue: D(0),
  party: named('amal'),
  branch: named('maadi'),
  user: { id: 'admin', code: null, name: 'admin' },
  ...over,
});

/** A document whose header numbers come from calcDocumentTotals. */
const docOf = (
  lines: TradeLine[],
  discountPercent: number | null = null,
  over: Partial<TradeDoc> = {},
): TradeDoc => {
  const t = calcDocumentTotals(lines, discountPercent);
  return doc({
    lines,
    subTotal: t.subTotal,
    discountValue: t.discountValue,
    taxValue: t.taxValue,
    ...over,
  });
};

const view = (d: TradeDoc) =>
  spreadDoc(d).map((l) => [l.product.id, s2(l.amount), s2(l.tax)]);
const sumOf = (parts: Prisma.Decimal[]) =>
  parts.reduce((a, p) => a.plus(p), D(0));

describe('spreadTax: ONE rate = the numbers before Week 9', () => {
  it('600 / 300 at 14 with a discount of 45 -> tax 79.80 / 39.90 (the old Week 6 example)', () => {
    const d = doc({
      subTotal: D(900),
      discountValue: D(45),
      taxValue: D('119.70'),
      lines: [line('paste', 600, 14), line('brush', 300, '14.00')], // 14 = 14.00
    });
    expect(view(d)).toEqual([
      ['paste', '570.00', '79.80'],
      ['brush', '285.00', '39.90'],
    ]);
  });

  it('every line 0%: tax 0 everywhere, the net spread as before', () => {
    const d = docOf([line('a', 100, 0), line('b', 50, 0)], 10);
    expect(view(d)).toEqual([
      ['a', '90.00', '0.00'],
      ['b', '45.00', '0.00'],
    ]);
  });

  it('property: 5,000 random one-rate documents (rates 14 / 5 / 0 / 12.5, exchange rate 1 or 48.75) -> spreadTax = spreadByWeight(toBase(taxValue), lineTotals) exactly', () => {
    let seed = 20261215;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (max: number) => Math.floor(random() * (max + 1));
    for (let n = 0; n < 5000; n++) {
      const rate = ['14', '5', '0', '12.5'][int(3)];
      const lines = Array.from({ length: 1 + int(6) }, (_, i) =>
        line(`p${i}`, D(int(500000)).div(100), rate),
      );
      const d = docOf(lines, int(1) ? int(30) : null, {
        rate: int(1) ? D(1) : D('48.75'),
      });
      const old = spreadByWeight(
        toBase(d.taxValue, d.rate),
        lines.map((l) => l.lineTotal),
      );
      expect(spreadTax(d).map(s2)).toEqual(old.map(s2));
    }
  });
});

describe('spreadTax: different rates -> the tax goes to its own lines', () => {
  it('14 + 0 (the story, SI-2026-000008): brush 180 @14, paste 140 @14, electric 650 @0, fee 150 @0, 5% off -> 171.00 / 23.94, 133.00 / 18.62, 617.50 / 0.00, 142.50 / 0.00', () => {
    const d = docOf(
      [
        line('brush', 180, 14),
        line('paste', 140, 14),
        line('electric', 650, 0),
        line('fee', 150, 0),
      ],
      5,
    );
    expect([s2(d.subTotal), s2(d.discountValue), s2(d.taxValue)]).toEqual([
      '1120.00',
      '56.00',
      '42.56',
    ]);
    expect(view(d)).toEqual([
      ['brush', '171.00', '23.94'],
      ['paste', '133.00', '18.62'],
      ['electric', '617.50', '0.00'],
      ['fee', '142.50', '0.00'],
    ]);
  });

  it('the line order does not matter: a 0% line first or between', () => {
    const d = docOf(
      [
        line('electric', 650, 0),
        line('brush', 180, 14),
        line('fee', 150, 0),
        line('paste', 140, 14),
      ],
      5,
    );
    expect(view(d)).toEqual([
      ['electric', '617.50', '0.00'],
      ['brush', '171.00', '23.94'],
      ['fee', '142.50', '0.00'],
      ['paste', '133.00', '18.62'],
    ]);
  });

  it('14 + 5 + 0: A 1000 @14, B 500 @5, C 300 @0, D 200 @14, 10% off -> groups 0% 270.00 / 0.00, 5% 450.00 / 22.50, 14% 1080.00 / 151.20; A 126.00, B 22.50, C 0.00, D 25.20', () => {
    const d = docOf(
      [
        line('A', 1000, 14),
        line('B', 500, 5),
        line('C', 300, 0),
        line('D', 200, 14),
      ],
      10,
    );
    expect(s2(d.taxValue)).toBe('173.70');
    expect(view(d)).toEqual([
      ['A', '900.00', '126.00'],
      ['B', '450.00', '22.50'],
      ['C', '270.00', '0.00'],
      ['D', '180.00', '25.20'],
    ]);
    expect(s2(sumOf(spreadTax(d)))).toBe('173.70');
  });

  it('a return (SR-2026-000003): 2 paste 70 @14 + electric 650 @0, discount 36, tax 9.31 -> paste 66.50 / 9.31, electric 617.50 / 0.00; groupTrade puts them in returnsAmount / returnsTax', () => {
    const d = doc({
      id: 'sr3',
      isReturn: true,
      subTotal: D(720),
      discountValue: D(36),
      taxValue: D('9.31'),
      lines: [line('paste', 70, 14), line('electric', 650, 0)],
    });
    expect(view(d)).toEqual([
      ['paste', '66.50', '9.31'],
      ['electric', '617.50', '0.00'],
    ]);
    const { rows, totals } = groupTrade([d], 'product');
    expect(
      rows.map((r) => [r.key, s2(r.returnsAmount), s2(r.returnsTax)]),
    ).toEqual([
      ['paste', '66.50', '9.31'],
      ['electric', '617.50', '0.00'],
    ]);
    expect([s2(totals.returnsTax), s2(totals.invoicesTax)]).toEqual([
      '9.31',
      '0.00',
    ]);
  });

  it('another currency (rate 50): 3.33 @14, 3.34 @14, 3.35 @0, discount 0.50 -> tax 0.89 x 50 = 44.50 all on the 14% lines (22.22 / 22.28), the net 476.00 spread as before', () => {
    const d = doc({
      rate: D(50),
      subTotal: D('10.02'),
      discountValue: D('0.50'),
      taxValue: D('0.89'), // 14% of the 14% group's 6.34
      lines: [
        line('a', '3.33', 14),
        line('b', '3.34', 14),
        line('c', '3.35', 0),
      ],
    });
    expect(
      calcDocumentTotals(d.lines, null, d.discountValue).taxValue.toFixed(2),
    ).toBe('0.89');
    expect(view(d)).toEqual([
      ['a', '158.19', '22.22'],
      ['b', '158.67', '22.28'],
      ['c', '159.14', '0.00'],
    ]);
    const lines = spreadDoc(d);
    expect(s2(sumOf(lines.map((l) => l.amount)))).toBe('476.00');
    expect(s2(sumOf(lines.map((l) => l.tax)))).toBe('44.50');
  });

  it('property: 5,000 random mixed-rate documents -> the lines add up to toBase(taxValue) and every 0% line gets 0', () => {
    let seed = 7;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (max: number) => Math.floor(random() * (max + 1));
    for (let n = 0; n < 5000; n++) {
      const lines = Array.from({ length: 2 + int(6) }, (_, i) =>
        line(
          `p${i}`,
          D(int(500000)).div(100),
          ['14', '5', '0', '12.5'][int(3)],
        ),
      );
      const d = docOf(lines, int(1) ? int(30) : null, {
        rate: int(1) ? D(1) : D('48.75'),
      });
      const taxes = spreadTax(d);
      expect(s2(sumOf(taxes))).toBe(s2(toBase(d.taxValue, d.rate)));
      lines.forEach((l, i) => {
        if (l.taxPercent.isZero()) expect(s2(taxes[i])).toBe('0.00');
      });
    }
  });
});
