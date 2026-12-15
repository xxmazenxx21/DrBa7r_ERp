import { Prisma } from '../../generated/prisma/client.js';
import type { DocumentStatus, ItemType } from '../../generated/prisma/enums.js';
import { stripCost } from '../utils/permissions/cost-fields.interceptor';
import {
  landedUnitCost,
  withLandedCost,
  type PostedCost,
} from './invoice-landed-cost';

const D = (v: string | number) => new Prisma.Decimal(v);

/** PI-2026-000002 of the story: paste 12 x 20, electric 2 x 380, + a service. */
const invoice = (status: DocumentStatus) => ({
  code: 'PI-2026-000002',
  status,
  lines: [
    { id: 'l1', itemType: 'STOCK' as ItemType, qty: 12, cost: 20 },
    { id: 'l2', itemType: 'STOCK' as ItemType, qty: 2, cost: 380 },
    { id: 'l3', itemType: 'SERVICE' as ItemType, qty: 1, cost: 0 },
  ].map((l) => ({
    id: l.id,
    baseQuantity: D(l.qty),
    stockUnitCost: D(status === 'DRAFT' ? 0 : l.cost),
    product: { itemType: l.itemType },
  })),
});

const cost = (total: number, l1: number, l2: number): PostedCost => ({
  totalAmount: D(total),
  allocations: [
    { purchaseInvoiceLineId: 'l1', landedCost: D(l1) },
    { purchaseInvoiceLineId: 'l2', landedCost: D(l2) },
  ],
});

/** [header, [line landedCost, line landedUnitCost] ...] as the client gets them. */
const shown = (answer: {
  landedCost: string;
  lines: { landedCost: string; landedUnitCost: Prisma.Decimal | null }[];
}) => [
  answer.landedCost,
  ...answer.lines.map((l) => [
    l.landedCost,
    l.landedUnitCost?.toString() ?? null,
  ]),
];

describe('landedUnitCost', () => {
  it.each([
    ['20', '60', '12', '25'], // the paste of the story
    ['380', '190', '2', '475'], // the electric brush
    ['20', '0', '12', '20'], // no costs: the purchase cost
    ['11.25', '10', '3', '14.5833'], // 4 decimals
    ['0', '0.01', '200', '0.0001'], // half up: 0.00005 -> 0.0001
  ])('%s + %s / %s = %s', (unit, landed, quantity, expected) => {
    expect(landedUnitCost(D(unit), D(landed), D(quantity)).toString()).toBe(
      expected,
    );
  });
});

describe('withLandedCost', () => {
  it('POSTED with one cost: the story (250 = 60 + 190 -> 25 / 475), the service 0.00 / null', () => {
    const answer = withLandedCost(invoice('POSTED'), [cost(250, 60, 190)]);
    expect(shown(answer)).toEqual([
      '250.00',
      ['60.00', '25'],
      ['190.00', '475'],
      ['0.00', null],
    ]);
    expect(answer.code).toBe('PI-2026-000002'); // the rest of the answer stays
  });

  it('two costs add up per line', () => {
    expect(
      shown(
        withLandedCost(invoice('POSTED'), [
          cost(150, 36, 114),
          cost(250, 60, 190),
        ]),
      ),
    ).toEqual(['400.00', ['96.00', '28'], ['304.00', '532'], ['0.00', null]]);
  });

  it.each(['POSTED', 'CANCELLED'] as const)(
    '%s without a cost: 0.00 and the purchase cost of the piece',
    (status) => {
      expect(shown(withLandedCost(invoice(status), []))).toEqual([
        '0.00',
        ['0.00', '20'],
        ['0.00', '380'],
        ['0.00', null],
      ]);
    },
  );

  it('DRAFT: 0.00 and null (stockUnitCost is not known before the post)', () => {
    expect(shown(withLandedCost(invoice('DRAFT'), []))).toEqual([
      '0.00',
      ['0.00', null],
      ['0.00', null],
      ['0.00', null],
    ]);
  });

  it('without cost.view: none of the 3 fields', () => {
    const seen = stripCost(
      withLandedCost(invoice('POSTED'), [cost(250, 60, 190)]),
    );
    expect(JSON.stringify(seen)).not.toMatch(/landed/);
  });
});
