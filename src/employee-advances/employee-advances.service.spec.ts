import { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../guards/auth.guard';
import { EmployeeAdvancesService } from './employee-advances.service';

/**
 * What the big test can't reach before the payroll (Week 11 Prompt 2): an
 * advance with installments in POSTED payrolls. The rest (the refusals, the
 * entry, the balance) is W11-2 of test/e2e/steps/week11.ts.
 */
const D = (v: number) => new Prisma.Decimal(v);
const user = { sub: 'u1', allBranches: true } as unknown as AuthUser;

const row = {
  id: 'ea1',
  code: 'EA-2026-000001',
  status: 'POSTED',
  branchId: 'maadi',
  employeeId: 'ahmed',
  amount: D(1500),
  installmentAmount: D(500),
  startMonth: new Date('2026-11-01'),
};

/** The service on a fake db where `payrolls` POSTED payrolls took 500 each. */
function setup(payrolls: number) {
  const deductionWhere: unknown[] = [];
  const db = {
    employeeAdvance: {
      findFirst: jest.fn().mockResolvedValue(row),
      findUniqueOrThrow: jest.fn().mockResolvedValue(row),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    payrollAdvanceDeduction: {
      count: jest.fn((args: { where: unknown }) => {
        deductionWhere.push(args.where);
        return Promise.resolve(payrolls);
      }),
      groupBy: jest.fn((args: { where: unknown }) => {
        deductionWhere.push(args.where);
        return Promise.resolve(
          payrolls
            ? [{ advanceId: 'ea1', _sum: { amount: D(500 * payrolls) } }]
            : [],
        );
      }),
    },
    journalEntry: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: 'je', code: 'JE-46', sourceId: 'ea1' }]),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  const prisma = {
    ...db,
    $transaction: (run: (tx: typeof db) => Promise<unknown>) => run(db),
  };
  const journal = { reverseDocument: jest.fn().mockResolvedValue({}) };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const service = new EmployeeAdvancesService(
    prisma as never,
    {} as never,
    journal as never,
    {} as never,
    audit as never,
  );
  return { service, journal, audit, deductionWhere };
}

describe('EmployeeAdvancesService', () => {
  it('cancel with installments in 2 POSTED payrolls -> 400 field status, nothing reversed or logged', async () => {
    const { service, journal, audit } = setup(2);
    await expect(service.cancel('ea1', user)).rejects.toMatchObject({
      response: {
        statusCode: 400,
        code: 'BAD_REQUEST',
        field: 'status',
        message:
          'This advance has installments in 2 POSTED payroll(s): cancel them first',
      },
    });
    expect(journal.reverseDocument).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('cancel with no installment -> the entry is reversed', async () => {
    const { service, journal } = setup(0);
    await service.cancel('ea1', user);
    expect(journal.reverseDocument).toHaveBeenCalledWith(
      expect.anything(),
      'EA',
      'ea1',
      'u1',
    );
  });

  it('deducted / remaining: the installments of POSTED, not deleted payrolls only', async () => {
    const { service, deductionWhere } = setup(2);
    const { data } = await service.findOne('ea1', user);
    expect(data).toMatchObject({
      startMonth: '2026-11',
      deducted: '1000.00',
      remaining: '500.00',
      journalEntry: { id: 'je', code: 'JE-46' },
    });
    expect(deductionWhere).toEqual([
      {
        advanceId: { in: ['ea1'] },
        payrollLine: { payroll: { status: 'POSTED', deletedAt: null } },
      },
    ]);
  });

  it('no installment yet -> 0.00 and the whole amount', async () => {
    const { data } = await setup(0).service.findOne('ea1', user);
    expect(data).toMatchObject({ deducted: '0.00', remaining: '1500.00' });
  });
});
