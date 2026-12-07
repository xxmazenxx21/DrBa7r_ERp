/**
 * The clock of the system (Week 6 Task 2, decision 16, rule 6).
 *
 * "Today" for business dates (the date of a manual stock adjustment / an
 * opening entry, a quotation's isExpired, the default year of a document
 * number) comes from now(), never from `new Date()` directly. Timestamps
 * (createdAt, deletedAt, postedDate, ...) stay real time.
 *
 * In the e2e tests ONLY (NODE_ENV=test) the environment variable
 * APP_FIXED_NOW fixes the clock, e.g. "2026-12-07T10:00:00+02:00", so the
 * big tests give the same numbers on any day (a run in 2027 would otherwise
 * number the opening entry of W2-4 JE-2027-000001 instead of JE-2026-000001).
 */

/** Now. In tests only (NODE_ENV=test) APP_FIXED_NOW fixes it, e.g. "2026-12-07T10:00:00+02:00". */
export function now(): Date {
  const fixed = process.env.APP_FIXED_NOW;
  return fixed && process.env.NODE_ENV === 'test'
    ? new Date(fixed)
    : new Date();
}

/**
 * Called first thing in bootstrap (main.ts): APP_FIXED_NOW outside the tests
 * -> throw, so the API refuses to start instead of silently ignoring it.
 */
export function assertRealClock(): void {
  const fixed = process.env.APP_FIXED_NOW;
  if (fixed && process.env.NODE_ENV !== 'test') {
    throw new Error(
      `APP_FIXED_NOW is set (${fixed}) but NODE_ENV is "${process.env.NODE_ENV ?? ''}", not "test": ` +
        'the fixed clock is only for the e2e tests. Remove APP_FIXED_NOW from the environment / .env and start again.',
    );
  }
}
