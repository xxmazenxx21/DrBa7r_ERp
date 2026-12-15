import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { map } from 'rxjs';
import type { AuthRequest } from '../../guards/auth.guard';

/**
 * The cost keys (Week 5 Task 5, decision 8): removed from every response of a
 * user without "cost.view". A new cost key in any later week goes HERE (rule 5:
 * no service strips the cost by itself).
 *   costPrice                          stock balances (product-inventory, GET /products/:id)
 *   unitCost, totalCost,               stock movements + item card, transfer / count lines,
 *   avgCostAfter, avgCost              transfer header, purchase invoice / return lines
 *   stockUnitCost, lineCost            sales / purchase invoice lines, sales return lines
 *   grossProfit                        GET /sales-invoices/:id
 *   stockValue                         (Week 6 Task 1) the stock value (قيمة المخزون) of the
 *                                      reports; also GET /accounts/integrity INVENTORY_VALUE
 *   grossMargin                        (Week 6 Task 1) the profit margin % (نسبة الربح) of the reports
 *   landedCost, stockCost, cogsCost    (Week 10 Task 1) a purchase cost's share of an invoice line,
 *                                      its part on the stock (1104) and on 5101 (مصاريف الشراء)
 *   landedUnitCost                     (Week 10) the cost of one piece of a purchase invoice line
 *                                      with its share of the purchase costs (التكلفة الواصلة)
 * Never use one of these names for a value that is not a cost (it would vanish).
 */
export const COST_FIELDS: ReadonlySet<string> = new Set([
  'costPrice',
  'unitCost',
  'totalCost',
  'avgCostAfter',
  'avgCost',
  'stockUnitCost',
  'lineCost',
  'grossProfit',
  'stockValue',
  'grossMargin',
  // Week 10 Task 1 (decision 11)
  'landedCost',
  'landedUnitCost',
  'stockCost',
  'cogsCost',
]);

/** `{}` / `Object.create(null)` only: a class instance (Decimal, Date, Buffer, StreamableFile …) is not. */
function isPlainObject(value: object): value is Record<string, unknown> {
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * A COPY of `value` without the COST_FIELDS keys, at any depth. Walks plain
 * objects and arrays only; a Prisma Decimal, a Date, a Buffer, a
 * StreamableFile and any other class instance is returned as is (same
 * reference). The key is dropped, not set to null. Never mutates the input.
 */
export function stripCost<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item: unknown) => stripCost(item)) as T;
  }
  if (!isPlainObject(value)) return value;
  const copy: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (COST_FIELDS.has(key)) continue;
    copy[key] = stripCost(item);
  }
  return copy as T;
}

/**
 * Global (APP_INTERCEPTOR in AppModule), so it runs after the guards and sees
 * request.user. No user (the public logins) or canViewCost (super admin or
 * "cost.view") → the response is untouched; else the cost keys are removed.
 * Only the response: request bodies are never touched (the DTO whitelist
 * still rejects a cost sent by the client).
 */
@Injectable()
export class CostFieldsInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler) {
    const user = ctx.switchToHttp().getRequest<AuthRequest>().user;
    if (!user || user.canViewCost) return next.handle();
    return next.handle().pipe(map((body: unknown) => stripCost(body)));
  }
}
