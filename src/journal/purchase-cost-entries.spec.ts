import { Prisma } from '../../generated/prisma/client.js';
import type { DecimalInput } from '../utils/document/document-totals';
import {
  buildPurchaseCostEntry,
  PurchaseCostEntryData,
} from './purchase-cost-entries';

const D = (v: DecimalInput) => new Prisma.Decimal(v);

/** LC-2 of the story: 250 cash (acc-1101), posted after the sale of SI-10. */
const lc2 = (
  over: Partial<PurchaseCostEntryData> = {},
): PurchaseCostEntryData => ({
  id: 'lc2',
  code: 'LC-2026-000002',
  date: new Date('2026-12-07'),
  branchId: 'maadi',
  warehouseId: 'w-maadi',
  invoiceCode: 'PI-2026-000002',
  payeeName: 'الخزنة الرئيسية',
  cashAccountId: 'acc-1101',
  supplierId: null,
  totalAmount: D(250),
  movements: [{ totalCost: D(45) }, { totalCost: D('47.5') }],
  allocations: [{ cogsCost: D(15) }, { cogsCost: D('142.5') }],
  userId: 'u1',
  ...over,
});

/** LC-1 of the story: 150 on credit to السريع, posted before any sale. */
const lc1 = lc2({
  id: 'lc1',
  code: 'LC-2026-000001',
  payeeName: 'شركة السريع للشحن',
  cashAccountId: null,
  supplierId: 's-saree',
  totalAmount: D(150),
  movements: [{ totalCost: D(36) }, { totalCost: D(114) }],
  allocations: [{ cogsCost: D(0) }, { cogsCost: D(0) }],
});

/** [account, debit, credit, warehouseId, supplierId] of every line. */
const short = (e: ReturnType<typeof buildPurchaseCostEntry>) =>
  e.lines.map((l) => [
    l.account,
    D(l.debit ?? 0).toFixed(2),
    D(l.credit ?? 0).toFixed(2),
    l.warehouseId ?? null,
    l.supplierId ?? null,
  ]);

describe('buildPurchaseCostEntry (LC)', () => {
  it('LC-2 (cash, after a sale): 1104 Dr 92.50 (the movements) + 5101 Dr 157.50 (cogsCost) / 1101 Cr 250, difference 0', () => {
    const e = buildPurchaseCostEntry(lc2());
    expect(short(e)).toEqual([
      ['INVENTORY', '92.50', '0.00', 'w-maadi', null],
      ['COGS', '157.50', '0.00', null, null],
      ['acc-1101', '0.00', '250.00', null, null],
      ['INVENTORY_VARIANCE', '0.00', '0.00', null, null], // dropped by record()
    ]);
    expect([
      e.entryDate,
      e.sourceType,
      e.sourceId,
      e.sourceCode,
      e.branchId,
      e.description,
    ]).toEqual([
      new Date('2026-12-07'),
      'LC',
      'lc2',
      'LC-2026-000002',
      'maadi',
      'مصاريف شراء LC-2026-000002 - PI-2026-000002 - الخزنة الرئيسية',
    ]);
  });

  it('LC-1 (on credit, before any sale): 1104 Dr 150 / 2101 Cr 150 with supplierId; 5101 0 (dropped)', () => {
    const e = buildPurchaseCostEntry(lc1);
    expect(short(e)).toEqual([
      ['INVENTORY', '150.00', '0.00', 'w-maadi', null],
      ['COGS', '0.00', '0.00', null, null],
      ['SUPPLIERS', '0.00', '150.00', null, 's-saree'],
      ['INVENTORY_VARIANCE', '0.00', '0.00', null, null],
    ]);
    expect(e.description).toBe(
      'مصاريف شراء LC-2026-000001 - PI-2026-000002 - شركة السريع للشحن',
    );
  });

  it('everything already gone (no movement, all to 5101): 5101 Dr 250 / 1101 Cr 250', () => {
    const e = buildPurchaseCostEntry(
      lc2({
        movements: [],
        allocations: [{ cogsCost: D(60) }, { cogsCost: D(190) }],
      }),
    );
    expect(short(e).map((l) => l.slice(0, 3))).toEqual([
      ['INVENTORY', '0.00', '0.00'],
      ['COGS', '250.00', '0.00'],
      ['acc-1101', '0.00', '250.00'],
      ['INVENTORY_VARIANCE', '0.00', '0.00'],
    ]);
  });

  it('stored numbers that do not add up (never expected): the rest goes to 5102 so the entry still balances', () => {
    const e = buildPurchaseCostEntry(
      lc2({ movements: [{ totalCost: D(45) }, { totalCost: D('47.49') }] }),
    );
    expect(short(e).map((l) => l.slice(0, 3))).toEqual([
      ['INVENTORY', '92.49', '0.00'],
      ['COGS', '157.50', '0.00'],
      ['acc-1101', '0.00', '250.00'],
      ['INVENTORY_VARIANCE', '0.01', '0.00'],
    ]);
  });

  it('a null cogsCost counts as 0', () => {
    const e = buildPurchaseCostEntry({
      ...lc1,
      allocations: [{ cogsCost: null }],
    });
    expect(D(e.lines[1].debit ?? 0).toFixed(2)).toBe('0.00');
  });
});
