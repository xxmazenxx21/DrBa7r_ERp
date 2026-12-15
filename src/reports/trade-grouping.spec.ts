import { Prisma } from '../../generated/prisma/client.js';
import {
  groupTrade,
  netOf,
  spreadDoc,
  type Named,
  type TradeDoc,
  type TradeLine,
} from './trade-grouping';

// Unit tests for the grouping of the sales / purchases reports (Task 4, no DB).
const D = (v: string | number) => new Prisma.Decimal(v);
const s2 = (v: Prisma.Decimal) => v.toFixed(2);

const named = (id: string, name = id): Named => ({ id, code: id, name });
const paste = named('paste', 'معجون');
const brush = named('brush', 'فرشة');
const care = named('care', 'أدوات العناية');
const teeth = named('teeth', 'أسنان');

const line = (
  product: Named,
  category: Named,
  lineTotal: number | string,
  baseQuantity: number,
  lineCost: number | string = 0,
  taxPercent: number | string = 14, // Week 9: every line has its rate
): TradeLine => ({
  lineTotal: D(lineTotal),
  taxPercent: D(taxPercent),
  baseQuantity: D(baseQuantity),
  lineCost: D(lineCost),
  product,
  category,
});

const doc = (over: Partial<TradeDoc> & Pick<TradeDoc, 'id' | 'lines'>) => ({
  isReturn: false,
  date: new Date('2026-11-27'),
  rate: D(1),
  subTotal: D(0),
  discountValue: D(0),
  taxValue: D(0),
  party: named('shifa', 'صيدلية الشفاء'),
  branch: named('maadi', 'فرع المعادي'),
  user: { id: 'admin', code: null, name: 'admin' },
  ...over,
});

describe('spreadDoc: the header discount and the tax spread by lineTotal', () => {
  it('600 / 300 with a discount of 45 -> 570.00 / 285.00; tax 119.70 -> 79.80 / 39.90', () => {
    const lines = spreadDoc(
      doc({
        id: 'si1',
        subTotal: D(900),
        discountValue: D(45),
        taxValue: D('119.70'),
        lines: [line(paste, teeth, 600, 24), line(brush, care, 300, 36)],
      }),
    );
    expect(lines.map((l) => [s2(l.amount), s2(l.tax)])).toEqual([
      ['570.00', '79.80'],
      ['285.00', '39.90'],
    ]);
  });

  it('a foreign-currency invoice (rate 50): the lines add up EXACTLY to toBase(subTotal - discountValue) and toBase(taxValue)', () => {
    // 3 equal lines, subTotal 10.01, discount 0.50 -> net 9.51 x 50 = 475.50
    const d = doc({
      id: 'usd',
      rate: D(50),
      subTotal: D('10.01'),
      discountValue: D('0.50'),
      taxValue: D('1.33'),
      lines: [
        line(paste, teeth, '3.33', 1),
        line(brush, care, '3.33', 1),
        line(brush, care, '3.35', 1),
      ],
    });
    const lines = spreadDoc(d);
    expect(lines.map((l) => s2(l.amount))).toEqual([
      '158.18', // 475.50 x 3.33 / 10.01 = 158.1818
      '158.18',
      '159.14', // the last line takes the rest
    ]);
    const sum = (k: 'amount' | 'tax') =>
      lines.reduce((a, l) => a.plus(l[k]), D(0));
    expect(s2(sum('amount'))).toBe('475.50');
    expect(s2(sum('tax'))).toBe('66.50'); // 1.33 x 50
  });
});

describe('groupTrade', () => {
  // the story's sales, small: 2 invoices + 1 return
  const docs = (): TradeDoc[] => [
    doc({
      id: 'si1',
      date: new Date('2026-11-27'),
      subTotal: D(900),
      discountValue: D(45),
      taxValue: D('119.70'),
      lines: [
        line(paste, teeth, 600, 24, '400.00'),
        line(brush, care, 300, 36, '240.91'),
      ],
    }),
    doc({
      id: 'si4',
      date: new Date('2026-12-01'),
      subTotal: D(360),
      discountValue: D(18),
      taxValue: D('47.88'),
      user: { id: 'karim', code: null, name: 'karim' },
      lines: [line(brush, care, 360, 24, '256.36')],
    }),
    doc({
      id: 'sr1',
      isReturn: true,
      date: new Date('2026-11-27'),
      subTotal: D(180),
      discountValue: D(9),
      taxValue: D('23.94'),
      lines: [line(brush, care, 180, 12, '128.18')],
    }),
  ];

  it('groupBy product: quantity = sold - returned, counts = distinct documents per row', () => {
    const { rows, totals } = groupTrade(docs(), 'product');
    // largest net first: paste 570.00, then brush 285 + 342 - 171 = 456.00
    expect(
      rows.map((r) => [
        r.key,
        r.invoices.size,
        r.returns.size,
        r.quantity.toString(),
        s2(r.invoicesAmount),
        s2(r.returnsAmount),
        s2(netOf(r)),
      ]),
    ).toEqual([
      ['paste', 1, 0, '24', '570.00', '0.00', '570.00'],
      ['brush', 2, 1, '48', '627.00', '171.00', '456.00'], // 36 + 24 - 12
    ]);
    // si1 has 2 products: counted once in the totals
    expect([totals.invoices.size, totals.returns.size]).toEqual([2, 1]);
    expect(s2(netOf(totals))).toBe('1026.00'); // 855 + 342 - 171
    expect(s2(totals.invoicesCost.minus(totals.returnsCost))).toBe('769.09');
  });

  it('invoicesQuantity = sold, the returns NOT taken off (the soldQty of the scrap rate, Week 8)', () => {
    const { rows, totals } = groupTrade(docs(), 'product');
    expect(rows.map((r) => [r.key, r.invoicesQuantity.toString()])).toEqual([
      ['paste', '24'],
      ['brush', '60'], // 36 + 24; 12 came back
    ]);
    expect(totals.invoicesQuantity.toString()).toBe('84');
  });

  it('groupBy user / month: the return goes to who made it and to its own date; day / month ordered by date', () => {
    const byUser = groupTrade(docs(), 'user').rows;
    expect(byUser.map((r) => [r.name, s2(netOf(r))])).toEqual([
      ['admin', '684.00'], // 855 - 171
      ['karim', '342.00'],
    ]);
    const byMonth = groupTrade(docs(), 'month').rows;
    expect(byMonth.map((r) => [r.key, s2(netOf(r))])).toEqual([
      ['2026-11', '684.00'],
      ['2026-12', '342.00'],
    ]);
  });

  it('a product filter keeps the lines AFTER the spread (the brush keeps its share of the discount)', () => {
    const { rows, totals } = groupTrade(
      docs(),
      'customer',
      (l) => l.product.id === 'brush',
    );
    expect(rows).toHaveLength(1);
    expect(s2(netOf(totals))).toBe('456.00'); // 285 + 342 - 171
    expect(s2(totals.invoicesTax.minus(totals.returnsTax))).toBe('63.84'); // 39.90 + 47.88 - 23.94
    expect([totals.invoices.size, totals.returns.size]).toEqual([2, 1]);
  });

  it('no documents -> no rows and zero totals', () => {
    const { rows, totals } = groupTrade([], 'branch');
    expect(rows).toEqual([]);
    expect([totals.invoices.size, s2(netOf(totals))]).toEqual([0, '0.00']);
  });
});
