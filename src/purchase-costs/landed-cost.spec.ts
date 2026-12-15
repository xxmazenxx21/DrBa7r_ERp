import { HttpException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { spreadByWeight } from '../reports/report-query';
import {
  allocate,
  allocationWeights,
  displayShare,
  onHandShare,
  splitCost,
  type WeightedLine,
} from './landed-cost';
import type { DecimalInput } from '../utils/document/document-totals';

// Unit tests of the landed-cost rules (no DB, Week 10 Task 1): every number
// of section 1 of doc/week10/Week_10_Tasks.pdf.
const D = (v: DecimalInput) => new Prisma.Decimal(v);
const s = (v: Prisma.Decimal) => v.toFixed(2);

/** PI-2026-000002: paste 12 x 20 (stockUnitCost 20), electric 2 x 380. */
const PI2 = [
  { id: 'line-a-paste', baseQuantity: '12', stockUnitCost: '20' },
  { id: 'line-b-electric', baseQuantity: '2', stockUnitCost: '380' },
];

const shares = (lines: WeightedLine[], total: string) =>
  allocate(lines, D(total)).map((x) => [x.id, s(x.landedCost)]);

/** The error body of a thrown HttpException. */
const errorOf = (work: () => unknown) => {
  try {
    work();
  } catch (e) {
    expect(e).toBeInstanceOf(HttpException);
    return (e as HttpException).getResponse();
  }
  throw new Error('no error thrown');
};

describe('allocationWeights (decision 4)', () => {
  it('VALUE = stockUnitCost x baseQuantity, QUANTITY = baseQuantity', () => {
    const value = allocationWeights('VALUE', PI2).map((w) =>
      w.weight.toString(),
    );
    const quantity = allocationWeights('QUANTITY', PI2).map((w) =>
      w.weight.toString(),
    );
    expect(value).toEqual(['240', '760']);
    expect(quantity).toEqual(['12', '2']);
  });
});

describe('allocate (decision 4)', () => {
  it('LC-1: shipping 150 by VALUE -> paste 36.00, electric 114.00 (150 x 240 / 1000, the last takes the rest)', () => {
    expect(shares(allocationWeights('VALUE', PI2), '150')).toEqual([
      ['line-a-paste', '36.00'],
      ['line-b-electric', '114.00'],
    ]);
  });

  it('LC-1 by QUANTITY -> paste 128.57 (150 x 12 / 14), electric 21.43', () => {
    expect(shares(allocationWeights('QUANTITY', PI2), '150')).toEqual([
      ['line-a-paste', '128.57'],
      ['line-b-electric', '21.43'],
    ]);
  });

  it('LC-2: customs 200 + clearance 50 = 250 by VALUE -> 60.00 / 190.00; LC-3: 30 by QUANTITY -> 25.71 / 4.29', () => {
    expect(shares(allocationWeights('VALUE', PI2), '250')).toEqual([
      ['line-a-paste', '60.00'],
      ['line-b-electric', '190.00'],
    ]);
    expect(shares(allocationWeights('QUANTITY', PI2), '30')).toEqual([
      ['line-a-paste', '25.71'],
      ['line-b-electric', '4.29'],
    ]);
  });

  it('takes the lines in the invoice-line id order, whatever order they come in', () => {
    const reversed = [...allocationWeights('VALUE', PI2)].reverse();
    expect(shares(reversed, '150')).toEqual([
      ['line-a-paste', '36.00'],
      ['line-b-electric', '114.00'],
    ]);
  });

  it('no stock line -> 400 BAD_REQUEST field purchaseInvoiceId', () => {
    expect(errorOf(() => allocate([], D(150)))).toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
      field: 'purchaseInvoiceId',
      message: 'The purchase invoice has no stock lines',
    });
  });

  it('every weight 0 (free goods by VALUE) -> 400 BAD_REQUEST field allocationMethod', () => {
    const free = allocationWeights('VALUE', [
      { id: 'a', baseQuantity: '5', stockUnitCost: '0' },
      { id: 'b', baseQuantity: '3', stockUnitCost: '0' },
    ]);
    expect(errorOf(() => allocate(free, D(100)))).toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
      field: 'allocationMethod',
      message: 'The stock lines have no value: use allocationMethod QUANTITY',
    });
  });

  it('a line of weight 0 among others gets 0.00 (and never a negative rest when it is the last)', () => {
    const lines = [
      { id: 'a', weight: D(1) },
      { id: 'b', weight: D(1) },
      { id: 'c', weight: D(0) },
    ];
    // spreadByWeight alone: 0.02, 0.02, -0.01 (each 0.015 rounded up)
    expect(shares(lines, '0.03')).toEqual([
      ['a', '0.02'],
      ['b', '0.01'],
      ['c', '0.00'],
    ]);
    expect(shares(lines, '100')).toEqual([
      ['a', '50.00'],
      ['b', '50.00'],
      ['c', '0.00'],
    ]);
  });

  it('property: 10,000 random allocations add up to the total exactly, every share >= 0 with 2 decimals', () => {
    // mulberry32: a small seeded PRNG (a failure can be replayed)
    let seed = 20261215;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (max: number) => Math.floor(random() * (max + 1));
    const amount = (max: number, decimals: number) =>
      D(int(max * 10 ** decimals)).div(10 ** decimals);

    let done = 0; // allocations checked
    let allZero = 0; // documents whose weights are all 0 (the 400 instead)
    let negativeRest = 0; // where spreadByWeight alone gives the last line < 0
    while (done < 10_000) {
      const count = 1 + int(11);
      const method = random() < 0.5 ? 'VALUE' : 'QUANTITY';
      const lines = Array.from({ length: count }, (_, i) => ({
        id: `line-${String(int(999999)).padStart(6, '0')}-${i}`,
        // 0 - 4 decimals, sometimes 0 (a free line) or tiny
        baseQuantity: random() < 0.1 ? amount(3, 4) : amount(500, int(4)),
        stockUnitCost: random() < 0.1 ? D(0) : amount(2000, int(4)),
      }));
      const weights = allocationWeights(method, lines);
      if (weights.every((w) => w.weight.lte(0))) {
        expect(() => allocate(weights, D(1))).toThrow(HttpException);
        allZero++;
        continue;
      }
      // a total of 0.01 ... 99,999.99 (small totals stress the rounding)
      const total =
        random() < 0.3
          ? amount(1, 2).plus('0.01')
          : amount(99999, 2).plus('0.01');
      const result = allocate(weights, total);
      done++;
      const sorted = [...weights].sort((a, b) => (a.id < b.id ? -1 : 1));
      const plain = spreadByWeight(
        total,
        sorted.map((w) => w.weight),
      );
      if (plain[plain.length - 1].lt(0)) negativeRest++;
      else {
        // the normal case: exactly spreadByWeight
        expect(result.map((x) => x.landedCost.toFixed(2))).toEqual(
          plain.map((p) => p.toFixed(2)),
        );
      }

      expect(result).toHaveLength(count);
      const sum = result.reduce((a, x) => a.plus(x.landedCost), D(0));
      expect(sum.toFixed(2)).toBe(total.toFixed(2));
      for (const x of result) {
        expect(x.landedCost.gte(0)).toBe(true);
        expect(x.landedCost.decimalPlaces()).toBeLessThanOrEqual(2);
      }
      const ids = result.map((x) => x.id);
      expect(ids).toEqual([...ids].sort());
    }
    // the generator reaches the edge cases (with this seed: 53 documents all 0,
    // 114 allocations where the rest would have been negative)
    expect([allZero, negativeRest]).toEqual([53, 114]);
  });
});

