import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../guards/auth.guard';
import {
  assertHistoryId,
  assertQueryId,
  type BranchReader,
  margin,
  ReportPeriodDto,
  reportBranch,
  reportPeriod,
  spreadByWeight,
} from './report-query';

// Unit tests for the shared rules of the Week 6 reports (no DB, Task 1).
const D = (v: string | number) => new Prisma.Decimal(v);

const user = (over: Partial<AuthUser>): AuthUser => ({
  sub: 'u1',
  id: 'u1',
  username: 'u',
  branchId: null,
  roleId: 'r',
  roleName: 'r',
  isSuperAdmin: false,
  permissions: [],
  allBranches: false,
  canViewCost: false,
  ...over,
});

/** A fake prisma: the branches in `active` exist and are not deleted. */
const db = (...active: string[]): BranchReader & { calls: number } => {
  const fake = {
    calls: 0,
    branch: {
      findFirst: ({ where }: { where: { id: string } }) => {
        fake.calls++;
        return Promise.resolve(
          active.includes(where.id) ? { id: where.id } : null,
        );
      },
    },
  };
  return fake;
};

/** The error body of a rejected promise. */
async function errorOf(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as ForbiddenException | NotFoundException;
  }
  throw new Error('expected an error');
}

describe('reportBranch', () => {
  const admin = user({ isSuperAdmin: true, allBranches: true });
  const maadiUser = user({ branchId: 'maadi' });

  it('1. all-branches user without ?branchId -> null (the whole company)', async () => {
    const fake = db('maadi', 'nasr');
    await expect(reportBranch(fake, admin)).resolves.toBeNull();
    await expect(reportBranch(fake, admin, null)).resolves.toBeNull();
    expect(fake.calls).toBe(0);
  });

  it('2. all-branches user with ?branchId -> that branch', async () => {
    await expect(
      reportBranch(db('maadi', 'nasr'), admin, 'nasr'),
    ).resolves.toBe('nasr');
    const branchesAll = user({ branchId: 'maadi', allBranches: true }); // branches.all
    await expect(
      reportBranch(db('maadi', 'nasr'), branchesAll, 'nasr'),
    ).resolves.toBe('nasr');
  });

  it('3. scoped user without ?branchId or with his own -> his branch', async () => {
    await expect(reportBranch(db('maadi'), maadiUser)).resolves.toBe('maadi');
    await expect(reportBranch(db('maadi'), maadiUser, 'maadi')).resolves.toBe(
      'maadi',
    );
  });

  it('4. scoped user with another branch -> 403 FORBIDDEN field branchId, the Week 5 message', async () => {
    const fake = db('maadi', 'nasr');
    const e = await errorOf(reportBranch(fake, maadiUser, 'nasr'));
    expect(e).toBeInstanceOf(ForbiddenException);
    expect(e.getResponse()).toMatchObject({
      statusCode: 403,
      message: 'You can only work on your own branch',
      code: 'FORBIDDEN',
      field: 'branchId',
    });
    // even a branch that doesn't exist: 403 first, nothing read
    await expect(reportBranch(fake, maadiUser, 'nope')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(fake.calls).toBe(0);
  });

  it('a ?branchId that does not exist or is deleted -> 404 NOT_FOUND (like the ledger)', async () => {
    const e = await errorOf(reportBranch(db('maadi'), admin, 'deleted-branch'));
    expect(e).toBeInstanceOf(NotFoundException);
    expect(e.getStatus()).toBe(404);
    expect(e.message).toBe('Branch with id deleted-branch not found');
  });

  it('a scoped user with no branch -> 403 "Your user is not linked to a branch"', async () => {
    const e = await errorOf(
      reportBranch(db('maadi'), user({ branchId: null })),
    );
    expect(e.getResponse()).toMatchObject({
      message: 'Your user is not linked to a branch',
      code: 'FORBIDDEN',
      field: 'branchId',
    });
  });
});

describe('spreadByWeight', () => {
  const str = (parts: Prisma.Decimal[]) => parts.map((p) => p.toFixed(2));
  const sum = (parts: Prisma.Decimal[]) =>
    parts.reduce((a, p) => a.plus(p), D(0));

  it('855 over 600 / 300 -> 570.00 / 285.00 (the toothpaste and the brush)', () => {
    expect(str(spreadByWeight(D(855), [D(600), D(300)]))).toEqual([
      '570.00',
      '285.00',
    ]);
  });

  it('the last line takes the rounding remainder: 100 over 1 / 1 / 1 -> 33.33 / 33.33 / 33.34', () => {
    const parts = spreadByWeight(D(100), [D(1), D(1), D(1)]);
    expect(str(parts)).toEqual(['33.33', '33.33', '33.34']);
    expect(sum(parts).toFixed(2)).toBe('100.00');
  });

  it('sum of weights 0 -> everything on the last line', () => {
    expect(str(spreadByWeight(D(18), [D(0), D(0), D(0)]))).toEqual([
      '0.00',
      '0.00',
      '18.00',
    ]);
  });

  it('one weight -> the whole total; no weights -> []', () => {
    expect(str(spreadByWeight(D('12.34'), [D(5)]))).toEqual(['12.34']);
    expect(spreadByWeight(D(5), [])).toEqual([]);
  });

  it('random cases always add up to the total exactly', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let n = 0; n < 500; n++) {
      const total = D(Math.floor(rnd() * 10_000_000)).div(100); // 0 .. 99,999.99
      const weights = Array.from({ length: 1 + Math.floor(rnd() * 8) }, () =>
        D(Math.floor(rnd() * 1_000_000)).div(10_000),
      );
      const parts = spreadByWeight(total, weights);
      expect(parts).toHaveLength(weights.length);
      expect(sum(parts).equals(total)).toBe(true);
    }
  });
});

