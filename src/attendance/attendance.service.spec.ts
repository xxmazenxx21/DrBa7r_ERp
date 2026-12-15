import { HttpException } from '@nestjs/common';
import type { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../guards/auth.guard';
import type { PrismaService } from '../prisma/prisma.service';
import { AttendanceService } from './attendance.service';
import type { SaveAttendanceDto } from './dto/save-attendance.dto';

// POST /attendance (Week 11 decision 3), no DB: what is refused, with which
// field, and that a refusal writes nothing.
describe('AttendanceService.save', () => {
  const employees = [
    {
      id: 'ahmed',
      code: 'EMP-1',
      fullName: 'أحمد',
      branchId: 'maadi',
      hireDate: new Date('2024-03-01'),
    },
    {
      id: 'kareem',
      code: 'EMP-2',
      fullName: 'كريم',
      branchId: 'maadi',
      hireDate: new Date('2026-11-16'),
    },
    {
      id: 'nasr',
      code: 'EMP-3',
      fullName: 'منى',
      branchId: 'nasr',
      hireDate: null,
    },
  ];
  type Row = {
    id: string;
    employeeId: string;
    date: Date;
    [k: string]: unknown;
  };

  const setup = () => {
    const rows: Row[] = [];
    const audit = jest.fn((_tx: unknown, line: { action: string }) =>
      Promise.resolve(line.action),
    );
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([])),
      employee: {
        findFirst: ({ where }: { where: { id: string } }) =>
          Promise.resolve(employees.find((e) => e.id === where.id) ?? null),
      },
      payroll: { findFirst: () => Promise.resolve(null) }, // the month is open
      attendance: {
        findUnique: ({
          where: { employeeId_date: k },
        }: {
          where: { employeeId_date: { employeeId: string; date: Date } };
        }) =>
          Promise.resolve(
            rows.find(
              (r) => r.employeeId === k.employeeId && +r.date === +k.date,
            ) ?? null,
          ),
        create: ({ data }: { data: Omit<Row, 'id'> }) => {
          const row = { id: `a${rows.length + 1}`, ...data } as Row;
          rows.push(row);
          return Promise.resolve(row);
        },
        update: ({ where, data }: { where: { id: string }; data: object }) => {
          const i = rows.findIndex((r) => r.id === where.id);
          rows[i] = { ...rows[i], ...data };
          return Promise.resolve(rows[i]);
        },
      },
    };
    const prisma = {
      $transaction: (work: (t: typeof tx) => unknown) => work(tx),
    };
    const service = new AttendanceService(
      prisma as unknown as PrismaService,
      { log: audit } as unknown as AuditService,
    );
    return { service, rows, audit };
  };

  const admin = { sub: 'u1', allBranches: true } as unknown as AuthUser;
  const maadiUser = {
    sub: 'u2',
    allBranches: false,
    branchId: 'maadi',
  } as unknown as AuthUser;
  const day = (date: string, ...records: object[]) =>
    ({ date, records }) as SaveAttendanceDto;

  const saved = { ...process.env };
  beforeAll(() => {
    process.env.NODE_ENV = 'test';
    process.env.APP_FIXED_NOW = '2026-12-07T10:00:00+02:00';
  });
  afterAll(() => {
    process.env = saved;
  });

  /** The refusal as [status, code, field]; also checks that nothing was written. */
  const refusal = async (dto: SaveAttendanceDto, user = admin) => {
    const { service, rows, audit } = setup();
    const error: unknown = await service
      .save(dto, user)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect(rows).toEqual([]);
    expect(audit).not.toHaveBeenCalled();
    const body = (error as HttpException).getResponse() as {
      code: string;
      field: string;
    };
    return [(error as HttpException).getStatus(), body.code, body.field];
  };

  it('the same employee and day twice: the row is REPLACED (unsent fields go back to their default)', async () => {
    const { service, rows, audit } = setup();
    const first = await service.save(
      day('2026-11-04', {
        employeeId: 'ahmed',
        status: 'PRESENT',
        lateMinutes: 45,
        notes: 'زحمة',
      }),
      admin,
    );
    const second = await service.save(
      day('2026-11-04', {
        employeeId: 'ahmed',
        status: 'PRESENT',
        overtimeMinutes: 30,
      }),
      admin,
    );
    expect([first.data.created, first.data.updated]).toEqual([1, 0]);
    expect([second.data.created, second.data.updated]).toEqual([0, 1]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      lateMinutes: 0,
      overtimeMinutes: 30,
      notes: null,
    });
    expect(audit.mock.calls.map((c) => c[1].action)).toEqual([
      'CREATE',
      'UPDATE',
    ]);
  });

  it('late / overtime on PRESENT only; 0 on another status is fine', async () => {
    for (const field of ['lateMinutes', 'overtimeMinutes']) {
      expect(
        await refusal(
          day(
            '2026-11-10',
            { employeeId: 'nasr', status: 'PRESENT' },
            { employeeId: 'ahmed', status: 'ABSENT', [field]: 5 },
          ),
        ),
      ).toEqual([400, 'BAD_REQUEST', `records.1.${field}`]);
    }
    const { service } = setup();
    const ok = await service.save(
      day('2026-11-10', {
        employeeId: 'ahmed',
        status: 'ABSENT',
        lateMinutes: 0,
      }),
      admin,
    );
    expect(ok.data.created).toBe(1);
  });

  it('the date: today is fine, tomorrow is not; the hire day is fine, the day before is not', async () => {
    const present = { employeeId: 'kareem', status: 'PRESENT' };
    expect(await refusal(day('2026-12-08', present))).toEqual([
      400,
      'BAD_REQUEST',
      'date',
    ]);
    expect(await refusal(day('2026-11-15', present))).toEqual([
      400,
      'BAD_REQUEST',
      'date',
    ]);
    for (const ok of ['2026-12-07', '2026-11-16']) {
      expect(
        (await setup().service.save(day(ok, present), admin)).data.created,
      ).toBe(1);
    }
  });

  it('one bad record refuses the whole day: repeated, unknown, or of another branch', async () => {
    const good = { employeeId: 'ahmed', status: 'ABSENT' };
    expect(await refusal(day('2026-11-10', good, good))).toEqual([
      400,
      'BAD_REQUEST',
      'records.1.employeeId',
    ]);
    expect(
      await refusal(
        day('2026-11-10', good, { employeeId: 'nobody', status: 'ABSENT' }),
      ),
    ).toEqual([400, 'DOES_NOT_EXIST', 'records.1.employeeId']);
    expect(
      await refusal(
        day('2026-11-10', good, { employeeId: 'nasr', status: 'ABSENT' }),
        maadiUser,
      ),
    ).toEqual([403, 'FORBIDDEN', 'records.1.employeeId']);
  });
});