describe('onHandShare (decision 5)', () => {
  const mv = (quantity: number, balanceAfter: number) => ({
    quantity,
    balanceAfter,
  });

  it('no movement after the line -> 1 (nothing left the warehouse)', () => {
    expect(onHandShare([]).toString()).toBe('1');
  });

  it('only goods coming in (a purchase, a LANDED_COST of quantity 0) -> 1', () => {
    expect(onHandShare([mv(0, 40), mv(5, 45)]).toString()).toBe('1');
  });

  it('the paste of the story: 40 -> 30 (SI-10 sells 10) -> 0.75; the electric brush 4 -> 1 -> 0.25', () => {
    expect(onHandShare([mv(-10, 30)]).toString()).toBe('0.75');
    expect(onHandShare([mv(-3, 1)]).toString()).toBe('0.25');
  });

  it('a purchase between two sales: 40 -> 10 (sale), 10 -> 60 (purchase), 60 -> 30 (sale) -> 10/40 x 30/60 = 0.125', () => {
    expect(onHandShare([mv(-30, 10), mv(50, 60), mv(-30, 30)]).toString()).toBe(
      '0.125',
    );
  });

  it('a balance that reached 0 at any moment -> 0, even if goods came in later', () => {
    expect(onHandShare([mv(-40, 0)]).toString()).toBe('0');
    expect(onHandShare([mv(-10, 30), mv(-30, 0), mv(20, 20)]).toString()).toBe(
      '0',
    );
  });

  it('full precision: 3 -> 2 -> 1 is 2/3 x 1/2 = 1/3, not rounded (displayShare rounds to 6 decimals)', () => {
    const share = onHandShare([mv(-1, 2), mv(-1, 1)]);
    expect(share.decimalPlaces()).toBeGreaterThan(6);
    expect(displayShare(share).toString()).toBe('0.333333');
    expect(splitCost(D(300), share).stockCost.toFixed(2)).toBe('100.00');
  });
});