describe('margin', () => {
  it('profit / sales x 100 with 2 decimals, as a string', () => {
    expect(margin(D('85.64'), D('342.00'))).toBe('25.04');
    expect(margin(D(1), D(3))).toBe('33.33');
    expect(margin(D(2), D(3))).toBe('66.67'); // half-up
    expect(margin(D(-50), D(200))).toBe('-25.00'); // sold below cost
  });

  it('"0.00" when sales is 0', () => {
    expect(margin(D(0), D(0))).toBe('0.00');
    expect(margin(D(10), D(0))).toBe('0.00');
  });
});

describe('ReportPeriodDto', () => {
  const errors = (query: Record<string, unknown>) =>
    validateSync(plainToInstance(ReportPeriodDto, query), {
      whitelist: true,
      forbidNonWhitelisted: true,
    }).map((e) => e.property);

  it('both dates are optional; YYYY-MM-DD is accepted', () => {
    expect(errors({})).toEqual([]);
    expect(errors({ dateFrom: '2026-11-30', dateTo: '2026-12-01' })).toEqual(
      [],
    );
  });

  it('another format or a date that does not exist -> invalid', () => {
    expect(errors({ dateFrom: '30-11-2026' })).toEqual(['dateFrom']);
    expect(errors({ dateTo: '2026-11-30T10:00:00Z' })).toEqual(['dateTo']);
    expect(errors({ dateTo: '2026-02-30' })).toEqual(['dateTo']);
    expect(errors({ dateFrom: 'yesterday' })).toEqual(['dateFrom']);
  });

  it('an unknown query key -> invalid (whitelist)', () => {
    expect(errors({ branch: 'x' })).toEqual(['branch']);
  });

  it('dateFrom after dateTo -> 400 BAD_REQUEST field dateTo "dateTo must be on or after dateFrom"', () => {
    let body: unknown;
    try {
      reportPeriod({ dateFrom: '2026-12-02', dateTo: '2026-12-01' });
    } catch (e) {
      body = (e as ForbiddenException).getResponse();
    }
    expect(body).toEqual({
      statusCode: 400,
      message: 'dateTo must be on or after dateFrom',
      error: 'Bad Request',
      code: 'BAD_REQUEST',
      field: 'dateTo',
    });
  });

  it('reportPeriod: same day OK, open ends are null', () => {
    expect(
      reportPeriod({ dateFrom: '2026-11-30', dateTo: '2026-11-30' }),
    ).toEqual({
      dateFrom: new Date('2026-11-30'),
      dateTo: new Date('2026-11-30'),
    });
    expect(reportPeriod({})).toEqual({ dateFrom: null, dateTo: null });
    expect(reportPeriod({ dateTo: '2026-12-01' })).toEqual({
      dateFrom: null,
      dateTo: new Date('2026-12-01'),
    });
  });
});

describe('query ids (Task 4 fix): assertQueryId (active only) and assertHistoryId (deleted rows too)', () => {
  // a fake model: "live" is active, "gone" is soft-deleted
  const rows = [
    { id: 'live', deletedAt: null },
    { id: 'gone', deletedAt: new Date('2026-12-02') },
  ];
  const model = {
    findFirst: ({ where }: { where: { id: string; deletedAt?: null } }) =>
      Promise.resolve(
        rows.find(
          (r) =>
            r.id === where.id &&
            (!('deletedAt' in where) || r.deletedAt === null),
        ) ?? null,
      ),
  };

  it('assertQueryId (warehouseId): a deleted row -> 404, like a missing one', async () => {
    await expect(assertQueryId(model, 'Warehouse', 'live')).resolves.toBe(
      undefined,
    );
    await expect(assertQueryId(model, 'Warehouse', 'gone')).rejects.toThrow(
      'Warehouse with id gone not found',
    );
  });

  it('assertHistoryId (userId, customerId ...): a deleted row is accepted (its history); an id that never existed -> 404', async () => {
    await expect(assertHistoryId(model, 'User', 'gone')).resolves.toBe(
      undefined,
    );
    const e = await errorOf(assertHistoryId(model, 'User', 'never'));
    expect(e).toBeInstanceOf(NotFoundException);
    expect(e.message).toBe('User with id never not found');
    await expect(assertHistoryId(model, 'User', undefined)).resolves.toBe(
      undefined,
    );
  });
});
