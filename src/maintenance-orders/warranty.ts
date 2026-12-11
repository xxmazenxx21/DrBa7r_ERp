/**
 * The warranty of a maintenance order (Week 8 rule 5): worked out by the
 * server, never sent by the client. PURE.
 */

export interface Warranty {
  underWarranty: boolean; // في الضمان؟
  warrantyUntil: Date | null; // the LAST day of the warranty
}

const NONE: Warranty = { underWarranty: false, warrantyUntil: null };

/**
 * A @db.Date (UTC midnight) + n calendar months. A day the target month
 * doesn't have -> its last day: 2026-01-31 + 1 month = 2026-02-28.
 */
export function addMonths(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
}

/**
 *  - no sales invoice, or a product without warrantyMonths (null / 0)
 *      -> not under warranty, no date
 *  - else warrantyUntil = the invoice's date + warrantyMonths, and the order
 *    is under warranty when the device was received on or before that day.
 */
export function warrantyOf(
  receivedDate: Date,
  invoiceDate: Date | null,
  warrantyMonths: number | null,
): Warranty {
  if (!invoiceDate || !warrantyMonths || warrantyMonths <= 0) return NONE;
  const warrantyUntil = addMonths(invoiceDate, warrantyMonths);
  return { underWarranty: receivedDate <= warrantyUntil, warrantyUntil };
}
