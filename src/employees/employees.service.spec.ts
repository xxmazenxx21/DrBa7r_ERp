import { Prisma } from '../../generated/prisma/client.js';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import { EmployeesService } from './employees.service';

// Week 7 fix after the frontend test: GET /employees has `balance` on every
// employee (his balance on 1107), from ONE grouped query, the same number as
// GET /employees/:id.
describe('EmployeesService: balance on the list', () => {
  const D = (v: string) => new Prisma.Decimal(v);
  const people = [
    { id: 'e1', code: 'EMP-1', fullName: 'سعيد' },
    { id: 'e2', code: 'EMP-2', fullName: 'كريم' },
    { id: 'e3', code: 'EMP-3', fullName: 'منى' },
  ];
  // journalLine.groupBy answers (by employeeId), like Postgres would
  const sums: Record<string, { debit: string; credit: string }> = {
    e1: { debit: '120.68', credit: '100.00' }, // he owes 20.68
    e2: { debit: '0.00', credit: '50.00' }, // we owe him 50.00
  };

  const setup = (employees = people) => {
    const groupBy = jest.fn(
      ({ where }: { where: { employeeId: { in: string[] } } }) =>
        Promise.resolve(
          where.employeeId.in
            .filter((id) => sums[id])
            .map((id) => ({
              employeeId: id,
              _sum: { debit: D(sums[id].debit), credit: D(sums[id].credit) },
            })),
        ),
    );
    const prisma = {
      employee: {
        findMany: jest.fn(() => Promise.resolve(employees)),
        findFirst: jest.fn(({ where }: { where: { id: string } }) =>
          Promise.resolve(employees.find((e) => e.id === where.id) ?? null),
        ),
      },
      journalLine: { groupBy },
    };
    const service = new EmployeesService(
      prisma as unknown as PrismaService,
      {} as AuditService,
    );
    return { service, groupBy };
  };

  it('every employee gets balance (2 decimals, 0.00 without lines) from ONE query', async () => {
    const { service, groupBy } = setup();
    const res = await service.findAll();
    expect(res.data.map((e) => [e.id, e.balance])).toEqual([
      ['e1', '20.68'],
      ['e2', '-50.00'],
      ['e3', '0.00'],
    ]);
    expect(groupBy).toHaveBeenCalledTimes(1);
    const where = groupBy.mock.calls[0][0].where as Record<string, unknown>;
    expect(where.employeeId).toEqual({ in: ['e1', 'e2', 'e3'] });
    expect(where.account).toEqual({ systemKey: 'EMPLOYEE_RECEIVABLES' });
    expect(res.data[0]).toMatchObject({ code: 'EMP-1', fullName: 'سعيد' });
  });

  it('the same number as GET /employees/:id', async () => {
    const { service } = setup();
    const list = await service.findAll();
    for (const e of people) {
      const one = await service.findOne(e.id);
      expect(one.data.balance).toBe(
        list.data.find((x) => x.id === e.id)!.balance,
      );
    }
  });

  it('no employee -> [] and no balance query', async () => {
    const { service, groupBy } = setup([]);
    expect((await service.findAll()).data).toEqual([]);
    expect(groupBy).not.toHaveBeenCalled();
  });
});
