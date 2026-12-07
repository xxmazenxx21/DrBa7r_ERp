import { Prisma } from '../../generated/prisma/client.js';
import { ageParty, type AgingItem } from './aging-allocation';

const d = (v: string | number) => new Prisma.Decimal(v);
const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const view = (r: ReturnType<typeof ageParty>) => ({
  balance: r.balance.toFixed(2),
  d0_30: r.d0_30.toFixed(2),
  d31_60: r.d31_60.toFixed(2),
  d61_90: r.d61_90.toFixed(2),
  over90: r.over90.toFixed(2),
  advance: r.advance.toFixed(2),
  oldestDocument: r.oldestDocument,
  oldestDays: r.oldestDays,
});

describe('ageParty (aging of one party, Week 6 Task 7)', () => {
  it('the Al-Shifa example of the task (asOf 2026-12-28): SI-1 974.70 - 400 paid = 574.70, its return 194.94 -> 379.76, the voucher 300 on the oldest -> 79.76 (31 days); SI-3 779.76 (28 days); SI-4 nets 0 -> balance 859.52', () => {
    const items: AgingItem[] = [
      {
        ref: 'SI-2026-000001',
        date: day('2026-11-27'),
        amount: d('574.70'),
        invoiceId: 'si1',
      },
      {
        ref: 'SR-2026-000001',
        date: day('2026-11-27'),
        amount: d('-194.94'),
        settles: 'si1',
      },
      { ref: 'RV-2026-000001', date: day('2026-11-28'), amount: d('-300') },
      {
        ref: 'SI-2026-000003',
        date: day('2026-11-30'),
        amount: d('779.76'),
        invoiceId: 'si3',
      },
    ];
    expect(view(ageParty(items, day('2026-12-28')))).toEqual({
      balance: '859.52',
      d0_30: '779.76',
      d31_60: '79.76',
      d61_90: '0.00',
      over90: '0.00',
      advance: '0.00',
      oldestDocument: 'SI-2026-000001',
      oldestDays: 31,
    });
  });

  it('payments bigger than the debts -> advance, every bucket 0, balance = -advance, no oldest document', () => {
    const items: AgingItem[] = [
      {
        ref: 'SI-1',
        date: day('2026-10-01'),
        amount: d('100'),
        invoiceId: 'a',
      },
      { ref: 'RV-1', date: day('2026-10-05'), amount: d('-250') },
    ];
    expect(view(ageParty(items, day('2026-12-28')))).toEqual({
      balance: '-150.00',
      d0_30: '0.00',
      d31_60: '0.00',
      d61_90: '0.00',
      over90: '0.00',
      advance: '150.00',
      oldestDocument: null,
      oldestDays: null,
    });
  });

  it('a return whose invoice is NOT the oldest settles its own invoice (not the oldest); what it has left goes FIFO', () => {
    const items: AgingItem[] = [
      {
        ref: 'SI-1',
        date: day('2026-09-01'),
        amount: d('500'),
        invoiceId: 'old',
      },
      {
        ref: 'SI-2',
        date: day('2026-12-10'),
        amount: d('200'),
        invoiceId: 'new',
      },
      // a return of 260 on SI-2: 200 settle SI-2, the 60 left go to SI-1
      {
        ref: 'SR-1',
        date: day('2026-12-15'),
        amount: d('-260'),
        settles: 'new',
      },
    ];
    expect(view(ageParty(items, day('2026-12-28')))).toEqual({
      balance: '440.00',
      d0_30: '0.00',
      d31_60: '0.00',
      d61_90: '0.00',
      over90: '440.00', // SI-1: 118 days
      advance: '0.00',
      oldestDocument: 'SI-1',
      oldestDays: 118,
    });
  });

  it('buckets by age (30 / 31, 60 / 61, 90 / 91 days), a dueDate after asOf = 0-30, FIFO by date then reference', () => {
    const asOf = day('2026-12-31');
    const items: AgingItem[] = [
      { ref: 'B', date: day('2026-12-01'), amount: d('1') }, // 30
      { ref: 'C', date: day('2026-11-30'), amount: d('2') }, // 31
      { ref: 'D', date: day('2026-11-01'), amount: d('4') }, // 60
      { ref: 'E', date: day('2026-10-31'), amount: d('8') }, // 61
      { ref: 'F', date: day('2026-10-02'), amount: d('16') }, // 90
      { ref: 'G2', date: day('2026-10-01'), amount: d('32') }, // 91
      { ref: 'G1', date: day('2026-10-01'), amount: d('64') }, // 91, before G2 by reference
      { ref: 'H', date: day('2027-01-15'), amount: d('128') }, // due later: -15
      { ref: 'RV', date: day('2026-12-20'), amount: d('-70') }, // pays G1 64 + 6 of G2
    ];
    expect(view(ageParty(items, asOf))).toEqual({
      balance: '185.00',
      d0_30: '129.00',
      d31_60: '6.00',
      d61_90: '24.00',
      over90: '26.00',
      advance: '0.00',
      oldestDocument: 'G2',
      oldestDays: 91,
    });
  });
});
