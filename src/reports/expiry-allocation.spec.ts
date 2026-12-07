import { Prisma } from '../../generated/prisma/client.js';
import { allocateExpiry, daysBetween } from './expiry-allocation';

// Unit tests for the estimated expiry (Task 5, no DB).
const D = (v: string | number) => new Prisma.Decimal(v);
const day = (s: string) => new Date(s);
const view = (a: ReturnType<typeof allocateExpiry>) => ({
  lots: a.lots.map((l) => [
    l.expiryDate.toISOString().slice(0, 10),
    l.quantity.toString(),
  ]),
  unknown: a.unknown.toString(),
});

// the toothpaste of the task: 50 bought first (March), then 40 (June);
// the lots come newest purchase first
const lots = () => [
  { expiryDate: day('2027-06-30'), baseQuantity: D(40) },
  { expiryDate: day('2027-03-31'), baseQuantity: D(50) },
];

describe('allocateExpiry', () => {
  it('Q 60 -> 40 @ 2027-06-30 (the newest purchase) + 20 @ 2027-03-31; nothing unknown', () => {
    expect(view(allocateExpiry(D(60), lots()))).toEqual({
      lots: [
        ['2027-06-30', '40'],
        ['2027-03-31', '20'],
      ],
      unknown: '0',
    });
  });

  it('Q bigger than the purchases (100 > 90) -> both lots full, the rest 10 in unknown', () => {
    expect(view(allocateExpiry(D(100), lots()))).toEqual({
      lots: [
        ['2027-06-30', '40'],
        ['2027-03-31', '50'],
      ],
      unknown: '10',
    });
  });

  it('Q smaller than the newest lot -> only that lot', () => {
    expect(view(allocateExpiry(D('12.5'), lots()))).toEqual({
      lots: [['2027-06-30', '12.5']],
      unknown: '0',
    });
  });

  it('no purchase line with a date -> everything unknown; Q 0 -> nothing', () => {
    expect(view(allocateExpiry(D(30), []))).toEqual({
      lots: [],
      unknown: '30',
    });
    expect(view(allocateExpiry(D(0), lots()))).toEqual({
      lots: [],
      unknown: '0',
    });
  });

  it('two lots with the same expiry date are merged', () => {
    const same = [
      { expiryDate: day('2027-01-31'), baseQuantity: D(10) },
      { expiryDate: day('2027-01-31'), baseQuantity: D(10) },
      { expiryDate: day('2026-12-31'), baseQuantity: D(10) },
    ];
    expect(view(allocateExpiry(D(25), same))).toEqual({
      lots: [
        ['2027-01-31', '20'],
        ['2026-12-31', '5'],
      ],
      unknown: '0',
    });
  });
});

describe('daysBetween', () => {
  it('days left from today; negative = expired', () => {
    expect(daysBetween(day('2026-12-07'), day('2027-01-06'))).toBe(30);
    expect(daysBetween(day('2026-12-07'), day('2026-12-07'))).toBe(0);
    expect(daysBetween(day('2026-12-07'), day('2026-12-01'))).toBe(-6);
  });
});
