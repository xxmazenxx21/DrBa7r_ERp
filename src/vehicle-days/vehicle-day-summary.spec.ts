import { Prisma } from '../../generated/prisma/client.js';
import { DocumentStatus, JournalSource } from '../../generated/prisma/enums.js';
import type { Statement, StatementLine } from '../journal/balances';
import { custodyView, type CustodyEntryLink } from './vehicle-day-summary';

// Week 7 fix after the frontend test: the custody part of a day's summary
// hides a CANCELLED entry + its reversal only when BOTH are on the day.
describe('custodyView (vehicle-day summary, custody part)', () => {
  const D = (v: string | number) => new Prisma.Decimal(v);
  const DAY = new Date('2026-12-07T00:00:00.000Z');

  type L = [
    entryId: string,
    source: JournalSource,
    debit: string,
    credit: string,
  ];
  /** A custody statement (DEBIT nature) like buildStatement() returns it. */
  const statement = (opening: string, rows: L[]): Statement => {
    let balance = D(opening);
    let debit = D(0);
    let credit = D(0);
    const lines = rows.map(([entryId, sourceType, d, c]): StatementLine => {
      balance = balance.plus(d).minus(c);
      debit = debit.plus(d);
      credit = credit.plus(c);
      return {
        date: DAY,
        entryId,
        entryCode: `JE-${entryId}`,
        sourceType,
        sourceId: null,
        sourceCode: `${sourceType}-${entryId}`,
        description: entryId,
        debit: D(d).toFixed(2),
        credit: D(c).toFixed(2),
        balance: balance.toFixed(2),
      };
    });
    return {
      openingBalance: D(opening).toFixed(2),
      lines,
      totalDebit: debit.toFixed(2),
      totalCredit: credit.toFixed(2),
      closingBalance: balance.toFixed(2),
    };
  };
  const posted = (id: string, reversalOfId: string | null = null) =>
    ({ id, status: DocumentStatus.POSTED, reversalOfId }) as CustodyEntryLink;
  const cancelled = (id: string) =>
    ({
      id,
      status: DocumentStatus.CANCELLED,
      reversalOfId: null,
    }) as CustodyEntryLink;

  /** opening + in - out = the statement's closing balance (every case). */
  const expectBalanced = (
    s: Statement,
    view: ReturnType<typeof custodyView>,
  ) => {
    expect(D(view.opening).plus(view.in).minus(view.out).toFixed(2)).toBe(
      s.closingBalance,
    );
  };

  it("Ahmed's day: a voucher and a vehicle expense cancelled on the same day -> both pairs hidden: in 1,700.00 / out 455.55, closing 1,244.45 (was 9,411.10 / 8,166.65)", () => {
    const s = statement('0', [
      ['rv1', JournalSource.RV, '1700', '0'], // live collection
      ['vx1', JournalSource.VX, '0', '455.55'], // live expense from custody
      ['rv2', JournalSource.RV, '7500', '0'], // cancelled the same day
      ['rv2r', JournalSource.RV, '0', '7500'], // its reversal
      ['vx2', JournalSource.VX, '0', '211.10'], // cancelled the same day
      ['vx2r', JournalSource.VX, '211.10', '0'], // its reversal
    ]);
    // before the fix the summary returned the statement's totals
    expect([s.totalDebit, s.totalCredit]).toEqual(['9411.10', '8166.65']);
    const view = custodyView(s, [
      posted('rv1'),
      posted('vx1'),
      cancelled('rv2'),
      posted('rv2r', 'rv2'),
      cancelled('vx2'),
      posted('vx2r', 'vx2'),
    ]);
    expect(view.lines.map((l) => l.sourceCode)).toEqual(['RV-rv1', 'VX-vx1']);
    expect(view).toMatchObject({
      opening: '0.00',
      in: '1700.00',
      out: '455.55',
    });
    expect(s.closingBalance).toBe('1244.45'); // = expected of an open day
    expectBalanced(s, view);
  });

  it("an earlier day's entry reversed today: the reversal stays (a real movement of the day)", () => {
    // the original (+300 in on an earlier day) is in the opening
    const s = statement('300', [['old-r', JournalSource.PV, '0', '300']]);
    const view = custodyView(s, [posted('old-r', 'old')]);
    expect(view.lines).toHaveLength(1);
    expect(view).toMatchObject({
      opening: '300.00',
      in: '0.00',
      out: '300.00',
    });
    expect(s.closingBalance).toBe('0.00');
    expectBalanced(s, view);
  });

  it('an entry of the day whose reversal is on a later date: the original stays', () => {
    const s = statement('50', [['pv1', JournalSource.PV, '400', '0']]);
    const view = custodyView(s, [cancelled('pv1')]);
    expect(view.lines).toHaveLength(1);
    expect(view).toMatchObject({ opening: '50.00', in: '400.00', out: '0.00' });
    expectBalanced(s, view);
  });

  it('a same-day pair whose custody lines do NOT cancel out is shown (the balance must stay right)', () => {
    const s = statement('10', [
      ['si1', JournalSource.SI, '120', '0'],
      ['si1r', JournalSource.SI, '0', '100'],
    ]);
    const view = custodyView(s, [cancelled('si1'), posted('si1r', 'si1')]);
    expect(view.lines).toHaveLength(2);
    expect(view).toMatchObject({ in: '120.00', out: '100.00' });
    expectBalanced(s, view);
  });

  it('an entry with several custody lines: the pair is hidden by its net; live lines stay', () => {
    const s = statement('5', [
      ['m1', JournalSource.MANUAL, '80', '0'],
      ['m1', JournalSource.MANUAL, '0', '30'],
      ['live', JournalSource.RV, '12.34', '0'],
      ['m1r', JournalSource.MANUAL, '0', '80'],
      ['m1r', JournalSource.MANUAL, '30', '0'],
    ]);
    const view = custodyView(s, [
      cancelled('m1'),
      posted('live'),
      posted('m1r', 'm1'),
    ]);
    expect(view.lines.map((l) => l.sourceCode)).toEqual(['RV-live']);
    expect(view).toMatchObject({ in: '12.34', out: '0.00' });
    expectBalanced(s, view);
  });

  it('nothing cancelled: every line, in / out = the statement totals', () => {
    const s = statement('100', [
      ['a', JournalSource.PV, '500', '0'],
      ['b', JournalSource.SI, '250.5', '0'],
      ['c', JournalSource.RV, '0', '600'],
    ]);
    const view = custodyView(s, [posted('a'), posted('b'), posted('c')]);
    expect(view.lines).toHaveLength(3);
    expect([view.in, view.out]).toEqual([s.totalDebit, s.totalCredit]);
    expectBalanced(s, view);
  });
});
