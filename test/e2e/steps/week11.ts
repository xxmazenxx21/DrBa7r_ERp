/**
 * requests.http "WEEK 11 - THE BIG TEST" (W11-0 ...), step by step, right
 * after Week 10 (W10-11) on the same data: الموارد البشرية والرواتب (HR and
 * payroll). Two new employees of Maadi: أحمد سمير (3000 + 300, insurance 250)
 * and كريم عادل (2400, hired 2026-11-16); their attendance exceptions, a
 * bonus, an advance in installments, then the payroll of 2026-11
 * (doc/week11/00-overview.txt, doc/week11/hr.txt).
 * "Today" is the fixed clock 2026-12-07 (test/e2e/env.ts).
 * Tokens: w11token (admin, مدير النظام), ctx.w6sara (sara, بياع, Nasr City:
 * no HR key).
 * Prompt 1: W11-0 ... W11-4; Prompt 2: W11-5, W11-6 (the payroll's
 * draft), W11-7 ... W11-11 (post, the month lock, cancel, a new one, the books).
 */
import { expectError, expectStatus, id, list, text, type Json } from '../app';
import { api, ctx } from '../context';

const post = (path: string, body?: object) =>
  api().post(path, body, ctx.w11token);
const patch = (path: string, body: object) =>
  api().patch(path, body, ctx.w11token);
const get = async (path: string) => {
  const res = await api().get(path, ctx.w11token);
  expectStatus(res, 200);
  return res.body.data;
};

/** Every account of the chart (the tree of GET /accounts, flattened). */
const flatten = (nodes: Json[]): Json[] =>
  nodes.flatMap((n) => [n, ...flatten(list(n.children ?? []))]);

const SALARY_KEYS = ['basicSalary', 'allowance', 'insuranceDeduction'];

/** The 3 salary numbers of an answer of /employees/:id/salary. */
const salary = (d: Json) => [d.basicSalary, d.allowance, d.insuranceDeduction];

/** An audit value without payroll.view. */
const HIDDEN = { from: '***', to: '***' };

/** The newest audit UPDATE of an entity, as the token's user sees its changes. */
const changesSeen = async (token: string, entityType: string, of: string) => {
  const res = await api().get(
    `/audit-logs?action=UPDATE&entityType=${entityType}&entityId=${of}`,
    token,
  );
  expectStatus(res, 200);
  return list(res.body.data.items)[0].changes;
};

/** The attendance of an employee: [day, status, late, overtime], oldest first. */
const attendanceOf = async (employeeId: string) =>
  list(
    (await get(`/attendance?employeeId=${employeeId}&pageSize=100`)).items,
  ).map((a) => [
    text(a.date).slice(0, 10),
    a.status,
    a.lateMinutes,
    a.overtimeMinutes,
  ]);

/** The audit lines of an entity type: [action, entityCode], oldest first. */
const auditOf = async (entityType: string) =>
  list((await get(`/audit-logs?entityType=${entityType}&pageSize=100`)).items)
    .map((l) => [l.action, l.entityCode])
    .reverse();

/** The payroll's totals: earned, insurance, advances, net. */
const totals = (p: Json) =>
  [p.earnedTotal, p.insuranceTotal, p.advanceTotal, p.netTotal].map((v) =>
    Number(v).toFixed(2),
  );

/** One payroll line by employee: [days, minutes, money] with 2 decimals. */
const payrollLine = (p: Json, employeeId: string) => {
  const l = list(p.lines).find((x) => id(x.employeeId) === employeeId)!;
  const money = (...keys: string[]) => keys.map((k) => Number(l[k]).toFixed(2));
  return {
    rates: [Number(l.dayRate), Number(l.hourRate)],
    days: [
      l.absentDays,
      l.unpaidLeaveDays,
      l.notEmployedDays,
      l.paidLeaveDays,
    ].map(Number),
    minutes: [l.lateMinutes, l.overtimeMinutes],
    salary: money('basicSalary', 'allowance', 'insuranceDeduction'),
    // absence, late, overtime, bonuses, penalties
    items: money(
      'absenceDeduction',
      'lateDeduction',
      'overtimeAmount',
      'bonuses',
      'penalties',
    ),
    // earned, advances, net
    result: money('earned', 'advanceDeduction', 'netSalary'),
    advances: list(l.advanceDeductions).map((a) => [
      a.advance.code,
      Number(a.amount),
    ]),
  };
};

/** The lines of an entry: [account, debit, credit, employee]. */
const entryLines = (entry: Json) =>
  list(entry.lines).map((l) => [
    l.accountId,
    Number(l.debit).toFixed(2),
    Number(l.credit).toFixed(2),
    l.employeeId,
  ]);

/** What أحمد owes (1107) and what is left of his advance. */
const ahmedOwes = async () => [
  (await get(`/employees/${ctx.w11ahmed}`)).balance,
  (await get(`/employee-advances/${ctx.w11advance}`)).remaining,
];

/** JE-47 and JE-49: the payroll of Maadi paid from بنك مصر. */
const payrollEntryLines = () => [
  ['acc-5208', '4431.87', '0.00', null],
  ['acc-2103', '0.00', '250.00', null],
  ['acc-1107', '0.00', '500.00', ctx.w11ahmed],
  [ctx.w8bank, '0.00', '3681.87', null],
];

const AHMED_LINE = {
  rates: [110, 13.75],
  days: [2, 0, 0, 1],
  minutes: [90, 240],
  salary: ['3000.00', '300.00', '250.00'],
  items: ['220.00', '20.63', '82.50', '200.00', '0.00'],
  result: ['3341.87', '500.00', '2591.87'],
  advances: [['EA-2026-000001', 500]],
};
const AHMED_WITH_PENALTY = {
  ...AHMED_LINE,
  items: ['220.00', '20.63', '82.50', '200.00', '110.00'],
  result: ['3231.87', '500.00', '2481.87'],
};
const KAREEM_LINE = {
  rates: [80, 10],
  days: [0, 0, 15, 0],
  minutes: [0, 0],
  salary: ['2400.00', '0.00', '0.00'],
  items: ['1200.00', '0.00', '0.00', '0.00', '0.00'],
  result: ['1200.00', '0.00', '1200.00'],
  advances: [],
};

