import type { Prisma } from '../../generated/prisma/client.js';
import { NumberingService } from './numbering.service';

// Unit test of the document numbers (no DB): the LC prefix of Week 10 Task 1
// works like every other document type.
describe('NumberingService.next', () => {
  it('LC (مصاريف شراء): LC-2026-000001, then LC-2026-000002, by the year of the document date (UTC)', async () => {
    const counters = new Map<string, number>();
    const upsert = jest.fn(
      ({
        where,
      }: {
        where: { docType_year: { docType: string; year: number } };
      }) => {
        const key = `${where.docType_year.docType}-${where.docType_year.year}`;
        counters.set(key, (counters.get(key) ?? 0) + 1);
        return Promise.resolve({ lastNumber: counters.get(key) });
      },
    );
    const tx = {
      documentSequence: { upsert },
    } as unknown as Prisma.TransactionClient;
    const numbering = new NumberingService();
    const date = new Date('2026-12-07');
    expect(await numbering.next(tx, 'LC', date)).toBe('LC-2026-000001');
    expect(await numbering.next(tx, 'LC', date)).toBe('LC-2026-000002');
    expect(await numbering.next(tx, 'PI', date)).toBe('PI-2026-000001');
    expect(await numbering.next(tx, 'LC', new Date('2027-01-01'))).toBe(
      'LC-2027-000001',
    );
    expect(upsert).toHaveBeenCalledWith({
      where: { docType_year: { docType: 'LC', year: 2026 } },
      create: { docType: 'LC', year: 2026, lastNumber: 1 },
      update: { lastNumber: { increment: 1 } },
    });
  });
});