describe('splitCost', () => {
  it('LC-1 posted before any sale: share 1 -> paste 36.00 / 0.00, electric 114.00 / 0.00', () => {
    const paste = splitCost(D(36), D(1));
    const electric = splitCost(D(114), D(1));
    expect([s(paste.stockCost), s(paste.cogsCost)]).toEqual(['36.00', '0.00']);
    expect([s(electric.stockCost), s(electric.cogsCost)]).toEqual([
      '114.00',
      '0.00',
    ]);
  });

  it('LC-2 after SI-10: paste 60 x 0.75 -> 45.00 / 15.00, electric 190 x 0.25 -> 47.50 / 142.50 (stock 92.50, COGS 157.50)', () => {
    const paste = splitCost(
      D(60),
      onHandShare([{ quantity: -10, balanceAfter: 30 }]),
    );
    const electric = splitCost(
      D(190),
      onHandShare([{ quantity: -3, balanceAfter: 1 }]),
    );
    expect([s(paste.stockCost), s(paste.cogsCost)]).toEqual(['45.00', '15.00']);
    expect([s(electric.stockCost), s(electric.cogsCost)]).toEqual([
      '47.50',
      '142.50',
    ]);
    expect(s(paste.stockCost.plus(electric.stockCost))).toBe('92.50');
    expect(s(paste.cogsCost.plus(electric.cogsCost))).toBe('157.50');
  });

  it('the cancel of LC-1: what is still on the stock = m2(stockCost x share): 36 x 0.75 = 27.00, 114 x 0.25 = 28.50 (55.50 off 1104, 94.50 to 5102)', () => {
    const paste = splitCost(D(36), D('0.75'));
    const electric = splitCost(D(114), D('0.25'));
    expect([s(paste.stockCost), s(electric.stockCost)]).toEqual([
      '27.00',
      '28.50',
    ]);
    expect(s(paste.stockCost.plus(electric.stockCost))).toBe('55.50');
    expect(s(D(150).minus(paste.stockCost).minus(electric.stockCost))).toBe(
      '94.50',
    );
  });

  it('rounds the stock part half-up to the cent, the COGS part takes the rest', () => {
    const { stockCost, cogsCost } = splitCost(D('0.05'), D('0.5'));
    expect([s(stockCost), s(cogsCost)]).toEqual(['0.03', '0.02']);
  });
});
