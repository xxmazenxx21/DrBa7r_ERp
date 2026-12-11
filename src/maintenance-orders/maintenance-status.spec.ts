import { MaintenanceStatus } from '../../generated/prisma/enums.js';
import { OPEN_STATUSES, SOURCES } from './maintenance-status';

describe('the status machine of a maintenance order', () => {
  it('exactly these moves are allowed, out of the 25 pairs', () => {
    const all = Object.values(MaintenanceStatus);
    const allowed = all.flatMap((from) =>
      all
        .filter((to) => SOURCES[to].includes(from))
        .map((to) => `${from} -> ${to}`),
    );
    expect(allowed.sort()).toEqual(
      [
        'RECEIVED -> IN_REPAIR',
        'IN_REPAIR -> READY',
        'READY -> IN_REPAIR', // العميل اشتكى تاني قبل ما يستلم
        'READY -> DELIVERED',
        'RECEIVED -> CANCELLED',
        'IN_REPAIR -> CANCELLED',
        'READY -> CANCELLED',
        'DELIVERED -> CANCELLED',
      ].sort(),
    );
  });

  it('open = not DELIVERED, not CANCELLED (edit, parts, the customer delete rule)', () => {
    expect([...OPEN_STATUSES].sort()).toEqual([
      'IN_REPAIR',
      'READY',
      'RECEIVED',
    ]);
  });
});
