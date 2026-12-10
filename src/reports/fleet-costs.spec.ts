import { Prisma } from '../../generated/prisma/client.js';
import { costPerKm, fillToFill, kmOf, per100Km } from './fleet-costs';

const d = (v: number | string) => new Prisma.Decimal(v);
const fill = (odometer: number, liters: number) => ({
  odometer,
  liters: d(liters),
});
const use = (...fills: ReturnType<typeof fill>[]) => {
  const r = fillToFill(fills);
  return r && [r.km, r.liters.toString()];
};

describe('fleet-costs (Week 7 Task 4)', () => {
  it('kmOf: highest - lowest reading, whatever their order', () => {
    expect(kmOf([50000, 50000, 50240])).toBe(240);
    expect(kmOf([50240, 50000])).toBe(240);
    expect(kmOf([50000, 50000])).toBe(0);
  });

  it('kmOf: fewer than 2 readings -> null', () => {
    expect(kmOf([])).toBeNull();
    expect(kmOf([50000])).toBeNull();
  });

  it('fill to fill: the first fill is only the start (the story: 30 L over 240 km)', () => {
    expect(use(fill(50000, 50), fill(50240, 30))).toEqual([240, '30']);
  });

  it('fill to fill: by odometer, not by the order they come in', () => {
    expect(use(fill(50240, 30), fill(50600, 40), fill(50000, 50))).toEqual([
      600,
      '70',
    ]);
  });

  it('fill to fill: fewer than 2 fills or no distance -> null', () => {
    expect(use()).toBeNull();
    expect(use(fill(50000, 50))).toBeNull();
    expect(use(fill(50000, 50), fill(50000, 10))).toBeNull();
  });

  it('per100Km: 30 L over 240 km -> 12.50; half-up; nothing -> null', () => {
    expect(per100Km({ km: 240, liters: d(30) })!.toFixed(2)).toBe('12.50');
    expect(per100Km({ km: 800, liters: d('0.04') })!.toFixed(2)).toBe('0.01');
    expect(per100Km(null)).toBeNull();
    expect(per100Km({ km: 0, liters: d(5) })).toBeNull();
  });

  it('costPerKm: 1490 over 240 km -> 6.21; no km / 0 km -> null', () => {
    expect(costPerKm(d(1490), 240)!.toFixed(2)).toBe('6.21');
    expect(costPerKm(d(1490), null)).toBeNull();
    expect(costPerKm(d(1490), 0)).toBeNull();
  });
});
