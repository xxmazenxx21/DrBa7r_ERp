/**
 * requests.http "WEEK 7 - THE BIG TEST" (W7-0 ...), step by step, right
 * after Week 6 on the same data: the fleet (الأسطول). "Today" is the fixed
 * clock 2026-12-07 (test/e2e/env.ts), the day of the story.
 * Tokens: w7token (admin, مدير النظام), ctx.w6sara (sara, بياع, Nasr City:
 * vehicles.view since Week 7 Task 1, no vehicles.manage).
 * The steps are added task by task (Task 1: W7-0 ... W7-4, Task 2: W7-5a ...
 * W7-9).
 */
import {
  entriesOf,
  entryLines,
  expectError,
  expectStatus,
  id,
  Json,
  list,
  text,
} from '../app';
import { api, ctx } from '../context';

const PLATE = 'ن ص ر 1234';

/** The balance of an account / custody / supplier as the API shows it (read-only). */
const balanceOf = async (path: string) => {
  const res = await api().get(path, ctx.w7token);
  expectStatus(res, 200);
  return res.body.data.balance;
};

/** How many entries and vehicle expenses there are (W7-9: nothing saved). */
const counts = async () => {
  const entries = await api().get('/journal-entries?pageSize=1', ctx.w7token);
  expectStatus(entries, 200);
  const expenses = await api().get('/vehicle-expenses?pageSize=1', ctx.w7token);
  expectStatus(expenses, 200);
  return [entries.body.data.meta.total, expenses.body.data.meta.total];
};

