import { Matches } from 'class-validator';

/**
 * A month (الشهر, Week 11): "2026-11" in the API, the 1st of the month in a
 * @db.Date column (2026-11-01).
 */

/** The field is a month text "YYYY-MM"; anything else -> 400 VALIDATION_FAILED. */
export const IsMonth = (): PropertyDecorator =>
  Matches(/^[12]\d{3}-(0[1-9]|1[0-2])$/, {
    message: '$property must be a month like "2026-11" (YYYY-MM)',
  });

/** "2026-11" -> 2026-11-01 as a @db.Date (UTC midnight). */
export const toMonth = (value: string): Date => new Date(`${value}-01`);

/** The month of a date: 2026-11-05 -> 2026-11-01. */
export const monthOf = (date: Date): Date => toMonth(monthText(date));

/** 2026-11-01 -> "2026-11" (the API form). */
export const monthText = (date: Date): string => date.toISOString().slice(0, 7);

/** The 1st of the next month: 2026-11-01 -> 2026-12-01 (the exclusive end of a month). */
export const nextMonth = (month: Date): Date =>
  new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1));
