/**
 * requests.http "WEEK 7 - THE BIG TEST" (W7-0 ...), step by step, right
 * after Week 6 on the same data: the fleet (الأسطول). "Today" is the fixed
 * clock 2026-12-07 (test/e2e/env.ts), the day of the story.
 * Tokens: w7token (admin, مدير النظام), ctx.w6sara (sara, بياع, Nasr City:
 * vehicles.view since Week 7 Task 1, no vehicles.manage).
 * The steps are added task by task (Task 1: W7-0 ... W7-4, Task 2: W7-5a ...
 * W7-9, Task 3: W7-10 ... W7-21, Task 4: W7-22 ... W7-30, the end).
 */
import {
  entriesOf,
  entryLines,
  expectError,
  expectStatus,
  id,
  itemCard,
  Json,
  lastMovement,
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

/** [quantity, avgCost] of a product in a warehouse (read-only). */
const stockOf = async (productId: string, warehouseId: string) => {
  const card = await itemCard(api(), productId, warehouseId, ctx.w7token);
  return [card.quantity, card.avgCost];
};

/** [product name, quantity] of every line of a load / unload / van stock. */
const goods = (lines: Json, key = 'quantity') =>
  list(lines)
    .map((l) => [text(l.product.name), text(l[key])])
    .sort();

/** Every cost-like key inside a value (the day's summary must have none). */
const costKeys = (value: unknown): string[] =>
  value !== null && typeof value === 'object'
    ? Object.entries(value).flatMap(([key, v]) => [
        ...(/cost|profit|margin|stockValue/i.test(key) ? [key] : []),
        ...costKeys(v),
      ])
    : [];

export function week7(): void {
  it('W7-0 Login as admin -> 201, data.access_token (@w7token), user.role.isSuperAdmin true, 102 permissions (79 before Week 8 Task 1, 92 before Week 10 Task 1, 96 before Week 11 Prompt 1)', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    const user = res.body.data.user;
    expect(user.role.isSuperAdmin).toBe(true);
    expect(list(user.permissions)).toHaveLength(102); // 79 before Week 8 Task 1, 92 before Week 10 Task 1, 96 before Week 11 Prompt 1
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

  it('W7-10 Open the day (فتح اليومية) 2026-12-07, odometer 50000 -> 201, VD-2026-000001 DRAFT, driver سعيد (from the van), branch Maadi (@w7day)', async () => {
    const res = await api().post(
      '/vehicle-days',
      {
        vehicleId: ctx.w7vehicle,
        dayDate: '2026-12-07',
        odometerStart: 50000,
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    const d = res.body.data;
    expect([
      d.code,
      d.status,
      d.dayDate,
      d.driver.fullName,
      d.branchId,
      d.vehicle.plateNumber,
    ]).toEqual([
      'VD-2026-000001',
      'DRAFT',
      '2026-12-07T00:00:00.000Z',
      'سعيد محمود',
      ctx.w2branch,
      PLATE,
    ]);
    ctx.w7day = id(d.id);
  });

  it('W7-11a Loading (تحميل): transfer Maadi -> the van, 3 cartons of فرشة + 20 معجون نعناع -> 201, ST-2026-000002 DRAFT (@w7load)', async () => {
    const paste = await api().get(
      '/products/barcode/6221000000031',
      ctx.w7token,
    );
    expectStatus(paste, 200);
    ctx.w7paste = id(paste.body.data.product.id);
    const res = await api().post(
      '/stock-transfers',
      {
        transferDate: '2026-12-07',
        fromWarehouseId: ctx.w2warehouse,
        toWarehouseId: ctx.w7warehouse,
        lines: [
          {
            productId: ctx.w2brush,
            itemUnitId: ctx.w2carton,
            quantity: 3,
          },
          { productId: ctx.w7paste, itemUnitId: ctx.w2piece, quantity: 20 },
        ],
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect([res.body.data.code, res.body.data.status]).toEqual([
      'ST-2026-000002',
      'DRAFT',
    ]);
    ctx.w7load = id(res.body.data.id);
  });

  it('W7-11b Post it -> POSTED, JE-2026-000022: 1104 (the van) Dr 884.54 / 1104 (Maadi) Cr 884.54; the van: فرشة 36 @ 10.6818, معجون 20 @ 25; Maadi: فرشة 37, معجون 20', async () => {
    const res = await api().post(
      `/stock-transfers/${ctx.w7load}/post`,
      undefined,
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    const [entry] = await entriesOf(api(), 'ST-2026-000002', ctx.w7token);
    expect(entry.code).toBe('JE-2026-000022');
    expect(entryLines(entry)).toEqual(['1104 Dr 884.54', '1104 Cr 884.54']);
    expect(list(entry.lines).map((l) => l.warehouseId)).toEqual([
      ctx.w7warehouse,
      ctx.w2warehouse,
    ]);
    expect(await stockOf(ctx.w2brush, ctx.w7warehouse)).toEqual([
      '36',
      '10.6818',
    ]);
    expect(await stockOf(ctx.w7paste, ctx.w7warehouse)).toEqual(['20', '25']);
    expect((await stockOf(ctx.w2brush, ctx.w2warehouse))[0]).toBe('37');
    expect((await stockOf(ctx.w7paste, ctx.w2warehouse))[0]).toBe('20');
  });

  it('W7-12 The customer "سوبر ماركت النور" -> 201 (@w7customer)', async () => {
    const res = await api().post(
      '/customer',
      { name: 'سوبر ماركت النور' },
      ctx.w7token,
    );
    expectStatus(res, 201);
    ctx.w7customer = id(res.body.data.id);
  });

  it('W7-13a The van sale: النور, CREDIT, 2 cartons x 180 + 10 معجون x 35, tax 14%, paid 500, from the van -> 201, SI-2026-000005 DRAFT, 710.00 / 99.40 / 809.40 (@w7vanInvoice)', async () => {
    const res = await api().post(
      '/sales-invoices',
      {
        invoiceDate: '2026-12-07',
        paymentType: 'CREDIT',
        customerId: ctx.w7customer,
        branchId: ctx.w2branch,
        warehouseId: ctx.w7warehouse,
        taxPercent: 14,
        paidAmount: 500,
        lines: [
          {
            productId: ctx.w2brush,
            itemUnitId: ctx.w2carton,
            quantity: 2,
            unitPrice: 180,
          },
          {
            productId: ctx.w7paste,
            itemUnitId: ctx.w2piece,
            quantity: 10,
            unitPrice: 35,
          },
        ],
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    const d = res.body.data;
    expect([d.code, d.status, d.subTotal, d.taxValue, d.netTotal]).toEqual([
      'SI-2026-000005',
      'DRAFT',
      '710',
      '99.4',
      '809.4',
    ]);
    ctx.w7vanInvoice = id(d.id);
  });

  it('W7-13b Post it -> POSTED, totalCost 506.36, grossProfit 203.64; JE-2026-000023: 7 lines, 1815.76 each side, the 500 paid on the custody 110601 (not 1101)', async () => {
    const res = await api().post(
      `/sales-invoices/${ctx.w7vanInvoice}/post`,
      undefined,
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    const one = await api().get(
      `/sales-invoices/${ctx.w7vanInvoice}`,
      ctx.w7token,
    );
    expectStatus(one, 200);
    expect([one.body.data.totalCost, one.body.data.grossProfit]).toEqual([
      '506.36',
      '203.64',
    ]);
    const [entry] = await entriesOf(api(), 'SI-2026-000005', ctx.w7token);
    expect([entry.code, entry.totalDebit, entry.totalCredit]).toEqual([
      'JE-2026-000023',
      '1815.76',
      '1815.76',
    ]);
    const lines = entryLines(entry);
    expect(lines).toHaveLength(7);
    expect(lines).toContain('110601 Dr 500');
    expect(lines.filter((l) => l.startsWith('1101 '))).toEqual([]);
  });

  it('W7-14a Collection (تحصيل): RV 300 from صيدلية الشفاء into the custody 110601 -> 201, RV-2026-000002 DRAFT (@w7rv)', async () => {
    const res = await api().post(
      '/receipt-vouchers',
      {
        voucherDate: '2026-12-07',
        branchId: ctx.w2branch,
        cashAccountId: ctx.w7custody,
        partyType: 'CUSTOMER',
        customerId: ctx.w3customer,
        amount: 300,
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect([res.body.data.code, res.body.data.status]).toEqual([
      'RV-2026-000002',
      'DRAFT',
    ]);
    ctx.w7rv = id(res.body.data.id);
  });

  it('W7-14b Post it -> POSTED, JE-2026-000024: 110601 Dr 300 / 1103 Cr 300; الشفاء 559.52', async () => {
    const res = await api().post(
      `/receipt-vouchers/${ctx.w7rv}/post`,
      undefined,
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect([res.body.data.status, res.body.data.journalEntry.code]).toEqual([
      'POSTED',
      'JE-2026-000024',
    ]);
    const [entry] = await entriesOf(api(), 'RV-2026-000002', ctx.w7token);
    expect(entryLines(entry)).toEqual(['110601 Dr 300', '1103 Cr 300']);
    expect(await balanceOf(`/customer/${ctx.w3customer}`)).toBe('559.52');
  });

  it('W7-15 The delivery: SI-2026-000003 of صيدلية الشفاء, delivered -> 200, one delivery', async () => {
    const res = await api().put(
      `/vehicle-days/${ctx.w7day}/deliveries`,
      { deliveries: [{ salesInvoiceId: ctx.w4invoice, delivered: true }] },
      ctx.w7token,
    );
    expectStatus(res, 200);
    expect(
      list(res.body.data.deliveries).map((d) => [
        d.salesInvoice.code,
        d.salesInvoice.customer.name,
        d.delivered,
      ]),
    ).toEqual([['SI-2026-000003', 'صيدلية الشفاء', true]]);
  });

  it('W7-16a Fuel again: 30 L for 390 from the custody, odometer 50240 -> 201, VX-2026-000003 DRAFT (@w7fuel2)', async () => {
    const res = await api().post(
      '/vehicle-expenses',
      {
        vehicleId: ctx.w7vehicle,
        expenseDate: '2026-12-07',
        type: 'FUEL',
        amount: 390,
        liters: 30,
        odometer: 50240,
        cashAccountId: ctx.w7custody,
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect([res.body.data.code, res.body.data.status]).toEqual([
      'VX-2026-000003',
      'DRAFT',
    ]);
    ctx.w7fuel2 = id(res.body.data.id);
  });

  it('W7-16b Post it -> POSTED, JE-2026-000025: 5202 Dr 390 / 110601 Cr 390; the odometer 50240', async () => {
    const res = await api().post(
      `/vehicle-expenses/${ctx.w7fuel2}/post`,
      undefined,
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect([res.body.data.status, res.body.data.journalEntry.code]).toEqual([
      'POSTED',
      'JE-2026-000025',
    ]);
    const [entry] = await entriesOf(api(), 'VX-2026-000003', ctx.w7token);
    expect(entryLines(entry)).toEqual(['5202 Dr 390', '110601 Cr 390']);
    const van = await api().get(`/vehicles/${ctx.w7vehicle}`, ctx.w7token);
    expect(van.body.data.currentOdometer).toBe(50240);
  });

  it('W7-17a Count the van (جرد): SC-2026-000002 DRAFT, lines فرشة 12 and معجون نعناع 10 (@w7count)', async () => {
    const res = await api().post(
      '/stock-counts',
      { countDate: '2026-12-07', warehouseId: ctx.w7warehouse },
      ctx.w7token,
    );
    expectStatus(res, 201);
    const c = res.body.data;
    expect([c.code, c.status]).toEqual(['SC-2026-000002', 'DRAFT']);
    expect(goods(c.lines, 'systemQuantity')).toEqual([
      ['فرشة', '12'],
      ['معجون نعناع', '10'],
    ]);
    ctx.w7count = id(c.id);
  });

  it('W7-17b Type the count: فرشة 11 (one is missing), معجون 10 -> 200', async () => {
    const count = await api().get(`/stock-counts/${ctx.w7count}`, ctx.w7token);
    expectStatus(count, 200);
    const res = await api().patch(
      `/stock-counts/${ctx.w7count}/lines`,
      {
        lines: list(count.body.data.lines).map((l) => ({
          lineId: id(l.id),
          countedQuantity: text(l.productId) === ctx.w2brush ? 11 : 10,
        })),
      },
      ctx.w7token,
    );
    expectStatus(res, 200);
    expect(goods(res.body.data.lines, 'countedQuantity')).toEqual([
      ['فرشة', '11'],
      ['معجون نعناع', '10'],
    ]);
  });

  it('W7-17c Post the count -> POSTED, ADJUSTMENT -1 فرشة; JE-2026-000026: 5102 Dr 10.68 / 1104 (the van) Cr 10.68', async () => {
    const res = await api().post(
      `/stock-counts/${ctx.w7count}/post`,
      undefined,
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    const m = lastMovement(
      await itemCard(api(), ctx.w2brush, ctx.w7warehouse, ctx.w7token),
    );
    expect([m.type, m.quantity, m.sourceCode]).toEqual([
      'ADJUSTMENT',
      '-1',
      'SC-2026-000002',
    ]);
    const [entry] = await entriesOf(api(), 'SC-2026-000002', ctx.w7token);
    expect(entry.code).toBe('JE-2026-000026');
    expect(entryLines(entry)).toEqual(['5102 Dr 10.68', '1104 Cr 10.68']);
    expect(list(entry.lines)[1].warehouseId).toBe(ctx.w7warehouse);
  });

  it('W7-18a Unloading (تفريغ): transfer the van -> Maadi, 11 فرشة + 10 معجون -> 201, ST-2026-000003 DRAFT (@w7unload)', async () => {
    const res = await api().post(
      '/stock-transfers',
      {
        transferDate: '2026-12-07',
        fromWarehouseId: ctx.w7warehouse,
        toWarehouseId: ctx.w2warehouse,
        lines: [
          { productId: ctx.w2brush, itemUnitId: ctx.w2piece, quantity: 11 },
          { productId: ctx.w7paste, itemUnitId: ctx.w2piece, quantity: 10 },
        ],
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect([res.body.data.code, res.body.data.status]).toEqual([
      'ST-2026-000003',
      'DRAFT',
    ]);
    ctx.w7unload = id(res.body.data.id);
  });

  it('W7-18b Post it -> POSTED, JE-2026-000027 367.50; the van is empty (its inventory 0.00); Maadi: فرشة 48, معجون 30', async () => {
    const res = await api().post(
      `/stock-transfers/${ctx.w7unload}/post`,
      undefined,
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    const [entry] = await entriesOf(api(), 'ST-2026-000003', ctx.w7token);
    expect([entry.code, entry.totalDebit]).toEqual(['JE-2026-000027', '367.5']);
    expect((await stockOf(ctx.w2brush, ctx.w2warehouse))[0]).toBe('48');
    expect((await stockOf(ctx.w7paste, ctx.w2warehouse))[0]).toBe('30');
    const van = await api().get(`/vehicles/${ctx.w7vehicle}`, ctx.w7token);
    expect(list(van.body.data.stock)).toEqual([]);
    // the van's inventory value in the ledger
    const integrity = await api().get('/accounts/integrity', ctx.w7token);
    const value = list(integrity.body.data.checks).find(
      (c) => text(c.name) === 'INVENTORY_VALUE',
    );
    const row = list(value!.details.warehouses).find(
      (w) => text(w.warehouseId) === ctx.w7warehouse,
    );
    expect([row?.ledger, row?.difference]).toEqual(['0.00', '0.00']);
  });

  it('W7-19 The day so far: loads, unloads, sales, counts, deliveries, custody 0.00 + 1300.00 - 390.00 = expected 910.00, vanStock [], km null; no cost key in it', async () => {
    const res = await api().get(`/vehicle-days/${ctx.w7day}`, ctx.w7token);
    expectStatus(res, 200);
    expect(res.body.data.status).toBe('DRAFT');
    expect(res.body.data.journalEntry).toBeNull();
    const s = res.body.data.summary;

    expect(list(s.loads).map((t) => [t.code, goods(t.lines)])).toEqual([
      [
        'ST-2026-000002',
        [
          ['فرشة', '36'],
          ['معجون نعناع', '20'],
        ],
      ],
    ]);
    expect(list(s.unloads).map((t) => [t.code, goods(t.lines)])).toEqual([
      [
        'ST-2026-000003',
        [
          ['فرشة', '11'],
          ['معجون نعناع', '10'],
        ],
      ],
    ]);
    expect([
      s.sales.count,
      s.sales.netTotal,
      s.sales.paid,
      s.sales.remaining,
    ]).toEqual([1, '809.40', '500.00', '309.40']);
    expect(
      list(s.sales.invoices).map((i) => [
        i.code,
        i.customer.name,
        i.netTotal,
        i.paid,
      ]),
    ).toEqual([['SI-2026-000005', 'سوبر ماركت النور', '809.40', '500.00']]);
    expect(s.returns).toEqual({
      count: 0,
      netTotal: '0.00',
      refund: '0.00',
      returns: [],
    });
    expect(
      list(s.counts).map((c) => [c.code, goods(c.lines, 'difference')]),
    ).toEqual([['SC-2026-000002', [['فرشة', '-1']]]]);
    expect(
      list(s.deliveries).map((d) => [
        d.code,
        d.customer.name,
        d.netTotal,
        d.delivered,
      ]),
    ).toEqual([['SI-2026-000003', 'صيدلية الشفاء', '779.76', true]]);

    expect(s.custody.opening).toBe('0.00');
    expect(
      list(s.custody.lines).map((l) => [
        l.sourceType,
        l.sourceCode,
        l.in,
        l.out,
      ]),
    ).toEqual([
      ['PV', 'PV-2026-000003', '500.00', '0.00'],
      ['SI', 'SI-2026-000005', '500.00', '0.00'],
      ['RV', 'RV-2026-000002', '300.00', '0.00'],
      ['VX', 'VX-2026-000003', '0.00', '390.00'],
    ]);
    expect([s.custody.in, s.custody.out, s.custody.expected]).toEqual([
      '1300.00',
      '390.00',
      '910.00',
    ]);
    expect(list(s.vanStock)).toEqual([]);
    expect(s.km).toBeNull();
    expect(s.driverCharge).toBe('0.00');
    expect(costKeys(s)).toEqual([]);
  });

  it('W7-20a The end of the day: odometer 50240, handed in 900, goods shortage 10.68 on the driver -> 200, still DRAFT', async () => {
    const res = await api().patch(
      `/vehicle-days/${ctx.w7day}`,
      { odometerEnd: 50240, handedAmount: 900, goodsShortageAmount: 10.68 },
      ctx.w7token,
    );
    expectStatus(res, 200);
    const d = res.body.data;
    expect([
      d.status,
      d.odometerEnd,
      d.handedAmount,
      d.goodsShortageAmount,
      d.expectedAmount,
      d.cashShortage,
    ]).toEqual(['DRAFT', 50240, '900', '10.68', null, null]);
  });

  it('W7-20b Close the day (قفل اليومية) -> POSTED, expected 910.00, shortage 10.00, km 240, driverCharge 20.68; JE-2026-000028: 1101 Dr 900, 110601 Cr 910, 1107 (سعيد) Dr 10 + Dr 10.68, 5102 Cr 10.68 = 920.68; the custody 0.00, سعيد 20.68', async () => {
    const res = await api().post(
      `/vehicle-days/${ctx.w7day}/post`,
      undefined,
      ctx.w7token,
    );
    expectStatus(res, 201);
    const d = res.body.data;
    expect([
      d.status,
      d.expectedAmount,
      d.cashShortage,
      d.summary.custody.expected,
      d.summary.km,
      d.summary.driverCharge,
      d.journalEntry.code,
    ]).toEqual([
      'POSTED',
      '910',
      '10',
      '910.00',
      240,
      '20.68',
      'JE-2026-000028',
    ]);
    // the custody part doesn't list the day's own settlement
    expect([d.summary.custody.in, d.summary.custody.out]).toEqual([
      '1300.00',
      '390.00',
    ]);

    const [entry] = await entriesOf(api(), 'VD-2026-000001', ctx.w7token);
    expect([
      entry.code,
      entry.sourceType,
      entry.entryDate,
      entry.branchId,
      entry.description,
      entry.totalDebit,
      entry.totalCredit,
    ]).toEqual([
      'JE-2026-000028',
      'VD',
      '2026-12-07T00:00:00.000Z',
      ctx.w2branch,
      `يومية عربية VD-2026-000001 - ${PLATE} - سعيد محمود`,
      '920.68',
      '920.68',
    ]);
    expect(entryLines(entry)).toEqual([
      '1101 Dr 900',
      '110601 Cr 910',
      '1107 Dr 10',
      '1107 Dr 10.68',
      '5102 Cr 10.68',
    ]);
    expect(
      list(entry.lines).map((l) => [
        l.employee?.fullName ?? null,
        l.branchId,
        l.description,
      ]),
    ).toEqual([
      [null, ctx.w2branch, entry.description],
      [null, ctx.w2branch, entry.description],
      ['سعيد محمود', ctx.w2branch, 'عجز نقدية'],
      ['سعيد محمود', ctx.w2branch, 'عجز بضاعة'],
      [null, ctx.w2branch, 'عجز بضاعة على السواق'],
    ]);

    const van = await api().get(`/vehicles/${ctx.w7vehicle}`, ctx.w7token);
    expect([
      van.body.data.custodyBalance,
      van.body.data.currentOdometer,
    ]).toEqual(['0.00', 50240]);
    expect(await balanceOf('/accounts/acc-1107')).toBe('20.68');
    expect(await balanceOf('/accounts/acc-5102')).toBe('32.04');
  });

  it('W7-21 (a) Close it again -> 409 INVALID_STATUS; (b) another day on 2026-12-07 -> 400 BAD_REQUEST dayDate; total debit = total credit, integrity ok', async () => {
    const again = await api().post(
      `/vehicle-days/${ctx.w7day}/post`,
      undefined,
      ctx.w7token,
    );
    expectError(again, 409, 'INVALID_STATUS', 'status');

    const same = await api().post(
      '/vehicle-days',
      { vehicleId: ctx.w7vehicle, dayDate: '2026-12-07' },
      ctx.w7token,
    );
    expectError(
      same,
      400,
      'BAD_REQUEST',
      'dayDate',
      'The vehicle already has a day on 2026-12-07 (VD-2026-000001)',
    );

    // read-only checks: the books after Task 3
    const integrity = await api().get('/accounts/integrity', ctx.w7token);
    expectStatus(integrity, 200);
    expect(integrity.body.data.ok).toBe(true);
    const checks = new Map(
      list(integrity.body.data.checks).map((c) => [text(c.name), c.details]),
    );
    expect(checks.get('LEDGER_BALANCED')!.difference).toBe('0.00');
    // the 11 of W5-24 + PV, VX x 3, ST x 2, SI, RV, SC, VD
    expect(checks.get('DOCUMENTS_HAVE_ENTRIES')!.documents).toBe(21);
    expect(checks.get('INVENTORY_VALUE')!.total.difference).toBe('0.01');
  });

  it('W7-22 The drivers who owe us -> 200, one row: سعيد محمود · المعادي · 20.68, total 20.68', async () => {
    const res = await api().get('/reports/fleet-drivers', ctx.w7token);
    expectStatus(res, 200);
    const d = res.body.data;
    expect(d.filters).toEqual({ asOf: '2026-12-07', branchId: null });
    expect(
      list(d.rows).map((r) => [
        r.employee.id,
        r.employee.fullName,
        r.branch.id,
        r.balance,
      ]),
    ).toEqual([[ctx.w7driver, 'سعيد محمود', ctx.w2branch, '20.68']]);
    expect(d.total).toBe('20.68');

    // the day before the settlement nobody owed anything
    const before = await api().get(
      '/reports/fleet-drivers?asOf=2026-12-06',
      ctx.w7token,
    );
    expectStatus(before, 200);
    expect([before.body.data.rows, before.body.data.total]).toEqual([
      [],
      '0.00',
    ]);
  });

  it('W7-23 His statement (كشف حساب الموظف) -> 200, 2 lines of VD-2026-000001 (JE-2026-000028): debit 10.00 -> 10.00 "عجز نقدية", debit 10.68 -> 20.68 "عجز بضاعة"; closingBalance 20.68', async () => {
    const res = await api().get(
      `/employees/${ctx.w7driver}/statement`,
      ctx.w7token,
    );
    expectStatus(res, 200);
    const d = res.body.data;
    expect([d.employee.id, d.employee.fullName]).toEqual([
      ctx.w7driver,
      'سعيد محمود',
    ]);
    expect(
      list(d.lines).map((l) => [
        l.sourceType,
        l.sourceCode,
        l.entryCode,
        l.debit,
        l.credit,
        l.balance,
        l.description,
      ]),
    ).toEqual([
      [
        'VD',
        'VD-2026-000001',
        'JE-2026-000028',
        '10.00',
        '0.00',
        '10.00',
        'عجز نقدية',
      ],
      [
        'VD',
        'VD-2026-000001',
        'JE-2026-000028',
        '10.68',
        '0.00',
        '20.68',
        'عجز بضاعة',
      ],
    ]);
    expect([
      d.openingBalance,
      d.totalDebit,
      d.totalCredit,
      d.closingBalance,
    ]).toEqual(['0.00', '20.68', '0.00', '20.68']);
    expect(await balanceOf(`/employees/${ctx.w7driver}`)).toBe('20.68');
  });

  it('W7-24a He pays it back: RV 20.68 into acc-1101, partyType EMPLOYEE -> 201, RV-2026-000003 DRAFT (@w7repay)', async () => {
    const res = await api().post(
      '/receipt-vouchers',
      {
        voucherDate: '2026-12-07',
        branchId: ctx.w2branch,
        cashAccountId: 'acc-1101',
        partyType: 'EMPLOYEE',
        employeeId: ctx.w7driver,
        amount: 20.68,
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect([res.body.data.code, res.body.data.status]).toEqual([
      'RV-2026-000003',
      'DRAFT',
    ]);
    ctx.w7repay = id(res.body.data.id);
  });

  it('W7-24b Post it -> 201 POSTED, JE-2026-000029: 1101 Dr 20.68 / 1107 (سعيد) Cr 20.68; GET /employees/:id balance "0.00", no driver owes anything', async () => {
    const res = await api().post(
      `/receipt-vouchers/${ctx.w7repay}/post`,
      undefined,
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    const [entry] = await entriesOf(api(), 'RV-2026-000003', ctx.w7token);
    expect(entry.code).toBe('JE-2026-000029');
    expect(entryLines(entry)).toEqual(['1101 Dr 20.68', '1107 Cr 20.68']);
    expect(list(entry.lines)[1].employee.fullName).toBe('سعيد محمود');

    expect(await balanceOf(`/employees/${ctx.w7driver}`)).toBe('0.00');
    const drivers = await api().get('/reports/fleet-drivers', ctx.w7token);
    expect([drivers.body.data.rows, drivers.body.data.total]).toEqual([
      [],
      '0.00',
    ]);
  });

  it('W7-25 The fleet costs 2026-12-01 ... 2026-12-07 -> 200, one row ن ص ر 1234: fuel 1040.00, maintenance 450.00, licenses 0.00, other 0.00, totalExpenses 1490.00, km 240, liters 80.00, fuelPer100Km 12.50, costPerKm 6.21, netSales 710.00, invoicesCount 1; the money = 5202 + 5203 of the trial balance', async () => {
    const path = '/reports/fleet-costs?dateFrom=2026-12-01&dateTo=2026-12-07';
    const res = await api().get(path, ctx.w7token);
    expectStatus(res, 200);
    const d = res.body.data;
    expect(d.filters).toEqual({
      dateFrom: '2026-12-01',
      dateTo: '2026-12-07',
      branchId: null,
      vehicleId: null,
    });
    const numbers = {
      fuel: '1040.00',
      maintenance: '450.00',
      licenses: '0.00',
      other: '0.00',
      totalExpenses: '1490.00',
      km: 240,
      liters: '80.00',
      fuelPer100Km: '12.50',
      costPerKm: '6.21',
      netSales: '710.00',
      invoicesCount: 1,
    };
    const rows = list(d.rows);
    expect(rows).toHaveLength(1);
    const { vehicle, branch, driver, ...row } = rows[0];
    expect([vehicle.plateNumber, branch.id, driver.fullName]).toEqual([
      PLATE,
      ctx.w2branch,
      'سعيد محمود',
    ]);
    expect(row).toEqual(numbers);
    expect(d.totals).toEqual(numbers);

    // without dates: from the first of the month to today (the same period)
    const open = await api().get('/reports/fleet-costs', ctx.w7token);
    expectStatus(open, 200);
    expect(open.body.data).toEqual(d);

    // the money = 5202 ... 5205 of the trial balance
    const trial = await api().get('/accounts/trial-balance', ctx.w7token);
    const fleet = list(trial.body.data.accounts).filter((a) =>
      ['5202', '5203', '5204', '5205'].includes(text(a.code)),
    );
    expect(fleet.map((a) => [a.code, a.balanceDebit])).toEqual([
      ['5202', numbers.fuel],
      ['5203', numbers.maintenance],
    ]);
  });

  it('W7-26 The alerts (30 days, 500 km) -> 200, count 3: INSURANCE 2026-12-20 (13 days), DRIVING_LICENSE سعيد 2026-12-31 (24 days), MAINTENANCE_KM 50500 - 50240 = 260 km; the licence 2027-06-30 is not there', async () => {
    const res = await api().get('/reports/fleet-alerts', ctx.w7token);
    expectStatus(res, 200);
    const d = res.body.data;
    expect(d.filters).toEqual({
      today: '2026-12-07',
      days: 30,
      km: 500,
      branchId: null,
    });
    expect(d.count).toBe(3);
    expect(
      list(d.rows).map((r) => [
        r.kind,
        r.vehicle.plateNumber,
        r.driver.fullName,
        r.documentType,
        r.dueDate,
        r.daysLeft,
        r.nextServiceKm,
        r.currentOdometer,
        r.kmLeft,
        r.expired,
      ]),
    ).toEqual([
      [
        'VEHICLE_DOCUMENT',
        PLATE,
        'سعيد محمود',
        'INSURANCE',
        '2026-12-20',
        13,
        null,
        null,
        null,
        false,
      ],
      [
        'DRIVING_LICENSE',
        PLATE,
        'سعيد محمود',
        null,
        '2026-12-31',
        24,
        null,
        null,
        null,
        false,
      ],
      [
        'MAINTENANCE_KM',
        PLATE,
        'سعيد محمود',
        null,
        null,
        null,
        50500,
        50240,
        260,
        false,
      ],
    ]);
    expect(list(d.rows)[1].documentNumber).toBe('DL-778899');

    // days / km are positive whole numbers
    const days = await api().get('/reports/fleet-alerts?days=0', ctx.w7token);
    expectError(days, 400, 'VALIDATION_FAILED', 'days');
    const km = await api().get('/reports/fleet-alerts?km=1.5', ctx.w7token);
    expectError(km, 400, 'VALIDATION_FAILED', 'km');
  });

  it('W7-27 sara (بياع) asks for the fleet costs -> 403 FORBIDDEN (no reports.fleet)', async () => {
    const res = await api().get('/reports/fleet-costs', ctx.w6sara);
    expectError(res, 403, 'FORBIDDEN', null);
  });

  it('W7-28 The van -> 200, currentOdometer 50240, custodyBalance 0.00, stock [], 2 documents', async () => {
    const res = await api().get(`/vehicles/${ctx.w7vehicle}`, ctx.w7token);
    expectStatus(res, 200);
    const d = res.body.data;
    expect([d.currentOdometer, d.custodyBalance, d.stock]).toEqual([
      50240,
      '0.00',
      [],
    ]);
    expect(list(d.documents)).toHaveLength(2);
  });

  it('W7-29 The trial balance -> 200, 16309.80 = 16309.80, every account of the story', async () => {
    const res = await api().get('/accounts/trial-balance', ctx.w7token);
    expectStatus(res, 200);
    const d = res.body.data;
    expect(
      Object.fromEntries(
        list(d.accounts).map((a) => [
          text(a.code),
          [a.balanceDebit, a.balanceCredit],
        ]),
      ),
    ).toEqual({
      '1101': ['9071.56', '0.00'], // الخزنة الرئيسية
      '1103': ['868.92', '0.00'], // العملاء
      '1104': ['2449.10', '0.00'], // المخزون
      '1105': ['189.00', '0.00'], // ضريبة المشتريات
      '110601': ['0.00', '0.00'], // عهدة العربية (settled)
      '1107': ['0.00', '0.00'], // سلف وعهد الموظفين (paid back)
      '2101': ['0.00', '450.00'], // الموردين
      '2102': ['0.00', '338.80'], // ضريبة المبيعات
      '3101': ['0.00', '10000.00'], // رأس المال
      '3102': ['0.00', '2930.00'], // أرصدة افتتاحية
      '4101': ['0.00', '2591.00'], // المبيعات
      '4102': ['171.00', '0.00'], // مردودات المبيعات
      '5101': ['1788.18', '0.00'], // تكلفة البضاعة المباعة
      '5102': ['32.04', '0.00'], // فروق وتسويات المخزون
      '5201': ['250.00', '0.00'], // مصروفات عامة
      '5202': ['1040.00', '0.00'], // وقود العربيات
      '5203': ['450.00', '0.00'], // صيانة العربيات
    });
    expect([d.totals.balanceDebit, d.totals.balanceCredit, d.balanced]).toEqual(
      ['16309.80', '16309.80', true],
    );
  });

  it('W7-30 The books -> 200, ok true, the inventory total difference 0.01 (Maadi, like Week 4)', async () => {
    const res = await api().get('/accounts/integrity', ctx.w7token);
    expectStatus(res, 200);
    const d = res.body.data;
    expect(d.ok).toBe(true);
    const inventory = list(d.checks).find(
      (c) => text(c.name) === 'INVENTORY_VALUE',
    )!;
    expect(inventory.details.total.difference).toBe('0.01');
  });
}