export function week11(): void {
  it('W11-0 Login as admin -> 201 (@w11token), 102 permissions; GET /permissions -> 102 keys, the group الموارد البشرية with 6; GET /roles -> مدير 100, محاسب 68, بياع 14, أمين مخزن 15, عرض فقط 11 (مدير has the 6 HR keys, محاسب all but attendance.manage, the others none); GET /accounts -> 37 default accounts: 2103 التأمينات الاجتماعية المستحقة (LIABILITY, under 21) and 5208 الرواتب والأجور (EXPENSE, under 52); GET /settings -> payrollDayDivisor 30, workHoursPerDay 8, overtimeMultiplier 1.5. Refused PATCH /settings: divisor 0 / 32 / 30.5, hours 25, multiplier 0.5 / 1.555, null -> 400 VALIDATION_FAILED on the field', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    expect(list(res.body.data.user.permissions)).toHaveLength(102);
    ctx.w11token = id(res.body.data.access_token);

    const groups = list(await get('/permissions'));
    expect(groups.flatMap((g) => list(g.items))).toHaveLength(102);
    const hr = groups.find(
      (g) => g.group === ('الموارد البشرية' as unknown as Json),
    )!;
    const keys = [
      'attendance.view',
      'attendance.manage',
      'payroll.view',
      'payroll.create',
      'payroll.post',
      'payroll.cancel',
    ];
    expect(list(hr.items).map((p) => p.key)).toEqual(keys);
    expect(
      list(await get('/roles')).map((r) => {
        const permissions = list(r.permissions).map(text);
        return [
          r.id,
          permissions.length,
          keys.filter((k) => permissions.includes(k)),
        ];
      }),
    ).toEqual([
      ['role-superadmin', 0, []], // passes everything
      ['role-storekeeper', 15, []], // أمين مخزن
      ['role-sales', 14, []], // بياع
      ['role-viewer', 11, []], // عرض فقط
      ['role-accountant', 68, keys.filter((k) => k !== 'attendance.manage')], // محاسب
      ['role-admin', 100, keys], // مدير
    ]);

    const defaults = flatten(list(await get('/accounts'))).filter((a) =>
      text(a.id).startsWith('acc-'),
    );
    expect(defaults).toHaveLength(37);
    expect(
      defaults
        .filter((a) => ['acc-2103', 'acc-5208'].includes(text(a.id)))
        .map((a) => [a.code, a.name, a.type, a.systemKey, a.parentId]),
    ).toEqual([
      [
        '2103',
        'التأمينات الاجتماعية المستحقة',
        'LIABILITY',
        'SOCIAL_INSURANCE_PAYABLE',
        'acc-21',
      ],
      ['5208', 'الرواتب والأجور', 'EXPENSE', 'SALARIES', 'acc-52'],
    ]);

    const settings = await get('/settings');
    expect([
      settings.payrollDayDivisor,
      settings.workHoursPerDay,
      settings.overtimeMultiplier,
    ]).toEqual([30, '8', '1.5']);
    for (const [field, value] of [
      ['payrollDayDivisor', 0],
      ['payrollDayDivisor', 32],
      ['payrollDayDivisor', 30.5],
      ['payrollDayDivisor', null],
      ['workHoursPerDay', 25],
      ['overtimeMultiplier', 0.5],
      ['overtimeMultiplier', 1.555],
    ] as const) {
      expectError(
        await patch('/settings', { [field]: value }),
        400,
        'VALIDATION_FAILED',
        field,
      );
    }
    expect(await get('/settings')).toEqual(settings);
  });

  it('W11-1 POST /employees/branch/:maadi «أحمد سمير» (hired 2024-03-01, @w11ahmed) and «كريم عادل» (hired 2026-11-16, @w11kareem) -> 201; PATCH /employees/:id/salary -> 200: أحمد 3000.00 / 300.00 / 250.00, كريم 2400.00 / 0.00 / 0.00, audit UPDATE Employee with the changes; no /employees answer (POST, PATCH, GET one, the list, the branch list) has basicSalary / allowance / insuranceDeduction. Refused: basicSalary -1 / 10.555 / null, an unknown field -> 400 VALIDATION_FAILED; an unknown employee -> 404; basicSalary in PATCH /employees/:id -> 400, branchId in it too (an employee never changes branch); a user with audit.view but no payroll.view sees the line of the salary in GET /audit-logs with every value "***"; sara (بياع) GET / PATCH .../salary -> 403', async () => {
    const employee = async (fullName: string, hireDate: string) => {
      const res = await post(`/employees/branch/${ctx.w2branch}`, {
        fullName,
        hireDate,
      });
      expectStatus(res, 201);
      for (const key of SALARY_KEYS)
        expect(res.body.data).not.toHaveProperty(key);
      return id(res.body.data.id);
    };
    ctx.w11ahmed = await employee('أحمد سمير', '2024-03-01');
    ctx.w11kareem = await employee('كريم عادل', '2026-11-16');
    expect(salary(await get(`/employees/${ctx.w11ahmed}/salary`))).toEqual([
      '0.00',
      '0.00',
      '0.00',
    ]);

    const path = `/employees/${ctx.w11ahmed}/salary`;
    for (const basicSalary of [-1, 10.555, null]) {
      expectError(
        await patch(path, { basicSalary }),
        400,
        'VALIDATION_FAILED',
        'basicSalary',
      );
    }
    expectError(
      await patch(path, { bonus: 5 }),
      400,
      'VALIDATION_FAILED',
      'bonus',
    );
    expectError(
      await patch('/employees/no-such/salary', { basicSalary: 1 }),
      404,
      'NOT_FOUND',
    );
    expectError(
      await patch(`/employees/${ctx.w11ahmed}`, { basicSalary: 3000 }),
      400,
      'VALIDATION_FAILED',
      'basicSalary',
    );
    expectError(
      await patch(`/employees/${ctx.w11ahmed}`, { branchId: ctx.w3nasrBranch }),
      400,
      'VALIDATION_FAILED',
      'branchId',
    );
    expectError(await api().get(path, ctx.w6sara), 403, 'FORBIDDEN');
    expectError(
      await api().patch(path, { basicSalary: 1 }, ctx.w6sara),
      403,
      'FORBIDDEN',
    );
    expect(salary(await get(path))).toEqual(['0.00', '0.00', '0.00']);

    const ahmed = await patch(path, {
      basicSalary: 3000,
      allowance: 300,
      insuranceDeduction: 250,
    });
    expectStatus(ahmed, 200);
    expect(ahmed.body.message).toBe('Employee salary updated successfully');
    expect(salary(ahmed.body.data)).toEqual(['3000.00', '300.00', '250.00']);
    const kareem = await patch(`/employees/${ctx.w11kareem}/salary`, {
      basicSalary: 2400,
    });
    expectStatus(kareem, 200);
    expect(salary(kareem.body.data)).toEqual(['2400.00', '0.00', '0.00']);
    const read = await get(path);
    expect(salary(read)).toEqual(['3000.00', '300.00', '250.00']);
    expect([read.employee.id, read.employee.fullName]).toEqual([
      ctx.w11ahmed,
      'أحمد سمير',
    ]);
    const logPath = `/audit-logs?entityType=Employee&entityId=${ctx.w11ahmed}`;
    const line = list((await get(logPath)).items)[0];
    expect([line.action, line.changes]).toEqual([
      'UPDATE',
      {
        basicSalary: { from: '0', to: '3000' },
        allowance: { from: '0', to: '300' },
        insuranceDeduction: { from: '0', to: '250' },
      },
    ]);

    // audit.view without payroll.view: somebody changed the salary, no numbers
    const role = await post('/roles', {
      name: 'مراجع السجل',
      permissions: ['audit.view'],
    });
    expectStatus(role, 201);
    const auditor = await post('/users', {
      username: 'auditor',
      password: 'audit1234',
      roleId: role.body.data.id,
      branchId: ctx.w2branch,
    });
    expectStatus(auditor, 201);
    const login = await post('/auth/login', {
      username: 'auditor',
      password: 'audit1234',
    });
    ctx.w11auditor = id(login.body.data.access_token);
    ctx.w11auditUser = id(auditor.body.data.id); // both deleted in W11-6
    ctx.w11auditRole = id(role.body.data.id);
    const seen = await api().get(logPath, ctx.w11auditor);
    expectStatus(seen, 200);
    expect(list(seen.body.data.items)[0]).toMatchObject({
      id: line.id,
      action: 'UPDATE',
      changes: {
        basicSalary: HIDDEN,
        allowance: HIDDEN,
        insuranceDeduction: HIDDEN,
      },
    });

    // the old answers never show the salary
    const renamed = await patch(`/employees/${ctx.w11ahmed}`, {
      jobTitle: 'محاسب مخزن',
    });
    expectStatus(renamed, 200);
    const all = list(await get('/employees'));
    const branch = list(await get(`/employees/branch/${ctx.w2branch}`));
    expect([all.length, branch.length]).toEqual([3, 3]); // + سعيد of W7-1
    for (const e of [
      renamed.body.data,
      await get(`/employees/${ctx.w11ahmed}`),
      ...all,
      ...branch,
    ]) {
      for (const key of SALARY_KEYS) expect(e).not.toHaveProperty(key);
    }
  });

  it('W11-2 An advance for أحمد, 1500 on 2026-11-05 from the main cash box, 500 a month from 2026-11. Refused first (no number taken): installment 2000 -> 400 field installmentAmount; startMonth 2026-10 -> 400 field startMonth; a non-cash account -> 400 field cashAccountId; an unknown employee -> 400 DOES_NOT_EXIST. Then -> 201 EA-2026-000001 DRAFT (@w11advance), a PATCH, posted -> JE-2026-000046 (1500.00): 1107 Dr (أحمد) / 1101 Cr; his balance 1500.00, deducted 0.00, remaining 1500.00; post / edit / delete again -> 409; sara (بياع) -> 403; the integrity ok, 38 documents', async () => {
    const body = {
      advanceDate: '2026-11-05',
      employeeId: ctx.w11ahmed,
      amount: 1500,
      installmentAmount: 500,
      startMonth: '2026-11',
      cashAccountId: 'acc-1101',
    };
    const refused = async (over: object, code: string, field: string) =>
      expectError(
        await post('/employee-advances', { ...body, ...over }),
        400,
        code,
        field,
      );
    await refused(
      { installmentAmount: 2000 },
      'BAD_REQUEST',
      'installmentAmount',
    );
    await refused({ startMonth: '2026-10' }, 'BAD_REQUEST', 'startMonth');
    await refused(
      { cashAccountId: 'acc-1104' },
      'BAD_REQUEST',
      'cashAccountId',
    );
    await refused({ employeeId: 'nope' }, 'DOES_NOT_EXIST', 'employeeId');
    await refused({ amount: 0 }, 'VALIDATION_FAILED', 'amount');
    await refused({ startMonth: '2026-13' }, 'VALIDATION_FAILED', 'startMonth');
    expect((await get('/employee-advances')).meta.total).toBe(0);

    const created = await post('/employee-advances', {
      ...body,
      installmentAmount: 400,
    });
    expectStatus(created, 201);
    expect(created.body.data).toMatchObject({
      code: 'EA-2026-000001', // the refused ones took no number
      status: 'DRAFT',
      branchId: ctx.w2branch,
      startMonth: '2026-11',
      deducted: '0.00',
      remaining: '1500.00',
      journalEntry: null,
    });
    ctx.w11advance = id(created.body.data.id);
    const path = `/employee-advances/${ctx.w11advance}`;

    // merged with the saved row, then checked like a create
    expectError(
      await patch(path, { amount: 300 }),
      400,
      'BAD_REQUEST',
      'installmentAmount',
    );
    const updated = await patch(path, { installmentAmount: 500 });
    expectStatus(updated, 200);
    expect(updated.body.data).toMatchObject({
      amount: '1500',
      installmentAmount: '500',
    });
    expectError(
      await api().post(`${path}/post`, undefined, ctx.w6sara),
      403,
      'FORBIDDEN',
    );

    const posted = await post(`${path}/post`);
    expectStatus(posted, 201);
    expect(posted.body.data).toMatchObject({
      status: 'POSTED',
      deducted: '0.00',
      remaining: '1500.00',
      journalEntry: { code: 'JE-2026-000046' },
    });
    const entry = await get(
      `/journal-entries/${text(posted.body.data.journalEntry.id)}`,
    );
    expect(entry).toMatchObject({
      code: 'JE-2026-000046',
      sourceType: 'EA',
      sourceCode: 'EA-2026-000001',
      status: 'POSTED',
      description: 'سلفة EA-2026-000001 - أحمد سمير',
    });
    expect(text(entry.entryDate).slice(0, 10)).toBe('2026-11-05');
    expect(
      list(entry.lines).map((l) => [
        l.accountId,
        Number(l.debit),
        Number(l.credit),
        l.employeeId,
      ]),
    ).toEqual([
      ['acc-1107', 1500, 0, ctx.w11ahmed],
      ['acc-1101', 0, 1500, null],
    ]);
    expect((await get(`/employees/${ctx.w11ahmed}`)).balance).toBe('1500.00');

    for (const res of [
      await post(`${path}/post`),
      await patch(path, { amount: 1 }),
      await api().delete(path, ctx.w11token),
    ]) {
      expectError(res, 409, 'INVALID_STATUS');
    }
    const found = await get(
      `/employee-advances?employeeId=${ctx.w11ahmed}&status=POSTED&dateFrom=2026-11-05&dateTo=2026-11-05`,
    );
    expect(list(found.items).map((a) => [a.code, a.remaining])).toEqual([
      ['EA-2026-000001', '1500.00'],
    ]);
    expect((await get('/employee-advances?dateTo=2026-11-04')).meta.total).toBe(
      0,
    );
    expect(await auditOf('EmployeeAdvance')).toEqual([
      ['CREATE', 'EA-2026-000001'],
      ['UPDATE', 'EA-2026-000001'],
      ['POST', 'EA-2026-000001'],
    ]);

    const integrity = await get('/accounts/integrity');
    expect(integrity.ok).toBe(true);
    expect(
      list(integrity.checks).find(
        (c) => text(c.name) === 'DOCUMENTS_HAVE_ENTRIES',
      )!.details.documents,
    ).toBe(38); // 37 at the end of Week 10 + EA-1
  });

  it('W11-3 POST /attendance for أحمد: 11-03 PRESENT late 60 · 11-04 late 45 then again 30 (the row is REPLACED) · 11-10 and 11-11 ABSENT · 11-20 PAID_LEAVE · 11-25 PRESENT overtime 240 -> 201 each, 6 rows, audit 6 CREATE + 1 UPDATE. Refused, nothing saved: ABSENT with lateMinutes -> 400 field records.0.lateMinutes; late 601 -> 400 VALIDATION_FAILED on it; كريم on 2026-11-10 (before his hire) -> 400 field date, even with a good record before him; 2026-12-20 (after today) -> 400 field date; the same employee twice -> 400 field records.1.employeeId; an unknown one -> 400 DOES_NOT_EXIST; records [] -> 400; sara -> 403', async () => {
    const A = ctx.w11ahmed;
    const day = (date: string, ...records: object[]) =>
      post('/attendance', { date, records });
    const rows: [string, object][] = [
      ['2026-11-03', { status: 'PRESENT', lateMinutes: 60 }],
      ['2026-11-04', { status: 'PRESENT', lateMinutes: 45 }],
      ['2026-11-04', { status: 'PRESENT', lateMinutes: 30 }],
      ['2026-11-10', { status: 'ABSENT' }],
      ['2026-11-11', { status: 'ABSENT' }],
      ['2026-11-20', { status: 'PAID_LEAVE' }],
      ['2026-11-25', { status: 'PRESENT', overtimeMinutes: 240 }],
    ];
    const saved: [Json, Json][] = [];
    for (const [date, record] of rows) {
      const res = await day(date, { employeeId: A, ...record });
      expectStatus(res, 201);
      expect(res.body.message).toBe('Attendance saved successfully');
      expect(list(res.body.data.records)).toHaveLength(1);
      saved.push([res.body.data.created, res.body.data.updated]);
    }
    expect(saved).toEqual([
      [1, 0],
      [1, 0],
      [0, 1],
      [1, 0],
      [1, 0],
      [1, 0],
      [1, 0],
    ]);
    const expected = [
      ['2026-11-03', 'PRESENT', 60, 0],
      ['2026-11-04', 'PRESENT', 30, 0],
      ['2026-11-10', 'ABSENT', 0, 0],
      ['2026-11-11', 'ABSENT', 0, 0],
      ['2026-11-20', 'PAID_LEAVE', 0, 0],
      ['2026-11-25', 'PRESENT', 0, 240],
    ];
    expect(await attendanceOf(A)).toEqual(expected);
    expect((await auditOf('Attendance')).map((l) => l[0])).toEqual([
      'CREATE',
      'CREATE',
      'UPDATE',
      'CREATE',
      'CREATE',
      'CREATE',
      'CREATE',
    ]);

    const absent = { employeeId: A, status: 'ABSENT' };
    expectError(
      await day('2026-11-12', { ...absent, lateMinutes: 10 }),
      400,
      'BAD_REQUEST',
      'records.0.lateMinutes',
      'lateMinutes is only allowed when status is PRESENT',
    );
    expectError(
      await day('2026-11-12', {
        employeeId: A,
        status: 'PRESENT',
        lateMinutes: 601,
      }),
      400,
      'VALIDATION_FAILED',
      'records.0.lateMinutes',
    );
    expectError(
      await day('2026-11-10', absent, {
        employeeId: ctx.w11kareem,
        status: 'ABSENT',
      }),
      400,
      'BAD_REQUEST',
      'date',
      'date is before the hire date of كريم عادل (2026-11-16)',
    );
    expectError(
      await day('2026-12-20', absent),
      400,
      'BAD_REQUEST',
      'date',
      "date can't be after today",
    );
    expectError(
      await day('2026-11-12', absent, absent),
      400,
      'BAD_REQUEST',
      'records.1.employeeId',
    );
    expectError(
      await day('2026-11-12', absent, {
        employeeId: 'no-such',
        status: 'ABSENT',
      }),
      400,
      'DOES_NOT_EXIST',
      'records.1.employeeId',
    );
    expectError(await day('2026-11-12'), 400, 'VALIDATION_FAILED', 'records');
    expectError(
      await api().post(
        '/attendance',
        { date: '2026-11-12', records: [absent] },
        ctx.w6sara,
      ),
      403,
      'FORBIDDEN',
    );
    expect(await attendanceOf(A)).toEqual(expected);
    expect((await get('/attendance')).meta.total).toBe(6);

    // the filters, and a delete (the day goes back to a normal present day)
    const total = async (query: string) =>
      (await get(`/attendance?${query}`)).meta.total;
    expect([
      await total('status=ABSENT'),
      await total('dateFrom=2026-11-04&dateTo=2026-11-11'),
      await total(`branchId=${ctx.w2branch}`),
      await total(`branchId=${ctx.w3nasrBranch}`),
    ]).toEqual([2, 3, 6, 0]);
    const extra = await day('2026-11-30', absent);
    expectStatus(extra, 201);
    const extraId = id(list(extra.body.data.records)[0].id);
    const gone = await api().delete(`/attendance/${extraId}`, ctx.w11token);
    expectStatus(gone, 200);
    expect(gone.body).toEqual({
      message: 'Attendance deleted successfully',
      data: null,
    });
    expectError(
      await api().delete(`/attendance/${extraId}`, ctx.w11token),
      404,
      'NOT_FOUND',
    );
    expect(await attendanceOf(A)).toEqual(expected);
  });

  it('W11-4 POST /employee-adjustments for أحمد, month 2026-11, BONUS, amount 200, «مكافأة جرد» -> 201, month "2026-11", days null; audit CREATE. Refused, nothing saved: amount AND days -> 400 field amount "Send amount OR days"; neither -> the same; no reason / a blank one -> 400 VALIDATION_FAILED field reason; month 2026-11-01 -> 400 field month; amount 0 -> 400 field amount; an unknown employee -> 400 DOES_NOT_EXIST field employeeId; sara -> 403. A penalty in days: PATCH days -> amount clears days; DELETE -> soft, 404 after', async () => {
    const body = (rest: object = {}) => ({
      employeeId: ctx.w11ahmed,
      month: '2026-11',
      type: 'BONUS',
      amount: 200,
      reason: 'مكافأة جرد',
      ...rest,
    });
    const bonus = await post('/employee-adjustments', body());
    expectStatus(bonus, 201);
    const d = bonus.body.data;
    expect([d.month, d.type, d.amount, d.days, d.reason]).toEqual([
      '2026-11',
      'BONUS',
      '200',
      null,
      'مكافأة جرد',
    ]);
    expect(d.employee.fullName).toBe('أحمد سمير');

    for (const [rest, code, field] of [
      [{ days: 1 }, 'BAD_REQUEST', 'amount'],
      [{ amount: undefined }, 'BAD_REQUEST', 'amount'],
      [{ amount: 0 }, 'VALIDATION_FAILED', 'amount'],
      [{ reason: undefined }, 'VALIDATION_FAILED', 'reason'],
      [{ reason: '  ' }, 'VALIDATION_FAILED', 'reason'],
      [{ month: '2026-11-01' }, 'VALIDATION_FAILED', 'month'],
      [{ employeeId: 'no-such' }, 'DOES_NOT_EXIST', 'employeeId'],
    ] as [object, string, string][]) {
      expectError(
        await post('/employee-adjustments', body(rest)),
        400,
        code,
        field,
      );
    }
    expectError(
      await api().post('/employee-adjustments', body(), ctx.w6sara),
      403,
      'FORBIDDEN',
    );

    // a penalty of one day on 2026-10, changed to an amount, then deleted
    const penalty = await post(
      '/employee-adjustments',
      body({ type: 'PENALTY', month: '2026-10', amount: undefined, days: 1 }),
    );
    expectStatus(penalty, 201);
    const path = `/employee-adjustments/${id(penalty.body.data.id)}`;
    expect([penalty.body.data.amount, penalty.body.data.days]).toEqual([
      null,
      '1',
    ]);
    const changed = await patch(path, { amount: 50 });
    expectStatus(changed, 200);
    expect([changed.body.data.amount, changed.body.data.days]).toEqual([
      '50',
      null,
    ]);
    expectError(
      await patch(path, { amount: null }),
      400,
      'BAD_REQUEST',
      'amount',
      'Send amount OR days',
    );
    expectStatus(await api().delete(path, ctx.w11token), 200);
    expectError(await api().delete(path, ctx.w11token), 404, 'NOT_FOUND');
    expectError(await patch(path, { amount: 1 }), 404, 'NOT_FOUND');

    const left = await get('/employee-adjustments');
    expect(list(left.items).map((a) => [a.month, a.type, a.amount])).toEqual([
      ['2026-11', 'BONUS', '200'],
    ]);
    expect((await get('/employee-adjustments?month=2026-10')).meta.total).toBe(
      0,
    );
    expect((await auditOf('EmployeeAdjustment')).map((l) => l[0])).toEqual([
      'CREATE',
      'CREATE',
      'UPDATE',
      'DELETE',
    ]);
  });

  it('W11-5 POST /payrolls { Maadi, 2026-11, payDate 2026-12-07, بنك مصر }. Refused first (no number taken): month 2027-01 -> 400 field month; payDate 2026-10-31 -> 400 field payDate; a non-cash account -> 400 field cashAccountId; Nasr City (nobody has a salary) -> 400 field branchId; an unknown branch -> 400 DOES_NOT_EXIST; sara -> 403. Then -> 201 PY-2026-000001 DRAFT (@w11py1), 2 employees (سعيد has no salary): أحمد 220.00 / 20.63 / 82.50 / 200.00 / 0.00 -> 3341.87 - 250.00 - 500.00 = 2591.87; كريم 15 days not employed, 1200.00; the totals 4541.87 / 250.00 / 500.00 / 3791.87. The same branch and month again -> 409 ALREADY_EXISTS field month. A draft takes nothing: the advance still has 1500.00; PATCH notes / payDate; the list', async () => {
    const body = {
      branchId: ctx.w2branch,
      month: '2026-11',
      payDate: '2026-12-07',
      cashAccountId: ctx.w8bank,
    };
    const refused = async (over: object, code: string, field: string) =>
      expectError(
        await post('/payrolls', { ...body, ...over }),
        400,
        code,
        field,
      );
    await refused({ month: '2027-01' }, 'BAD_REQUEST', 'month');
    await refused({ month: '2026-11-01' }, 'VALIDATION_FAILED', 'month');
    await refused({ payDate: '2026-10-31' }, 'BAD_REQUEST', 'payDate');
    await refused(
      { cashAccountId: 'acc-1104' },
      'BAD_REQUEST',
      'cashAccountId',
    );
    await refused({ branchId: 'no-such' }, 'DOES_NOT_EXIST', 'branchId');
    expectError(
      await post('/payrolls', { ...body, branchId: ctx.w3nasrBranch }),
      400,
      'BAD_REQUEST',
      'branchId',
      'No employee with a salary in this branch',
    );
    expectError(
      await api().post('/payrolls', body, ctx.w6sara),
      403,
      'FORBIDDEN',
    );
    expect((await get('/payrolls')).meta.total).toBe(0);

    const created = await post('/payrolls', body);
    expectStatus(created, 201);
    const p = created.body.data;
    expect(p).toMatchObject({
      code: 'PY-2026-000001', // the refused ones took no number
      status: 'DRAFT',
      month: '2026-11',
      branchId: ctx.w2branch,
      employeesCount: 2,
      journalEntry: null,
      cashAccount: { id: ctx.w8bank, code: '110201' },
    });
    ctx.w11py1 = id(p.id);
    expect(list(p.lines).map((l) => l.employee.fullName)).toEqual([
      'أحمد سمير',
      'كريم عادل',
    ]);
    expect(payrollLine(p, ctx.w11ahmed)).toEqual(AHMED_LINE);
    expect(payrollLine(p, ctx.w11kareem)).toEqual(KAREEM_LINE);
    expect(totals(p)).toEqual(['4541.87', '250.00', '500.00', '3791.87']);

    expectError(
      await post('/payrolls', body),
      409,
      'ALREADY_EXISTS',
      'month',
      'This branch already has a payroll for 2026-11: PY-2026-000001 (DRAFT)',
    );
    expect(await get(`/employee-advances/${ctx.w11advance}`)).toMatchObject({
      deducted: '0.00',
      remaining: '1500.00',
    });

    const path = `/payrolls/${ctx.w11py1}`;
    expectError(
      await patch(path, { payDate: '2026-10-31' }),
      400,
      'BAD_REQUEST',
      'payDate',
    );
    expectError(
      await patch(path, { month: '2026-10' }),
      400,
      'VALIDATION_FAILED',
      'month',
    );
    const cleared = await patch(path, { payDate: null, notes: 'رواتب نوفمبر' });
    expectStatus(cleared, 200);
    expect(cleared.body.data).toMatchObject({
      payDate: null,
      notes: 'رواتب نوفمبر',
      cashAccountId: ctx.w8bank,
    });
    expectStatus(await patch(path, { payDate: '2026-12-07' }), 200);
    const found = await get(
      `/payrolls?branchId=${ctx.w2branch}&month=2026-11&status=DRAFT`,
    );
    expect(list(found.items).map((x) => [x.code, x.month, x.lines])).toEqual([
      ['PY-2026-000001', '2026-11', undefined], // the headers only
    ]);
    expect((await get('/payrolls?month=2026-10')).meta.total).toBe(0);
    expectError(
      await api().get('/payrolls/no-such', ctx.w11token),
      404,
      'NOT_FOUND',
    );
  });

  it('W11-6 A penalty of one day for أحمد, «تأخير متكرر» -> 201; the draft still says 3341.87 (it never changes by itself); POST /payrolls/:py1/recalculate -> 201: penalties 110.00, earned 3231.87, net 2481.87, the totals 4431.87 / 250.00 / 500.00 / 3681.87, audit UPDATE with the old and new totals; the user of W11-1 with audit.view but no payroll.view sees "***" for them, and for the installment of EA-1 (400 -> 500); he and his role are deleted. GET /attendance/summary?month=2026-11&branchId -> أحمد: absent 2, paid leave 1, unpaid 0, late 90, overtime 240, bonuses 200.00, penalties 1 day; month missing -> 400; an unknown branch -> 404; sara -> 403', async () => {
    const penalty = await post('/employee-adjustments', {
      employeeId: ctx.w11ahmed,
      month: '2026-11',
      type: 'PENALTY',
      days: 1,
      reason: 'تأخير متكرر',
    });
    expectStatus(penalty, 201);
    const path = `/payrolls/${ctx.w11py1}`;
    const still = await get(path);
    expect(payrollLine(still, ctx.w11ahmed)).toEqual(AHMED_LINE);

    expectError(
      await api().post(`${path}/recalculate`, undefined, ctx.w6sara),
      403,
      'FORBIDDEN',
    );
    const again = await post(`${path}/recalculate`);
    expectStatus(again, 201);
    expect(again.body.message).toBe('Payroll recalculated successfully');
    const p = again.body.data;
    expect([p.code, p.status, p.employeesCount]).toEqual([
      'PY-2026-000001',
      'DRAFT',
      2,
    ]);
    expect(payrollLine(p, ctx.w11ahmed)).toEqual(AHMED_WITH_PENALTY);
    expect(payrollLine(p, ctx.w11kareem)).toEqual(KAREEM_LINE);
    expect(totals(p)).toEqual(['4431.87', '250.00', '500.00', '3681.87']);
    const line = list(
      (await get(`/audit-logs?entityType=Payroll&entityId=${ctx.w11py1}`))
        .items,
    )[0];
    expect([line.action, line.changes]).toEqual([
      'UPDATE',
      {
        earnedTotal: { from: '4541.87', to: '4431.87' },
        netTotal: { from: '3791.87', to: '3681.87' },
        lines: { from: 2, to: 2 },
      },
    ]);

    // audit.view without payroll.view: no money of a payroll or an advance
    expect(await changesSeen(ctx.w11auditor, 'Payroll', ctx.w11py1)).toEqual({
      earnedTotal: HIDDEN,
      netTotal: HIDDEN,
      lines: { from: 2, to: 2 },
    });
    const installment = (token: string) =>
      changesSeen(token, 'EmployeeAdvance', ctx.w11advance);
    expect(await installment(ctx.w11token)).toMatchObject({
      installmentAmount: { from: '400', to: '500' },
    });
    expect(await installment(ctx.w11auditor)).toMatchObject({
      installmentAmount: HIDDEN,
    });
    for (const gone of [
      `/users/${ctx.w11auditUser}`,
      `/roles/${ctx.w11auditRole}`,
    ]) {
      expectStatus(await api().delete(gone, ctx.w11token), 200);
    }

    const summary = await get(
      `/attendance/summary?month=2026-11&branchId=${ctx.w2branch}`,
    );
    const none = { amount: '0.00', days: '0.00' };
    expect([summary.month, summary.branchId]).toEqual([
      '2026-11',
      ctx.w2branch,
    ]);
    const rows = list(summary.employees);
    expect(rows.map((r) => r.employee.fullName)).toEqual([
      'أحمد سمير',
      'سعيد محمود',
      'كريم عادل',
    ]);
    expect(rows[0]).toMatchObject({
      absentDays: 2,
      paidLeaveDays: 1,
      unpaidLeaveDays: 0,
      lateMinutes: 90,
      overtimeMinutes: 240,
      bonuses: { amount: '200.00', days: '0.00' },
      penalties: { amount: '0.00', days: '1.00' },
    });
    expect(rows[2]).toMatchObject({
      absentDays: 0,
      lateMinutes: 0,
      bonuses: none,
      penalties: none,
    });
    expect(
      (await get('/attendance/summary?month=2026-10')).employees[0],
    ).toMatchObject({ absentDays: 0, penalties: none });
    const bad = (query: string, token = ctx.w11token) =>
      api().get(`/attendance/summary?${query}`, token);
    expectError(await bad(''), 400, 'VALIDATION_FAILED', 'month');
    expectError(await bad('month=2026-11&branchId=no-such'), 404, 'NOT_FOUND');
    expectError(await bad('month=2026-11', ctx.w6sara), 403, 'FORBIDDEN');
  });

  it('W11-7 The post is refused while something is missing or changed: payDate null -> 400 field payDate; cashAccountId null -> 400 field cashAccountId; كريم late 30 minutes on 2026-11-27 -> 400 field status "The data changed since the last calculation: recalculate first"; a penalty of 5000 on كريم, recalculated -> 400 field lines "Net salary of كريم عادل is negative"; each time the payroll stays a DRAFT with no entry. The record and the penalty deleted, recalculated -> the post -> 201 POSTED, JE-2026-000047 (2026-12-07, 4431.87): 5208 Dr 4431.87 / 2103 Cr 250.00 / 1107 أحمد Cr 500.00 / بنك مصر Cr 3681.87; أحمد owes 1000.00, his advance deducted 500.00, remaining 1000.00; sara -> 403', async () => {
    const path = `/payrolls/${ctx.w11py1}`;
    const refused = async (field: string, message: string) => {
      expectError(
        await post(`${path}/post`),
        400,
        'BAD_REQUEST',
        field,
        message,
      );
      expect(await get(path)).toMatchObject({
        status: 'DRAFT',
        postedDate: null,
        journalEntry: null,
      });
    };
    for (const [field, value] of [
      ['payDate', '2026-12-07'],
      ['cashAccountId', ctx.w8bank],
    ]) {
      expectStatus(await patch(path, { [field]: null }), 200);
      await refused(field, `${field} is required to post the payroll`);
      expectStatus(await patch(path, { [field]: value }), 200);
    }
    const late = await post('/attendance', {
      date: '2026-11-27',
      records: [
        { employeeId: ctx.w11kareem, status: 'PRESENT', lateMinutes: 30 },
      ],
    });
    expectStatus(late, 201);
    await refused(
      'status',
      'The data changed since the last calculation: recalculate first',
    );
    expect(await ahmedOwes()).toEqual(['1500.00', '1500.00']);
    const record = id(list(late.body.data.records)[0].id);
    expectStatus(
      await api().delete(`/attendance/${record}`, ctx.w11token),
      200,
    );
    const penalty = await post('/employee-adjustments', {
      employeeId: ctx.w11kareem,
      month: '2026-11',
      type: 'PENALTY',
      amount: 5000,
      reason: 'جزاء كبير',
    });
    expectStatus(penalty, 201);
    const negative = await post(`${path}/recalculate`);
    expectStatus(negative, 201);
    expect(payrollLine(negative.body.data, ctx.w11kareem).result).toEqual([
      '-3800.00',
      '0.00',
      '-3800.00',
    ]);
    await refused('lines', 'Net salary of كريم عادل is negative');
    expectStatus(
      await api().delete(
        `/employee-adjustments/${id(penalty.body.data.id)}`,
        ctx.w11token,
      ),
      200,
    );
    expectStatus(await post(`${path}/recalculate`), 201);
    expectError(
      await api().post(`${path}/post`, undefined, ctx.w6sara),
      403,
      'FORBIDDEN',
    );

    const posted = await post(`${path}/post`);
    expectStatus(posted, 201);
    expect(posted.body.message).toBe('Payroll posted successfully');
    expect(posted.body.data).toMatchObject({
      code: 'PY-2026-000001',
      status: 'POSTED',
      postedByUser: { username: 'admin' },
      journalEntry: { code: 'JE-2026-000047' },
    });
    expect(totals(posted.body.data)).toEqual([
      '4431.87',
      '250.00',
      '500.00',
      '3681.87',
    ]);
    const entry = await get(
      `/journal-entries/${text(posted.body.data.journalEntry.id)}`,
    );
    expect(entry).toMatchObject({
      code: 'JE-2026-000047',
      sourceType: 'PY',
      sourceCode: 'PY-2026-000001',
      status: 'POSTED',
      totalDebit: '4431.87',
    });
    expect(text(entry.description)).toMatch(
      /^مسير رواتب PY-2026-000001 - .+ - 2026-11$/,
    );
    expect(text(entry.entryDate).slice(0, 10)).toBe('2026-12-07');
    expect(entryLines(entry)).toEqual(payrollEntryLines());
    expect(await ahmedOwes()).toEqual(['1000.00', '1000.00']);
    expect(await get(`/employee-advances/${ctx.w11advance}`)).toMatchObject({
      deducted: '500.00',
    });
  });

  it('W11-8 The month is locked: attendance of أحمد, or of سعيد (Maadi, no salary), on 2026-11-12 -> 400 field date "The payroll of 2026-11 for this branch is POSTED: cancel it first"; deleting a record -> 400 field date; a penalty on 2026-11, the bonus edited, moved or deleted -> 400 field month; 2026-12 stays open. EA-1 cancel -> 400 field status "This advance has installments in 1 POSTED payroll(s): cancel them first"; the payroll PATCH / DELETE / recalculate / post again -> 409; the same month again -> 409; أحمد and كريم deleted -> 400 "Employee is used by 1 payroll(s) and cannot be deleted". Nothing changed', async () => {
    const locked =
      'The payroll of 2026-11 for this branch is POSTED: cancel it first';
    const attendance = await attendanceOf(ctx.w11ahmed);
    const absent = (employeeId: string, date: string) =>
      post('/attendance', {
        date,
        records: [{ employeeId, status: 'ABSENT' }],
      });
    const isLocked = (res: Awaited<ReturnType<typeof post>>, field: string) =>
      expectError(res, 400, 'BAD_REQUEST', field, locked);
    isLocked(await absent(ctx.w11ahmed, '2026-11-12'), 'date');
    isLocked(await absent(ctx.w7driver, '2026-11-12'), 'date');
    const row = list(
      (await get(`/attendance?employeeId=${ctx.w11ahmed}`)).items,
    )[0];
    isLocked(
      await api().delete(`/attendance/${id(row.id)}`, ctx.w11token),
      'date',
    );
    isLocked(
      await post('/employee-adjustments', {
        employeeId: ctx.w11ahmed,
        month: '2026-11',
        type: 'PENALTY',
        amount: 50,
        reason: 'بعد الصرف',
      }),
      'month',
    );
    const bonus = list(
      (await get('/employee-adjustments?month=2026-11&type=BONUS')).items,
    )[0];
    const bonusPath = `/employee-adjustments/${id(bonus.id)}`;
    isLocked(await patch(bonusPath, { amount: 300 }), 'month');
    isLocked(await patch(bonusPath, { month: '2026-12' }), 'month');
    isLocked(await api().delete(bonusPath, ctx.w11token), 'month');
    const december = await absent(ctx.w11ahmed, '2026-12-01');
    expectStatus(december, 201);
    expectStatus(
      await api().delete(
        `/attendance/${id(list(december.body.data.records)[0].id)}`,
        ctx.w11token,
      ),
      200,
    );

    expectError(
      await post(`/employee-advances/${ctx.w11advance}/cancel`),
      400,
      'BAD_REQUEST',
      'status',
      'This advance has installments in 1 POSTED payroll(s): cancel them first',
    );
    const path = `/payrolls/${ctx.w11py1}`;
    for (const res of [
      await patch(path, { notes: 'x' }),
      await api().delete(path, ctx.w11token),
      await post(`${path}/recalculate`),
      await post(`${path}/post`),
    ]) {
      expectError(res, 409, 'INVALID_STATUS', 'status');
    }
    expectError(
      await post('/payrolls', { branchId: ctx.w2branch, month: '2026-11' }),
      409,
      'ALREADY_EXISTS',
      'month',
    );
    for (const employee of [ctx.w11ahmed, ctx.w11kareem]) {
      expectError(
        await api().delete(`/employees/${employee}`, ctx.w11token),
        400,
        'BAD_REQUEST',
        'id',
        'Employee is used by 1 payroll(s) and cannot be deleted',
      );
    }

    expect(await attendanceOf(ctx.w11ahmed)).toEqual(attendance);
    expect(
      list((await get('/employee-adjustments')).items)
        .map((a) => [a.month, a.type, a.amount, a.days])
        .sort(),
    ).toEqual([
      ['2026-11', 'BONUS', '200', null],
      ['2026-11', 'PENALTY', null, '1'],
    ]);
    expect(await ahmedOwes()).toEqual(['1000.00', '1000.00']);
    expect((await get(path)).status).toBe('POSTED');
  });

  it('W11-9 POST /payrolls/:py1/cancel -> 201 CANCELLED, JE-2026-000048 (4431.87) = the mirror of JE-47 on the same date; أحمد owes 1500.00 again, his advance remaining 1500.00; cancel again -> 409; the month is open: أحمد ABSENT on 2026-11-12 -> 201, deleted -> 200; sara -> 403', async () => {
    const path = `/payrolls/${ctx.w11py1}`;
    expectError(
      await api().post(`${path}/cancel`, undefined, ctx.w6sara),
      403,
      'FORBIDDEN',
    );
    const cancelled = await post(`${path}/cancel`);
    expectStatus(cancelled, 201);
    expect(cancelled.body.message).toBe('Payroll cancelled successfully');
    expect(cancelled.body.data).toMatchObject({
      status: 'CANCELLED',
      cancelledByUser: { username: 'admin' },
      journalEntry: { code: 'JE-2026-000047' },
    });
    const original = await get(
      `/journal-entries/${text(cancelled.body.data.journalEntry.id)}`,
    );
    expect(original.status).toBe('CANCELLED');
    const found = list(
      (await get('/journal-entries?sourceType=PY')).items,
    ).find((e) => text(e.code) === 'JE-2026-000048')!;
    const reversal = await get(`/journal-entries/${id(found.id)}`);
    expect([
      reversal.status,
      text(reversal.entryDate).slice(0, 10),
      reversal.totalDebit,
    ]).toEqual(['POSTED', '2026-12-07', '4431.87']);
    expect(entryLines(reversal)).toEqual(
      payrollEntryLines().map(([account, debit, credit, employee]) => [
        account,
        credit,
        debit,
        employee,
      ]),
    );
    expect(await ahmedOwes()).toEqual(['1500.00', '1500.00']);
    expectError(await post(`${path}/cancel`), 409, 'INVALID_STATUS', 'status');

    const open = await post('/attendance', {
      date: '2026-11-12',
      records: [{ employeeId: ctx.w11ahmed, status: 'ABSENT' }],
    });
    expectStatus(open, 201);
    expectStatus(
      await api().delete(
        `/attendance/${id(list(open.body.data.records)[0].id)}`,
        ctx.w11token,
      ),
      200,
    );
    expect(await auditOf('Payroll')).toEqual([
      ['CREATE', 'PY-2026-000001'],
      ...Array<string[]>(9).fill(['UPDATE', 'PY-2026-000001']), // W11-5: 2, W11-6: 1, W11-7: 6
      ['POST', 'PY-2026-000001'],
      ['CANCEL', 'PY-2026-000001'],
    ]);
  });

  it('W11-10 POST /payrolls again for the same branch and month -> 201 PY-2026-000002 (@w11py2) with the same lines and totals (4431.87 / 250.00 / 500.00 / 3681.87), posted -> JE-2026-000049 = the lines of JE-47; أحمد owes 1000.00, his advance remaining 1000.00; بنك مصر 813.13', async () => {
    const created = await post('/payrolls', {
      branchId: ctx.w2branch,
      month: '2026-11',
      payDate: '2026-12-07',
      cashAccountId: ctx.w8bank,
    });
    expectStatus(created, 201);
    const p = created.body.data;
    ctx.w11py2 = id(p.id);
    expect([p.code, p.status]).toEqual(['PY-2026-000002', 'DRAFT']);
    expect(payrollLine(p, ctx.w11ahmed)).toEqual(AHMED_WITH_PENALTY);
    expect(payrollLine(p, ctx.w11kareem)).toEqual(KAREEM_LINE);
    expect(totals(p)).toEqual(['4431.87', '250.00', '500.00', '3681.87']);

    const posted = await post(`/payrolls/${ctx.w11py2}/post`);
    expectStatus(posted, 201);
    expect(posted.body.data).toMatchObject({
      status: 'POSTED',
      journalEntry: { code: 'JE-2026-000049' },
    });
    const entry = await get(
      `/journal-entries/${text(posted.body.data.journalEntry.id)}`,
    );
    expect(entryLines(entry)).toEqual(payrollEntryLines());
    expect(await ahmedOwes()).toEqual(['1000.00', '1000.00']);
    expect((await get(`/accounts/${ctx.w8bank}/ledger`)).closingBalance).toBe(
      '813.13',
    );
    const payrolls = await get('/payrolls?month=2026-11');
    expect(list(payrolls.items).map((x) => [x.code, x.status])).toEqual([
      ['PY-2026-000002', 'POSTED'],
      ['PY-2026-000001', 'CANCELLED'],
    ]);
  });

  it('W11-11 The trial balance to 2026-12-07 -> 200, 24664.11 = 24664.11 (movement 63636.30), every account of the story; GET /accounts/integrity -> ok true, 40 documents (+ EA-1, PY-1, PY-2), the inventory as W10-11 (Maadi 2480.70 / 2480.68); the statement of أحمد: 1500.00 debit (EA-1), 500.00 credit (PY-1), 500.00 debit (its cancel), 500.00 credit (PY-2) -> 1000.00', async () => {
    const d = await get('/accounts/trial-balance?dateTo=2026-12-07');
    expect(
      Object.fromEntries(
        list(d.accounts).map((a) => [
          text(a.code),
          [a.balanceDebit, a.balanceCredit],
        ]),
      ),
    ).toEqual({
      '1101': ['2992.56', '0.00'], // الخزنة الرئيسية (- 1500 EA-1)
      '110201': ['813.13', '0.00'], // بنك مصر (- 3681.87 PY-2)
      '1103': ['4372.17', '0.00'], // العملاء
      '1104': ['2737.06', '0.00'], // المخزون
      '1105': ['222.60', '0.00'], // ضريبة المشتريات
      '110601': ['0.00', '0.00'], // عهدة العربية
      '1107': ['1000.00', '0.00'], // سلف وعهد الموظفين (أحمد)
      '2101': ['0.00', '1483.60'], // الموردين
      '2102': ['0.00', '533.05'], // ضريبة المبيعات
      '2103': ['0.00', '250.00'], // التأمينات الاجتماعية المستحقة
      '3101': ['0.00', '10000.00'], // رأس المال
      '3102': ['0.00', '4930.00'], // أرصدة افتتاحية
      '4101': ['0.00', '7405.00'], // المبيعات
      '4102': ['1505.00', '0.00'], // مردودات المبيعات
      '5101': ['4023.36', '0.00'], // تكلفة البضاعة المباعة
      '5102': ['0.00', '62.46'], // فروق وتسويات المخزون
      '5103': ['421.36', '0.00'], // الهالك والتالف
      '5104': ['400.00', '0.00'], // مصروفات الضمان
      '5201': ['250.00', '0.00'], // مصروفات عامة
      '5202': ['1040.00', '0.00'], // وقود العربيات
      '5203': ['450.00', '0.00'], // صيانة العربيات
      '5207': ['5.00', '0.00'], // مصروفات بنكية
      '5208': ['4431.87', '0.00'], // الرواتب والأجور
    });
    expect([
      d.totals.debit,
      d.totals.credit,
      d.totals.balanceDebit,
      d.totals.balanceCredit,
      d.balanced,
    ]).toEqual(['63636.30', '63636.30', '24664.11', '24664.11', true]);

    const integrity = await get('/accounts/integrity');
    expect(integrity.ok).toBe(true);
    const checks = list(integrity.checks);
    expect(new Set(checks.map((c) => c.ok))).toEqual(new Set([true]));
    const named = (name: string) =>
      checks.find((c) => text(c.name) === name)!.details;
    expect(named('DOCUMENTS_HAVE_ENTRIES').documents).toBe(40); // 38 + PY-1, PY-2
    const maadi = list(named('INVENTORY_VALUE').warehouses).find(
      (w) => text(w.warehouseId) === ctx.w2warehouse,
    )!;
    expect([maadi.ledger, maadi.stockValue]).toEqual(['2480.70', '2480.68']);

    const statement = await get(`/employees/${ctx.w11ahmed}/statement`);
    expect(
      list(statement.lines).map((l) => [l.debit, l.credit, l.balance]),
    ).toEqual([
      ['1500.00', '0.00', '1500.00'], // EA-1, 2026-11-05
      ['0.00', '500.00', '1000.00'], // PY-1
      ['500.00', '0.00', '1500.00'], // its cancel
      ['0.00', '500.00', '1000.00'], // PY-2
    ]);
    expect(statement.closingBalance).toBe('1000.00');
  });
}
