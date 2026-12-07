import { applyDecorators, NotFoundException } from '@nestjs/common';
import { IsDateString, IsOptional, Matches } from 'class-validator';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../guards/auth.guard';
import { m2 } from '../journal/document-entries';
import { money } from '../journal/balances';
import { assertNotBefore, toDate } from '../utils/document/document-lines';
import {
  assertBranchInScope,
  scopeBranch,
} from '../utils/permissions/branch-scope';

/**
 * The shared rules of every Week 6 report (Task 1). Pure helpers, no routes.
 *   ReportPeriodDto + reportPeriod()  ?dateFrom&dateTo (YYYY-MM-DD, inclusive)
 *   reportBranch()                    the branch a report is about (branch scope)
 *   spreadByWeight()                  a header amount spread over the lines
 *   margin()                          profit / sales x 100 as a string
 */

type Decimal = Prisma.Decimal;
const ZERO = new Prisma.Decimal(0);
const HUNDRED = new Prisma.Decimal(100);

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A report date in the query: YYYY-MM-DD and a real day ("2026-11-31" ->
 * 400 VALIDATION_FAILED). Used by ReportPeriodDto and ?date of the daily
 * report.
 */
export function IsReportDate(name: string) {
  return applyDecorators(
    Matches(YMD, { message: `${name} must be a date YYYY-MM-DD` }),
    IsDateString({ strict: true }),
  );
}

/**
 * ?dateFrom&dateTo of a report: both optional, YYYY-MM-DD, inclusive, on the
 * DOCUMENT date (rule 3). No dates = from the first day to the last thing
 * there is. dateFrom after dateTo -> 400 (reportPeriod(), the class can't
 * give BAD_REQUEST: class-validator errors are VALIDATION_FAILED).
 * The query DTO of each report extends this class.
 */
export class ReportPeriodDto {
  @IsOptional()
  @IsReportDate('dateFrom')
  dateFrom?: string;

  @IsOptional()
  @IsReportDate('dateTo')
  dateTo?: string;
}

/** The period as @db.Date values (null = open end). */
export interface ReportPeriod {
  dateFrom: Date | null;
  dateTo: Date | null;
}

/**
 * Checks and converts ?dateFrom&dateTo. dateFrom after dateTo -> 400
 * BAD_REQUEST field dateTo "dateTo must be on or after dateFrom" (the same
 * message as the documents' date rule, via assertNotBefore). Same day = OK.
 */
export function reportPeriod(query: ReportPeriodDto): ReportPeriod {
  const dateFrom = query.dateFrom ? toDate(query.dateFrom) : null;
  const dateTo = query.dateTo ? toDate(query.dateTo) : null;
  if (dateFrom && dateTo)
    assertNotBefore(dateTo, dateFrom, 'dateTo', 'dateFrom');
  return { dateFrom, dateTo };
}

/** The part of prisma / a tx reportBranch uses. */
export interface BranchReader {
  branch: {
    findFirst(args: {
      where: { id: string; deletedAt: null };
      select: { id: true };
    }): PromiseLike<{ id: string } | null>;
  };
}

/**
 * The branch a branch-scoped report is about (rule 2: every scoped report
 * goes through here). null = the whole company.
 *  - all-branches user (super admin / branches.all): ?branchId or null.
 *  - scoped user: no ?branchId or his own -> his branch; another branch ->
 *    403 FORBIDDEN field branchId "You can only work on your own branch"
 *    (Week 5's assertBranchInScope, same text); no branch on his user -> 403
 *    "Your user is not linked to a branch" (scopeBranch).
 *  - a ?branchId that doesn't exist or is deleted -> 404 NOT_FOUND "Branch
 *    with id X not found", like GET /accounts/:id/ledger?branchId (owner
 *    decision: an id in the QUERY answers 404, not 400). A scoped user's
 *    other branch gets the 403 first, so he learns nothing about it.
 */