export function week7(): void {
  it('W7-0 Login as admin -> 201, data.access_token (@w7token), user.role.isSuperAdmin true, 79 permissions', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    const user = res.body.data.user;
    expect(user.role.isSuperAdmin).toBe(true);
    expect(list(user.permissions)).toHaveLength(79);
    ctx.w7token = id(res.body.data.access_token);
  });

  it('W7-1 The driver سعيد محمود (سائق) in Maadi, licence DL-778899 until 2026-12-31 -> 201, code EMP-..., drivingLicenseExpiry 2026-12-31 (@w7driver)', async () => {
    const res = await api().post(
      `/employees/branch/${ctx.w2branch}`,
      {
        fullName: 'سعيد محمود',
        jobTitle: 'سائق',
        drivingLicenseNumber: 'DL-778899',
        drivingLicenseExpiry: '2026-12-31',
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    const d = res.body.data;
    expect(d.code).toMatch(/^EMP-\d{6}$/);
    expect([d.fullName, d.branchId, d.drivingLicenseNumber]).toEqual([
      'سعيد محمود',
      ctx.w2branch,
      'DL-778899',
    ]);
    expect(d.drivingLicenseExpiry).toBe('2026-12-31T00:00:00.000Z');
    ctx.w7driver = id(d.id);
  });

  it(`W7-2 The van "${PLATE}" (ربع نقل, Hyundai 2022, 1500 kg, Maadi, driver سعيد, odometer 50000) -> 201, VEH-..., ACTIVE; warehouse "عربية ${PLATE}" in Maadi; custody 110601 "عهدة عربية ${PLATE}" under acc-1106, isCash, in GET /accounts/cash (@w7vehicle)`, async () => {
    const res = await api().post(
      '/vehicles',
      {
        plateNumber: PLATE,
        name: 'ربع نقل',
        brand: 'Hyundai',
        year: 2022,
        capacityKg: 1500,
        branchId: ctx.w2branch,
        driverId: ctx.w7driver,
        currentOdometer: 50000,
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    const v = res.body.data;
    expect(v.code).toMatch(/^VEH-\d{6}$/);
    expect([
      v.plateNumber,
      v.name,
      v.status,
      v.currentOdometer,
      v.capacityKg,
      v.branchId,
      v.driverId,
    ]).toEqual([
      PLATE,
      'ربع نقل',
      'ACTIVE',
      50000,
      '1500',
      ctx.w2branch,
      ctx.w7driver,
    ]);
    expect([v.warehouse.name, v.warehouse.branchId]).toEqual([
      `عربية ${PLATE}`,
      ctx.w2branch,
    ]);
    expect([v.custodyAccount.code, v.custodyAccount.name]).toEqual([
      '110601',
      `عهدة عربية ${PLATE}`,
    ]);
    ctx.w7vehicle = id(v.id);
    ctx.w7warehouse = id(v.warehouseId);
    ctx.w7custody = id(v.custodyAccountId);

    // read-only checks: the custody account and the cash list
    const acc = await api().get(`/accounts/${ctx.w7custody}`, ctx.w7token);
    expectStatus(acc, 200);
    expect([
      acc.body.data.parentId,
      acc.body.data.isCash,
      acc.body.data.isGroup,
      acc.body.data.type,
    ]).toEqual(['acc-1106', true, false, 'ASSET']);
    const cash = await api().get('/accounts/cash', ctx.w7token);
    expectStatus(cash, 200);
    expect(list(cash.body.data).map((a) => a.code)).toContain(
      '110601' as unknown as Json,
    );
  });

  it('W7-3a Its licence (VEHICLE_LICENSE RT-55120, expires 2027-06-30) -> 201', async () => {
    const res = await api().post(
      `/vehicles/${ctx.w7vehicle}/documents`,
      {
        type: 'VEHICLE_LICENSE',
        number: 'RT-55120',
        expiryDate: '2027-06-30',
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect([res.body.data.type, res.body.data.expiryDate]).toEqual([
      'VEHICLE_LICENSE',
      '2027-06-30T00:00:00.000Z',
    ]);
  });

  it('W7-3b Its insurance (INSURANCE INS-9031, expires 2026-12-20) -> 201; GET /vehicles/:id -> 2 documents (the insurance first), custodyBalance "0.00", stock []', async () => {
    const res = await api().post(
      `/vehicles/${ctx.w7vehicle}/documents`,
      { type: 'INSURANCE', number: 'INS-9031', expiryDate: '2026-12-20' },
      ctx.w7token,
    );
    expectStatus(res, 201);

    const one = await api().get(`/vehicles/${ctx.w7vehicle}`, ctx.w7token);
    expectStatus(one, 200);
    const v = one.body.data;
    expect(
      list(v.documents).map((d) => [d.type, d.number, d.expiryDate]),
    ).toEqual([
      ['INSURANCE', 'INS-9031', '2026-12-20T00:00:00.000Z'],
      ['VEHICLE_LICENSE', 'RT-55120', '2027-06-30T00:00:00.000Z'],
    ]);
    expect(v.custodyBalance).toBe('0.00');
    expect(list(v.stock)).toEqual([]);
    expect(v.driver.fullName).toBe('سعيد محمود');
  });

  it('W7-4 sara (بياع, Nasr City): GET /vehicles -> 200 []; GET /vehicles/:id -> 404; POST /vehicles -> 403 FORBIDDEN', async () => {
    const all = await api().get('/vehicles', ctx.w6sara);
    expectStatus(all, 200);
    expect(list(all.body.data)).toEqual([]);

    const one = await api().get(`/vehicles/${ctx.w7vehicle}`, ctx.w6sara);
    expectError(one, 404, 'NOT_FOUND');

    const create = await api().post(
      '/vehicles',
      { plateNumber: 'س ا ر 1', name: 'test', branchId: ctx.w3nasrBranch },
      ctx.w6sara,
    );
    expectError(create, 403, 'FORBIDDEN');
  });

  it('W7-5a The morning custody (عهدة الصبح): PV 500 from the cash box 1101 to the custody 110601, "عهدة سعيد" -> 201, PV-2026-000003 DRAFT (@w7pv)', async () => {
    const res = await api().post(
      '/payment-vouchers',
      {
        voucherDate: '2026-12-07',
        branchId: ctx.w2branch,
        cashAccountId: 'acc-1101',
        partyType: 'ACCOUNT',
        accountId: ctx.w7custody,
        amount: 500,
        notes: 'عهدة سعيد',
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    const d = res.body.data;
    expect([d.code, d.status, d.amount, d.account.code, d.employee]).toEqual([
      'PV-2026-000003',
      'DRAFT',
      '500',
      '110601',
      null,
    ]);
    ctx.w7pv = id(d.id);
  });

  it('W7-5b Post it -> POSTED, JE-2026-000019: 110601 Dr 500 / 1101 Cr 500; the custody 500.00', async () => {
    const res = await api().post(
      `/payment-vouchers/${ctx.w7pv}/post`,
      undefined,
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect([res.body.data.status, res.body.data.journalEntry.code]).toEqual([
      'POSTED',
      'JE-2026-000019',
    ]);
    const [entry] = await entriesOf(api(), 'PV-2026-000003', ctx.w7token);
    expect(entryLines(entry)).toEqual(['110601 Dr 500', '1101 Cr 500']);
    const van = await api().get(`/vehicles/${ctx.w7vehicle}`, ctx.w7token);
    expectStatus(van, 200);
    expect(van.body.data.custodyBalance).toBe('500.00');
  });

  it('W7-6a Fuel (بنزين) 50 L for 650 from the cash box, odometer 50000 -> 201, VX-2026-000001 DRAFT, branch Maadi, driver سعيد (@w7fuel)', async () => {
    const res = await api().post(
      '/vehicle-expenses',
      {
        vehicleId: ctx.w7vehicle,
        expenseDate: '2026-12-07',
        type: 'FUEL',
        amount: 650,
        liters: 50,
        odometer: 50000,
        cashAccountId: 'acc-1101',
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    const d = res.body.data;
    expect([
      d.code,
      d.status,
      d.type,
      d.amount,
      d.liters,
      d.odometer,
      d.branchId,
    ]).toEqual([
      'VX-2026-000001',
      'DRAFT',
      'FUEL',
      '650',
      '50',
      50000,
      ctx.w2branch,
    ]);
    expect([
      d.vehicle.plateNumber,
      d.driver.fullName,
      d.cashAccount.code,
      d.supplier,
      d.journalEntry,
    ]).toEqual([PLATE, 'سعيد محمود', '1101', null, null]);
    ctx.w7fuel = id(d.id);
  });

  it('W7-6b Post it -> POSTED, JE-2026-000020: 5202 Dr 650 (the van) / 1101 Cr 650; odometer 50000', async () => {
    const res = await api().post(
      `/vehicle-expenses/${ctx.w7fuel}/post`,
      undefined,
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect([res.body.data.status, res.body.data.journalEntry.code]).toEqual([
      'POSTED',
      'JE-2026-000020',
    ]);
    const [entry] = await entriesOf(api(), 'VX-2026-000001', ctx.w7token);
    expect([
      entry.sourceType,
      entry.entryDate,
      entry.branchId,
      entry.description,
    ]).toEqual([
      'VX',
      '2026-12-07T00:00:00.000Z',
      ctx.w2branch,
      `مصروف عربية VX-2026-000001 - ${PLATE} - بنزين`,
    ]);
    expect(entryLines(entry)).toEqual(['5202 Dr 650', '1101 Cr 650']);
    expect(list(entry.lines).map((l) => l.vehicle)).toEqual([
      { id: ctx.w7vehicle, plateNumber: PLATE },
      null,
    ]);
    const van = await api().get(`/vehicles/${ctx.w7vehicle}`, ctx.w7token);
    expect(van.body.data.currentOdometer).toBe(50000);
  });

  it('W7-7 The supplier "ورشة الأمانة" -> 201 (@w7workshop)', async () => {
    const res = await api().post(
      '/supplier',
      { name: 'ورشة الأمانة' },
      ctx.w7token,
    );
    expectStatus(res, 201);
    ctx.w7workshop = id(res.body.data.id);
  });

  it('W7-8a Maintenance (تغيير زيت وفلتر) 450 on credit to the workshop, odometer 50000, next service at 50500 km -> 201, VX-2026-000002 DRAFT (@w7maintenance)', async () => {
    const res = await api().post(
      '/vehicle-expenses',
      {
        vehicleId: ctx.w7vehicle,
        expenseDate: '2026-12-07',
        type: 'MAINTENANCE',
        amount: 450,
        odometer: 50000,
        nextServiceKm: 50500,
        supplierId: ctx.w7workshop,
        notes: 'تغيير زيت وفلتر',
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    const d = res.body.data;
    expect([
      d.code,
      d.status,
      d.nextServiceKm,
      d.liters,
      d.cashAccount,
      d.supplier.name,
    ]).toEqual(['VX-2026-000002', 'DRAFT', 50500, null, null, 'ورشة الأمانة']);
    ctx.w7maintenance = id(d.id);
  });

  it('W7-8b Post it -> POSTED, JE-2026-000021: 5203 Dr 450 (the van) / 2101 Cr 450 (the workshop); the workshop 450.00, cash 1101 8150.88', async () => {
    const res = await api().post(
      `/vehicle-expenses/${ctx.w7maintenance}/post`,
      undefined,
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect([res.body.data.status, res.body.data.journalEntry.code]).toEqual([
      'POSTED',
      'JE-2026-000021',
    ]);
    const [entry] = await entriesOf(api(), 'VX-2026-000002', ctx.w7token);
    expect(entryLines(entry)).toEqual(['5203 Dr 450', '2101 Cr 450']);
    expect(list(entry.lines).map((l) => [l.vehicleId, l.supplierId])).toEqual([
      [ctx.w7vehicle, null],
      [null, ctx.w7workshop],
    ]);
    expect(await balanceOf(`/supplier/${ctx.w7workshop}`)).toBe('450.00');
    expect(await balanceOf('/accounts/acc-1101')).toBe('8150.88');
  });

  it('W7-9 (a) FUEL without liters -> 400 field liters; (b) a manual draft whose line 0 is on 1101 with vehicleId -> 400 BAD_REQUEST lines.0.vehicleId; nothing saved; total debit = total credit, integrity ok', async () => {
    const before = await counts();

    const fuel = await api().post(
      '/vehicle-expenses',
      {
        vehicleId: ctx.w7vehicle,
        expenseDate: '2026-12-07',
        type: 'FUEL',
        amount: 100,
        odometer: 50000,
        cashAccountId: 'acc-1101',
      },
      ctx.w7token,
    );
    expectError(fuel, 400, 'VALIDATION_FAILED', 'liters');

    const entry = await api().post(
      '/journal-entries',
      {
        entryDate: '2026-12-07',
        description: 'قيد غلط',
        lines: [
          { accountId: 'acc-1101', debit: 100, vehicleId: ctx.w7vehicle },
          { accountId: 'acc-3101', credit: 100 },
        ],
      },
      ctx.w7token,
    );
    expectError(
      entry,
      400,
      'BAD_REQUEST',
      'lines.0.vehicleId',
      'vehicleId is only allowed on an expense account',
    );

    expect(await counts()).toEqual(before);

    // read-only checks: the books after Task 2
    const integrity = await api().get('/accounts/integrity', ctx.w7token);
    expectStatus(integrity, 200);
    expect(integrity.body.data.ok).toBe(true);
    const checks = new Map(
      list(integrity.body.data.checks).map((c) => [text(c.name), c.details]),
    );
    expect(checks.get('LEDGER_BALANCED')!.difference).toBe('0.00');
    expect(checks.get('PARTY_LINES')).toEqual({
      customersLinesWithoutCustomerId: 0,
      suppliersLinesWithoutSupplierId: 0,
      inventoryLinesWithoutWarehouseId: 0,
      employeeLinesWithoutEmployeeId: 0,
      vehicleLinesOnNonExpenseAccounts: 0,
    });
  });
}
