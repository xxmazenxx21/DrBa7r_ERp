import { addMonths, warrantyOf } from './warranty';

const day = (s: string) => new Date(s); // "2026-12-07" = a @db.Date (UTC midnight)
const ymd = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

describe('addMonths', () => {
  it.each([
    ['2026-12-07', 12, '2027-12-07'], // W8-8
    ['2026-12-07', 1, '2027-01-07'], // over the year
    ['2026-01-31', 1, '2026-02-28'], // a day the month doesn't have
    ['2028-01-31', 1, '2028-02-29'], // ... in a leap year
    ['2026-03-31', 1, '2026-04-30'],
    ['2026-08-31', 6, '2027-02-28'],
    ['2028-02-29', 12, '2029-02-28'],
    ['2028-02-29', 48, '2032-02-29'],
    ['2026-02-28', 1, '2026-03-28'], // the 28th stays the 28th
    ['2026-12-31', 2, '2027-02-28'],
    ['2026-12-07', 120, '2036-12-07'],
    ['2026-12-07', 0, '2026-12-07'],
  ])('%s + %i months = %s', (from, months, to) => {
    expect(ymd(addMonths(day(from), months))).toBe(to);
  });
});

describe('warrantyOf', () => {
  const of = (
    received: string,
    invoice: string | null,
    months: number | null,
  ) => {
    const w = warrantyOf(day(received), invoice ? day(invoice) : null, months);
    return [w.underWarranty, ymd(w.warrantyUntil)];
  };

  it('no invoice, or a product without warrantyMonths (null / 0) -> none, no date', () => {
    expect(of('2026-12-07', null, 12)).toEqual([false, null]);
    expect(of('2026-12-07', '2026-12-07', null)).toEqual([false, null]);
    expect(of('2026-12-07', '2026-12-07', 0)).toEqual([false, null]);
  });

  it('up to and INCLUDING the last day; the day after it is out (the date stays)', () => {
    expect(of('2026-12-07', '2026-12-07', 12)).toEqual([true, '2027-12-07']);
    expect(of('2027-12-07', '2026-12-07', 12)).toEqual([true, '2027-12-07']);
    expect(of('2027-12-08', '2026-12-07', 12)).toEqual([false, '2027-12-07']);
  });

  it('sold on the 31st with 1 month: covered to the end of February', () => {
    expect(of('2026-02-28', '2026-01-31', 1)).toEqual([true, '2026-02-28']);
    expect(of('2026-03-01', '2026-01-31', 1)).toEqual([false, '2026-02-28']);
  });
});