export async function reportBranch(
  db: BranchReader,
  user: AuthUser,
  branchId?: string | null,
): Promise<string | null> {
  if (!branchId) return scopeBranch(user);
  assertBranchInScope(user, branchId);
  const branch = await db.branch.findFirst({
    where: { id: branchId, deletedAt: null },
    select: { id: true },
  });
  if (!branch)
    throw new NotFoundException(`Branch with id ${branchId} not found`);
  return branchId;
}

/** The part of a Prisma model delegate assertQueryId uses (a soft-delete model). */
export interface SoftDeleteReader {
  findFirst(args: {
    where: { id: string; deletedAt: null };
    select: { id: true };
  }): PromiseLike<{ id: string } | null>;
}

/**
 * An id in a report's QUERY that must be an ACTIVE row (warehouseId; the
 * branch goes through reportBranch()): missing or deleted -> 404 NOT_FOUND
 * "<Entity> with id X not found" (owner decision of Task 1, like ?branchId
 * of the ledger). A warehouse / branch with data can't be deleted. The
 * filters on the past (userId, customerId ...) use assertHistoryId instead.
 * Nothing to check when the id isn't sent.
 */
export async function assertQueryId(
  model: SoftDeleteReader,
  entity: string,
  id?: string | null,
): Promise<void> {
  if (!id) return;
  const row = await model.findFirst({
    where: { id, deletedAt: null },
    select: { id: true },
  });
  if (!row) throw new NotFoundException(`${entity} with id ${id} not found`);
}

/** The part of a Prisma model delegate assertHistoryId uses (deleted rows too). */
export interface AnyRowReader {
  findFirst(args: {
    where: { id: string };
    select: { id: true };
  }): PromiseLike<{ id: string } | null>;
}

/**
 * An id in a report's QUERY that filters the PAST (userId, customerId,
 * supplierId, productId, categoryId): a report looks back, so a row deleted
 * later is accepted and its history is shown (Task 4 fix, owner decision).
 * Only an id that NEVER existed -> 404 NOT_FOUND "<Entity> with id X not
 * found". (branchId / warehouseId stay active-only: reportBranch() /
 * assertQueryId.) Nothing to check when the id isn't sent.
 */
export async function assertHistoryId(
  model: AnyRowReader,
  entity: string,
  id?: string | null,
): Promise<void> {
  if (!id) return;
  const row = await model.findFirst({ where: { id }, select: { id: true } });
  if (!row) throw new NotFoundException(`${entity} with id ${id} not found`);
}

/**
 * Spreads `total` over lines in proportion to `weights` (decision 6: the
 * invoice discount spread over its lines by lineTotal): every line gets
 * m2(total x w / sum), the LAST line gets the remainder, so the parts always
 * add up to `total` exactly. Sum of weights 0 -> everything on the last line.
 * No weights -> [].
 * e.g. 855 over 600 / 300 -> 570.00 / 285.00.
 */
export function spreadByWeight(total: Decimal, weights: Decimal[]): Decimal[] {
  if (weights.length === 0) return [];
  const sum = weights.reduce((a, w) => a.plus(w), ZERO);
  const parts: Decimal[] = [];
  let given = ZERO;
  for (let i = 0; i < weights.length - 1; i++) {
    const part = sum.isZero() ? ZERO : m2(total.times(weights[i]).div(sum));
    parts.push(part);
    given = given.plus(part);
  }
  parts.push(total.minus(given));
  return parts;
}

/**
 * The profit margin % (نسبة الربح) as a string with 2 decimals:
 * m2(profit / sales x 100); "0.00" when sales is 0.
 * (A cost value: its response key is grossMargin, in COST_FIELDS.)
 */
export function margin(profit: Decimal, sales: Decimal): string {
  if (sales.isZero()) return money(ZERO);
  return money(m2(profit.div(sales).times(HUNDRED)));
}
