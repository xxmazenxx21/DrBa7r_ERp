import { validateSync } from 'class-validator';
import { IsMonth, monthOf, monthText, nextMonth, toMonth } from './month';

class MonthDto {
  @IsMonth()
  month: unknown;
}
const isValid = (month: unknown) => {
  const dto = new MonthDto();
  dto.month = month;
  return validateSync(dto).length === 0;
};

describe('month helpers ("2026-11" <-> 2026-11-01)', () => {
  it('toMonth = the 1st, UTC midnight; monthText goes back', () => {
    expect(toMonth('2026-11')).toEqual(new Date('2026-11-01T00:00:00.000Z'));
    expect(monthText(toMonth('2026-11'))).toBe('2026-11');
  });

  it('nextMonth = the 1st of the next one, over the end of the year too', () => {
    expect(nextMonth(toMonth('2026-11'))).toEqual(toMonth('2026-12'));
    expect(nextMonth(toMonth('2026-12'))).toEqual(toMonth('2027-01'));
  });

  it('monthOf: any day -> the 1st of its month', () => {
    expect(monthOf(new Date('2026-11-05'))).toEqual(new Date('2026-11-01'));
    expect(monthOf(new Date('2026-12-31'))).toEqual(new Date('2026-12-01'));
  });

  it('IsMonth accepts YYYY-MM only', () => {
    expect(['2026-01', '2026-11', '2027-12'].map(isValid)).toEqual([
      true,
      true,
      true,
    ]);
    expect(
      [
        '2026-13',
        '2026-00',
        '2026-1',
        '2026-11-01',
        '11-2026',
        '',
        null,
        202611,
      ].map(isValid),
    ).toEqual(Array(8).fill(false));
  });
});
