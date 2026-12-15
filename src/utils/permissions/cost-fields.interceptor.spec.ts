import { CallHandler, ExecutionContext, StreamableFile } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { Prisma } from '../../../generated/prisma/client.js';
import type { AuthUser } from '../../guards/auth.guard';
import {
  COST_FIELDS,
  CostFieldsInterceptor,
  stripCost,
} from './cost-fields.interceptor';

// Unit tests for the cost interceptor (no DB, Week 5 Task 5).
describe('stripCost', () => {
  // 10 keys before Week 10 Task 1 (the 4 landed-cost keys were added then, decision 11)
  it('has the 14 cost keys (8 of Week 5 + stockValue and grossMargin of Week 6 + landedCost, landedUnitCost, stockCost and cogsCost of Week 10)', () => {
    expect([...COST_FIELDS].sort()).toEqual(
      [
        'avgCost',
        'avgCostAfter',
        'costPrice',
        'grossMargin',
        'grossProfit',
        'lineCost',
        'stockUnitCost',
        'stockValue',
        'totalCost',
        'unitCost',
        'landedCost',
        'landedUnitCost',
        'stockCost',
        'cogsCost',
      ].sort(),
    );
  });

  it('removes the Week 6 keys stockValue and grossMargin and keeps the sales numbers', () => {
    const body = {
      message: 'ok',
      data: {
        rows: [
          { name: 'فرشة', quantity: '73', stockValue: '779.77' },
          { userId: 'u1', netSales: '1368.00', grossMargin: '25.04' },
        ],
        totals: {
          stockValue: '2966.13',
          grossMargin: '25.04',
          sales: '1710.00',
        },
      },
    };
    expect(stripCost(body)).toEqual({
      message: 'ok',
      data: {
        rows: [
          { name: 'فرشة', quantity: '73' },
          { userId: 'u1', netSales: '1368.00' },
        ],
        totals: { sales: '1710.00' },
      },
    });
  });

  it('removes a nested cost key and keeps the rest (lineCost gone, unitPrice kept)', () => {
    const body = {
      message: 'ok',
      data: { items: [{ lines: [{ lineCost: '512.73', unitPrice: '195' }] }] },
    };
    const out = stripCost(body);
    expect(out).toEqual({
      message: 'ok',
      data: { items: [{ lines: [{ unitPrice: '195' }] }] },
    });
    expect('lineCost' in out.data.items[0].lines[0]).toBe(false); // dropped, not null
  });

  it('removes every one of the 10 keys at any depth, in objects and arrays', () => {
    const costs = Object.fromEntries([...COST_FIELDS].map((k) => [k, '1']));
    const out = stripCost({
      ...costs,
      keep: 1,
      child: { ...costs, keep: 2, list: [{ ...costs, keep: 3 }, [costs]] },
    });
    expect(out).toEqual({
      keep: 1,
      child: { keep: 2, list: [{ keep: 3 }, [{}]] },
    });
  });

  it('keeps Prisma.Decimal and Date values unchanged (same instance)', () => {
    const price = new Prisma.Decimal('10.6818');
    const date = new Date('2026-11-15T00:00:00.000Z');
    const body = {
      data: { unitPrice: price, invoiceDate: date, totalCost: price },
    };
    const out = stripCost(body);
    expect(out.data.unitPrice).toBe(price);
    expect(out.data.invoiceDate).toBe(date);
    expect(out.data.unitPrice.toString()).toBe('10.6818');
    expect(out.data.invoiceDate.toISOString()).toBe('2026-11-15T00:00:00.000Z');
    expect('totalCost' in out.data).toBe(false);
  });

  it('does not walk into class instances (Buffer, StreamableFile, a class)', () => {
    class Report {
      totalCost = '1';
    }
    const buffer = Buffer.from('x');
    const file = new StreamableFile(buffer);
    const report = new Report();
    expect(stripCost(file)).toBe(file);
    const out = stripCost({ buffer, file, report });
    expect(out.buffer).toBe(buffer);
    expect(out.file).toBe(file);
    expect(out.report).toBe(report);
    expect(out.report.totalCost).toBe('1');
  });

  it('returns a copy: the input object is not mutated', () => {
    const line = { lineCost: '512.73', unitPrice: '195' };
    const body = {
      message: 'ok',
      data: { lines: [line], grossProfit: '171.27' },
    };
    const before = JSON.stringify(body);
    const out = stripCost(body);
    expect(JSON.stringify(body)).toBe(before);
    expect(body.data.lines[0]).toBe(line);
    expect(line.lineCost).toBe('512.73');
    expect(out).not.toBe(body);
    expect(out.data).not.toBe(body.data);
    expect(out.data.lines[0]).not.toBe(line);
  });

  it('leaves primitives, null and undefined as they are', () => {
    expect(stripCost(null)).toBeNull();
    expect(stripCost(undefined)).toBeUndefined();
    expect(stripCost('totalCost')).toBe('totalCost');
    expect(stripCost(5)).toBe(5);
    expect(stripCost({ data: null })).toEqual({ data: null });
  });

  it('handles objects without a prototype as plain objects', () => {
    const obj = Object.assign(Object.create(null) as object, {
      costPrice: '1',
      quantity: '2',
    });
    expect(stripCost(obj)).toEqual({ quantity: '2' });
  });
});

describe('CostFieldsInterceptor', () => {
  const body = {
    message: 'ok',
    data: { costPrice: '10.6818', quantity: '97' },
  };

  const run = (user: Partial<AuthUser> | undefined): Promise<unknown> => {
    const ctx = {
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as unknown as ExecutionContext;
    const next: CallHandler<typeof body> = { handle: () => of(body) };
    return lastValueFrom<unknown>(
      new CostFieldsInterceptor().intercept(ctx, next),
    );
  };

  it('no user (public route): untouched', async () => {
    expect(await run(undefined)).toBe(body);
  });

  it('canViewCost (super admin or cost.view): untouched', async () => {
    expect(await run({ canViewCost: true })).toBe(body);
  });

  it('without cost.view: the cost keys are removed', async () => {
    expect(await run({ canViewCost: false })).toEqual({
      message: 'ok',
      data: { quantity: '97' },
    });
    expect(body.data.costPrice).toBe('10.6818'); // input not mutated
  });
});
