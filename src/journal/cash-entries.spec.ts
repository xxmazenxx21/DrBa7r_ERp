import { Prisma } from '../../generated/prisma/client.js';
import { buildCashTransferEntry, CashTransferEntryData } from './cash-entries';

const D = (v: number | string) => new Prisma.Decimal(v);

const transfer = (
  over: Partial<CashTransferEntryData> = {},
): CashTransferEntryData => ({
  id: 'ct1',
  code: 'CT-2026-000002',
  date: new Date('2026-12-07'),
  branchId: 'maadi',
  fromAccountId: 'acc-bank',
  fromName: 'بنك مصر',
  toAccountId: 'acc-1101',
  toName: 'الخزنة الرئيسية',
  amount: D(500),
  feeAmount: D(0),
  userId: 'u1',
  ...over,
});

/** [account, debit, credit] of every line, as plain strings. */
const short = (e: ReturnType<typeof buildCashTransferEntry>) =>
  e.lines.map((l) => [
    l.account,
    l.debit ? new Prisma.Decimal(l.debit).toFixed(2) : null,
    l.credit ? new Prisma.Decimal(l.credit).toFixed(2) : null,
  ]);

describe('buildCashTransferEntry (CT)', () => {
  it('no fee: to debit / from credit, 2 lines', () => {
    expect(short(buildCashTransferEntry(transfer()))).toEqual([
      ['acc-1101', '500.00', null],
      ['acc-bank', null, '500.00'],
    ]);
  });

  it('a fee of 5: to 500 + 5207 5 debit / from 505 credit (the from account pays it)', () => {
    expect(
      short(buildCashTransferEntry(transfer({ feeAmount: D(5) }))),
    ).toEqual([
      ['acc-1101', '500.00', null],
      ['BANK_CHARGES', '5.00', null],
      ['acc-bank', null, '505.00'],
    ]);
  });

  it('cents stay exact: 0.10 + 0.20 = 0.30', () => {
    const e = buildCashTransferEntry(
      transfer({ amount: D('0.10'), feeAmount: D('0.20') }),
    );
    expect(short(e)[2]).toEqual(['acc-bank', null, '0.30']);
  });

  it('the header: CT source, the transfer date and branch, the Arabic description on every line', () => {
    const e = buildCashTransferEntry(transfer({ feeAmount: D(5) }));
    const text = 'تحويل نقدية CT-2026-000002 من بنك مصر إلى الخزنة الرئيسية';
    expect(e).toMatchObject({
      entryDate: new Date('2026-12-07'),
      description: text,
      sourceType: 'CT',
      sourceId: 'ct1',
      sourceCode: 'CT-2026-000002',
      branchId: 'maadi',
      userId: 'u1',
    });
    expect(e.lines.map((l) => l.description)).toEqual([text, text, text]);
  });

  it('two names of 150 characters: the line text is cut at 250 (its column)', () => {
    const e = buildCashTransferEntry(
      transfer({ fromName: 'ا'.repeat(150), toName: 'ب'.repeat(150) }),
    );
    expect(e.description.length).toBeLessThanOrEqual(500);
    for (const l of e.lines) expect(l.description).toHaveLength(250);
  });
});
