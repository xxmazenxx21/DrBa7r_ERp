/**
 * requests.http "WEEK 6 - THE BIG TEST" (W6-0 ...), step by step, right
 * after Week 5 on the same data. Week 6 writes no document: W6-1 sets the
 * brush's reorder limit, W6-2 adds sara (بياع, Nasr City); everything else
 * only reads. "Today" is the fixed clock 2026-12-07 (test/e2e/env.ts).
 * Tokens: w6token (admin, مدير النظام), w6sara (sara, بياع, Nasr City only,
 * no cost.view, no reports.*, has dashboard.view).
 * The steps are added task by task (Task 3: W6-0 ... W6-5, Task 4: W6-6 ...
 * W6-8, Task 5: W6-9, W6-9b, W6-10, Task 6: W6-11 ... W6-14, Task 7:
 * W6-15 ... W6-18, Task 8: W6-19, W6-20).
 * W6-20 (a real backup with pg_dump) runs only with E2E_BACKUP=1, on a
 * machine whose pg_dump / pg_restore are version 17 (PG_BIN_DIR or the PATH);
 * BACKUP_DIR is a temp folder (test/e2e/env.ts), deleted at the end.
 */
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expectError, expectStatus, id, Json, list, text } from '../app';
import { api, ctx } from '../context';
import { stripCost } from '../../../src/utils/permissions/cost-fields.interceptor';

/** A sales report row as [name, invoices, returns, sales, returns, net, tax, withTax, cost, profit, %]. */
const salesRow = (r: Json) => [
  r.name,
  r.invoicesCount,
  r.returnsCount,
  r.salesAmount,
  r.returnsAmount,
  r.netSales,
  r.taxValue,
  r.totalWithTax,
  r.totalCost,
  r.grossProfit,
  r.grossMargin,
];

/** The trial balance (W5-23a) as code -> [balanceDebit, balanceCredit] (read-only check). */
async function trialBalance(): Promise<Record<string, [string, string]>> {
  const res = await api().get('/accounts/trial-balance', ctx.w6token);
  expectStatus(res, 200);
  const rows: Record<string, [string, string]> = {};
  for (const a of list(res.body.data.accounts)) {
    rows[text(a.code)] = [text(a.balanceDebit), text(a.balanceCredit)];
  }
  return rows;
}

/** "1710.00" -> 171000 (cents), to add money without floats. */
const cents = (s: Json | string | undefined) =>
  Math.round(Number(text(s as Json)) * 100);

/** The accounts of a statement section as [code, amount]. */
const amounts = (section: Json) =>
  list(section.accounts).map((a) => [a.code, a.amount]);

export function week6(): void {
  it('W6-0 Login as admin -> 201, data.access_token (@w6token), user.role.isSuperAdmin true, 102 permissions (68 before Week 7 Task 1, 79 before Week 8 Task 1, 92 before Week 10 Task 1, 96 before Week 11 Prompt 1)', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    const user = res.body.data.user;
    expect(user.role.isSuperAdmin).toBe(true);
    expect(list(user.permissions)).toHaveLength(102); // 79 before Week 8 Task 1, 92 before Week 10 Task 1, 96 before Week 11 Prompt 1
    ctx.w6token = id(res.body.data.access_token);
  });

  it('W6-1 The brush\'s reorder limit (حد الطلب) 80 -> 200, reorderLimit "80"', async () => {
    const res = await api().patch(
      `/products/${ctx.w2brush}`,
      { reorderLimit: 80 },
      ctx.w6token,
    );
    expectStatus(res, 200);
    expect(res.body.data.reorderLimit).toBe('80');
  });

  it('W6-2 User sara on role-sales (بياع) in Nasr City -> 201, role.name "بياع", branchId = Nasr City', async () => {
    const res = await api().post(
      '/users',
      {
        username: 'sara',
        password: 'sara1234',
        roleId: 'role-sales',
        branchId: ctx.w3nasrBranch,
      },
      ctx.w6token,
    );
    expectStatus(res, 201);
    expect([res.body.data.role.name, res.body.data.branchId]).toEqual([
      'بياع',
      ctx.w3nasrBranch,
    ]);
    ctx.w6saraUser = id(res.body.data.id);
  });

  it('W6-3 sara logs in -> 201, token (@w6sara), 14 permissions (10 before Week 7 Task 1, 11 before Week 8 Task 1; dashboard.view among them), branchId = Nasr City', async () => {
    const res = await api().post('/auth/login', {
      username: 'sara',
      password: 'sara1234',
    });
    expectStatus(res, 201);
    const user = res.body.data.user;
    expect(user.role.isSuperAdmin).toBe(false);
    const permissions = list(user.permissions);
    expect(permissions).toHaveLength(14); // 11 before Week 8 Task 1
    expect(permissions).toContain('dashboard.view');
    expect(user.branchId).toBe(ctx.w3nasrBranch);
    ctx.w6sara = id(res.body.data.access_token);
  });

  it('W6-4 Daily report Maadi 2026-11-30 -> 200; credit 1 · 684.00 / 95.76 / 779.76 (paid 0.00); cash 1101: 9900.00 + 300.00 - 1289.00 = 8911.00 (3 lines); profit 684.00 / 512.73 / 171.27 / 25.04; newCredit SI-2026-000003; documents 4', async () => {
    const res = await api().get(
      `/reports/daily?date=2026-11-30&branchId=${ctx.w2branch}`,
      ctx.w6token,
    );
    expectStatus(res, 200);
    expect(res.body.message).toBe('Daily report returned successfully');
    const d = res.body.data;
    expect(Object.keys(d)).toEqual([
      'date',
      'branch',
      'sales',
      'cash',
      'profit',
      'newCredit',
      'documents',
    ]);
    expect(d.date).toBe('2026-11-30');
    expect([d.branch.id, d.branch.name]).toEqual([ctx.w2branch, 'فرع المعادي']);
    expect(d.sales).toEqual({
      cash: {
        count: 0,
        amount: '0.00',
        taxValue: '0.00',
        totalWithTax: '0.00',
      },
      credit: {
        count: 1,
        amount: '684.00',
        taxValue: '95.76',
        totalWithTax: '779.76',
        paidAmount: '0.00',
      },
      returns: {
        count: 0,
        amount: '0.00',
        taxValue: '0.00',
        totalWithTax: '0.00',
      },
      net: { amount: '684.00', taxValue: '95.76', totalWithTax: '779.76' },
    });
    // only 1101 (1102 البنك has no line and opening 0)
    const cash = list(d.cash);
    expect(cash).toHaveLength(1);
    expect([
      cash[0].code,
      cash[0].openingBalance,
      cash[0].cashIn,
      cash[0].cashOut,
      cash[0].closingBalance,
    ]).toEqual(['1101', '9900.00', '300.00', '1289.00', '8911.00']);
    expect(
      list(cash[0].lines).map((l) => [
        l.entryCode,
        l.sourceType,
        l.sourceCode,
        l.cashIn,
        l.cashOut,
      ]),
    ).toEqual([
      ['JE-2026-000011', 'RV', 'RV-2026-000001', '300.00', '0.00'],
      ['JE-2026-000012', 'PV', 'PV-2026-000001', '0.00', '1039.00'],
      ['JE-2026-000013', 'PV', 'PV-2026-000002', '0.00', '250.00'],
    ]);
    expect(d.profit).toEqual({
      netSales: '684.00',
      totalCost: '512.73',
      grossProfit: '171.27',
      grossMargin: '25.04',
    });
    expect(
      list(d.newCredit).map((c) => [
        c.code,
        c.customerName,
        c.netTotal,
        c.paidAmount,
        c.remainingAmount,
      ]),
    ).toEqual([
      ['SI-2026-000003', 'صيدلية الشفاء', '779.76', '0.00', '779.76'],
    ]);
    expect(
      list(d.documents).map((x) => [x.type, x.code, x.createdBy, x.amount]),
    ).toEqual([
      ['SI', 'SI-2026-000003', 'admin', '779.76'],
      ['RV', 'RV-2026-000001', 'admin', '300.00'],
      ['PV', 'PV-2026-000001', 'admin', '1039.00'],
      ['PV', 'PV-2026-000002', 'admin', '250.00'],
    ]);
    // a user without cost.view: the interceptor (stripCost) leaves only netSales
    const stripped = stripCost(res.body);
    expect(stripped.data.profit).toEqual({ netSales: '684.00' });
  });

  it('W6-5 Daily report Maadi 2026-12-01 -> 200; cash sale 1 · 342.00 / 47.88 / 389.88; 1101: 8911.00 + 389.88 - 0.00 = 9300.88; profit 342.00 / 256.36 / 85.64 / 25.04; newCredit []; documents: SI-2026-000004 (karim)', async () => {
    const res = await api().get(
      `/reports/daily?date=2026-12-01&branchId=${ctx.w2branch}`,
      ctx.w6token,
    );
    expectStatus(res, 200);
    const d = res.body.data;
    expect(d.date).toBe('2026-12-01');
    expect(d.sales).toEqual({
      cash: {
        count: 1,
        amount: '342.00',
        taxValue: '47.88',
        totalWithTax: '389.88',
      },
      credit: {
        count: 0,
        amount: '0.00',
        taxValue: '0.00',
        totalWithTax: '0.00',
        paidAmount: '0.00',
      },
      returns: {
        count: 0,
        amount: '0.00',
        taxValue: '0.00',
        totalWithTax: '0.00',
      },
      net: { amount: '342.00', taxValue: '47.88', totalWithTax: '389.88' },
    });
    const cash = list(d.cash);
    expect(cash).toHaveLength(1);
    expect([
      cash[0].code,
      cash[0].openingBalance,
      cash[0].cashIn,
      cash[0].cashOut,
      cash[0].closingBalance,
    ]).toEqual(['1101', '8911.00', '389.88', '0.00', '9300.88']);
    expect(
      list(cash[0].lines).map((l) => [
        l.entryCode,
        l.sourceCode,
        l.cashIn,
        l.cashOut,
      ]),
    ).toEqual([['JE-2026-000015', 'SI-2026-000004', '389.88', '0.00']]);
    expect(d.profit).toEqual({
      netSales: '342.00',
      totalCost: '256.36',
      grossProfit: '85.64',
      grossMargin: '25.04',
    });
    expect(list(d.newCredit)).toEqual([]);
    expect(
      list(d.documents).map((x) => [x.type, x.code, x.createdBy, x.amount]),
    ).toEqual([['SI', 'SI-2026-000004', 'karim', '389.88']]);
  });

  it('W6-6 Sales by user -> 200; admin 2 invoices / 1 return: 1539.00 - 171.00 = 1368.00, tax 191.52, 1559.52, cost 1025.46, profit 342.54, 25.04 · karim 1 / 0: 342.00, 47.88, 389.88, cost 256.36, profit 85.64, 25.04 · totals 3 / 1: 1881.00 / 171.00 / 1710.00 / tax 239.40 / 1949.40 / 1281.82 / 428.18 / 25.04; and the totals = the trial balance (4101 - 4102 = 1710.00, 5101 = 1281.82, 2102 = 239.40)', async () => {
    const res = await api().get('/reports/sales?groupBy=user', ctx.w6token);
    expectStatus(res, 200);
    expect(res.body.message).toBe('Sales report returned successfully');
    const d = res.body.data;
    expect(d.filters).toEqual({
      groupBy: 'user',
      dateFrom: null,
      dateTo: null,
      branchId: null,
      customerId: null,
      productId: null,
      categoryId: null,
      userId: null,
    });
    const rows = list(d.rows);
    expect(rows.map(salesRow)).toEqual([
      // prettier-ignore
      ['admin', 2, 1, '1539.00', '171.00', '1368.00', '191.52', '1559.52', '1025.46', '342.54', '25.04'],
      // prettier-ignore
      ['karim', 1, 0, '342.00', '0.00', '342.00', '47.88', '389.88', '256.36', '85.64', '25.04'],
    ]);
    expect(rows.some((r) => 'quantity' in r)).toBe(false); // product / category only
    const t = d.totals;
    expect([
      t.invoicesCount,
      t.returnsCount,
      t.salesAmount,
      t.returnsAmount,
      t.netSales,
      t.taxValue,
      t.totalWithTax,
      t.totalCost,
      t.grossProfit,
      t.grossMargin,
    ]).toEqual([
      3,
      1,
      '1881.00',
      '171.00',
      '1710.00',
      '239.40',
      '1949.40',
      '1281.82',
      '428.18',
      '25.04',
    ]);
    // the documents agree with the journal (decision 5)
    const tb = await trialBalance();
    expect(cents(tb['4101'][1]) - cents(tb['4102'][0])).toBe(cents(t.netSales));
    expect(cents(tb['5101'][0])).toBe(cents(t.totalCost));
    expect(cents(tb['2102'][1])).toBe(cents(t.taxValue));
  });

  it('W6-6b Sales of karim (a user deleted in W5-22a: a report filter accepts a deleted id, Task 4 fix) -> 200, one row karim 342.00 / cost 256.36 / profit 85.64', async () => {
    const res = await api().get(
      `/reports/sales?groupBy=user&userId=${ctx.w5karimUser}`,
      ctx.w6token,
    );
    expectStatus(res, 200);
    const d = res.body.data;
    expect(d.filters.userId).toBe(ctx.w5karimUser);
    const rows = list(d.rows);
    expect(
      rows.map((r) => [r.key, r.name, r.netSales, r.totalCost, r.grossProfit]),
    ).toEqual([[ctx.w5karimUser, 'karim', '342.00', '256.36', '85.64']]);
    expect([d.totals.invoicesCount, d.totals.netSales]).toEqual([1, '342.00']);
  });

  it('W6-7 Sales by month -> 200; 2026-11: 2 invoices / 1 return, 1539.00 - 171.00 = 1368.00, tax 191.52, 1559.52, cost 1025.46, profit 342.54, 25.04 · 2026-12: 1 / 0, 342.00, 47.88, 389.88, 256.36, 85.64, 25.04', async () => {
    const res = await api().get('/reports/sales?groupBy=month', ctx.w6token);
    expectStatus(res, 200);
    const rows = list(res.body.data.rows);
    expect(rows.map((r) => r.key)).toEqual(['2026-11', '2026-12']);
    expect(rows.map(salesRow)).toEqual([
      // prettier-ignore
      ['2026-11', 2, 1, '1539.00', '171.00', '1368.00', '191.52', '1559.52', '1025.46', '342.54', '25.04'],
      // prettier-ignore
      ['2026-12', 1, 0, '342.00', '0.00', '342.00', '47.88', '389.88', '256.36', '85.64', '25.04'],
    ]);
    expect(res.body.data.totals.netSales).toBe('1710.00');
  });

  it('W6-8 Purchases by supplier -> 200; النيل 1 invoice / 0 returns (PR-2026-000001 is CANCELLED: not counted): 1350.00 - 0.00 = 1350.00, tax 189.00, 1539.00; taxValue = the trial balance 1105 (189.00); no cost keys', async () => {
    const res = await api().get(
      '/reports/purchases?groupBy=supplier',
      ctx.w6token,
    );
    expectStatus(res, 200);
    expect(res.body.message).toBe('Purchases report returned successfully');
    const d = res.body.data;
    expect(d.filters).toEqual({
      groupBy: 'supplier',
      dateFrom: null,
      dateTo: null,
      branchId: null,
      supplierId: null,
      productId: null,
      categoryId: null,
    });
    const rows = list(d.rows);
    expect(
      rows.map((r) => [
        r.key,
        r.name,
        r.invoicesCount,
        r.returnsCount,
        r.purchasesAmount,
        r.returnsAmount,
        r.netPurchases,
        r.taxValue,
        r.totalWithTax,
      ]),
    ).toEqual([
      [
        ctx.w2supplier,
        'النيل',
        1,
        0,
        '1350.00',
        '0.00',
        '1350.00',
        '189.00',
        '1539.00',
      ],
    ]);
    expect(d.totals).toEqual({
      invoicesCount: 1,
      returnsCount: 0,
      purchasesAmount: '1350.00',
      returnsAmount: '0.00',
      netPurchases: '1350.00',
      taxValue: '189.00',
      totalWithTax: '1539.00',
    });
    const tb = await trialBalance();
    expect(cents(tb['1105'][0])).toBe(cents(d.totals.taxValue));
  });

  it('W6-9 Stock value -> 200; 5 rows: Maadi فرشة 73 x 10.6818 = 779.77, معجون نعناع 40 x 25 = 1000.00, فرشة أطفال 60 x 8 = 480.00, خيط أسنان 30 x 15 = 450.00, Nasr City فرشة 24 x 10.6818 = 256.36; warehouses Maadi 2709.77 · Nasr City 256.36; totals 2966.13 (1104 = 2966.14: the 0.01 of the integrity check)', async () => {
    const res = await api().get('/reports/stock-value', ctx.w6token);
    expectStatus(res, 200);
    expect(res.body.message).toBe('Stock value report returned successfully');
    const d = res.body.data;
    const rows = list(d.rows);
    // by warehouse (Maadi, then Nasr City), then by product code
    expect(rows.map((r) => r.warehouseId)).toEqual([
      ctx.w2warehouse,
      ctx.w2warehouse,
      ctx.w2warehouse,
      ctx.w2warehouse,
      ctx.w3nasr,
    ]);
    const maadiCodes = rows.slice(0, 4).map((r) => text(r.productCode));
    expect(maadiCodes).toEqual([...maadiCodes].sort());
    const row = (r: Json) => [
      r.productName,
      r.quantity,
      r.avgCost,
      r.stockValue,
    ];
    const byName = (a: unknown[], b: unknown[]) =>
      String(a[0]).localeCompare(String(b[0]));
    expect(rows.slice(0, 4).map(row).sort(byName)).toEqual(
      [
        ['فرشة', '73', '10.6818', '779.77'],
        ['معجون نعناع', '40', '25', '1000.00'],
        ['فرشة أطفال', '60', '8', '480.00'],
        ['خيط أسنان', '30', '15', '450.00'],
      ].sort(byName),
    );
    expect(row(rows[4])).toEqual(['فرشة', '24', '10.6818', '256.36']);
    expect([rows[0].branchId, rows[4].branchId]).toEqual([
      ctx.w2branch,
      ctx.w3nasrBranch,
    ]);
    expect(
      list(d.warehouses).map((w) => [w.warehouseId, w.stockValue]),
    ).toEqual([
      [ctx.w2warehouse, '2709.77'],
      [ctx.w3nasr, '256.36'],
    ]);
    expect(d.totals).toEqual({ stockValue: '2966.13' });
    // a user without cost.view: the interceptor removes avgCost and stockValue
    const stripped = stripCost(res.body);
    expect(Object.keys(list(stripped.data.rows)[0])).not.toContain('avgCost');
    expect(Object.keys(list(stripped.data.rows)[0])).not.toContain(
      'stockValue',
    );
    expect(stripped.data.totals).toEqual({});
  });

  it('W6-9b Estimated expiry -> 200; estimated true, days 30, asOf "2026-12-07" (the fixed clock), rows [] and unknownExpiry [] (no item has hasExpiryDate)', async () => {
    const res = await api().get('/reports/expiry', ctx.w6token);
    expectStatus(res, 200);
    expect(res.body.message).toBe('Expiry report returned successfully');
    expect(res.body.data).toEqual({
      estimated: true,
      days: 30,
      asOf: '2026-12-07',
      rows: [],
      unknownExpiry: [],
    });
  });

  it('W6-10 Reorder (after W6-1) -> 200; count 2: Nasr City فرشة 24 / 80 / shortage 56 first, then Maadi فرشة 73 / 80 / 7 (the imported items have reorderLimit 0)', async () => {
    const res = await api().get('/reports/reorder', ctx.w6token);
    expectStatus(res, 200);
    expect(res.body.message).toBe('Reorder report returned successfully');
    const d = res.body.data;
    expect(d.count).toBe(2);
    expect(
      list(d.rows).map((r) => [
        r.warehouseId,
        r.productId,
        r.productName,
        r.quantity,
        r.reorderLimit,
        r.shortage,
      ]),
    ).toEqual([
      [ctx.w3nasr, ctx.w2brush, 'فرشة', '24', '80', '56'],
      [ctx.w2warehouse, ctx.w2brush, 'فرشة', '73', '80', '7'],
    ]);
  });

  it('W6-11 mona logs in (@w6mona), then the income statement of November -> 200; revenue 4101 1539.00 + 4102 -171.00 = 1368.00; costOfSales 5101 1025.46 + 5102 10.68 = 1036.14; grossIncome 331.86; operatingExpenses 5201 250.00; netProfit 81.86', async () => {
    const login = await api().post('/auth/login', {
      username: 'mona',
      password: 'mona1234',
    });
    expectStatus(login, 201);
    expect(login.body.data.user.role.name).toBe('محاسب');
    expect(list(login.body.data.user.permissions)).toContain(
      'reports.accounts',
    );
    ctx.w6mona = id(login.body.data.access_token);

    const res = await api().get(
      '/reports/income-statement?dateFrom=2026-11-01&dateTo=2026-11-30',
      ctx.w6mona,
    );
    expectStatus(res, 200);
    expect(res.body.message).toBe('Income statement returned successfully');
    const d = res.body.data;
    expect([d.dateFrom, d.dateTo, d.branchId]).toEqual([
      '2026-11-01',
      '2026-11-30',
      null,
    ]);
    expect(amounts(d.revenue)).toEqual([
      ['4101', '1539.00'],
      ['4102', '-171.00'],
    ]);
    expect(d.revenue.total).toBe('1368.00');
    expect(amounts(d.costOfSales)).toEqual([
      ['5101', '1025.46'],
      ['5102', '10.68'],
    ]);
    expect(d.costOfSales.total).toBe('1036.14');
    expect(d.grossIncome).toBe('331.86');
    expect(d).not.toHaveProperty('grossProfit');
    expect(amounts(d.operatingExpenses)).toEqual([['5201', '250.00']]);
    expect(d.operatingExpenses.total).toBe('250.00');
    expect(d.netProfit).toBe('81.86');
  });

  it('W6-12 Income statement with no dates -> 200; revenue 1881.00 - 171.00 = 1710.00; costOfSales 5101 1281.82 + 5102 32.04 = 1313.86; grossIncome 396.14; 5201 250.00; netProfit 146.14 (= the net profit of W5-23)', async () => {
    const res = await api().get('/reports/income-statement', ctx.w6mona);
    expectStatus(res, 200);
    const d = res.body.data;
    expect([d.dateFrom, d.dateTo, d.branchId]).toEqual([null, null, null]);
    expect(amounts(d.revenue)).toEqual([
      ['4101', '1881.00'],
      ['4102', '-171.00'],
    ]);
    expect(d.revenue.total).toBe('1710.00');
    expect(amounts(d.costOfSales)).toEqual([
      ['5101', '1281.82'],
      ['5102', '32.04'],
    ]);
    expect(d.costOfSales.total).toBe('1313.86');
    expect(d.grossIncome).toBe('396.14');
    expect(amounts(d.operatingExpenses)).toEqual([['5201', '250.00']]);
    expect(d.operatingExpenses.total).toBe('250.00');
    expect(d.netProfit).toBe('146.14');
  });

  it('W6-13 Balance sheet (asOf = today, the fixed clock 2026-12-07) -> 200; assets 1101 9300.88 · 1103 859.52 · 1104 2966.14 · 1105 189.00 = 13315.54; liabilities 2101 0.00 · 2102 239.40 = 239.40; equity 3101 10000.00 · 3102 2930.00 · retainedEarnings 0.00 · currentYearProfit 146.14 = 13076.14; totalLiabilitiesAndEquity 13315.54; balanced true; every account = its trial-balance balance', async () => {
    const res = await api().get('/reports/balance-sheet', ctx.w6mona);
    expectStatus(res, 200);
    expect(res.body.message).toBe('Balance sheet returned successfully');
    const d = res.body.data;
    expect(d.asOf).toBe('2026-12-07');
    expect(amounts(d.assets)).toEqual([
      ['1101', '9300.88'],
      ['1103', '859.52'],
      ['1104', '2966.14'],
      ['1105', '189.00'],
    ]);
    expect(d.assets.total).toBe('13315.54');
    expect(amounts(d.liabilities)).toEqual([
      ['2101', '0.00'],
      ['2102', '239.40'],
    ]);
    expect(d.liabilities.total).toBe('239.40');
    expect(amounts(d.equity)).toEqual([
      ['3101', '10000.00'],
      ['3102', '2930.00'],
    ]);
    expect(d.equity.retainedEarnings).toBe('0.00');
    expect(d.equity.currentYearProfit).toBe('146.14');
    expect(d.equity.total).toBe('13076.14');
    expect(d.totalLiabilitiesAndEquity).toBe('13315.54');
    expect(d.balanced).toBe(true);

    // the balance sheet = the trial balance for the same accounts
    // (asset: debit - credit; liability / equity: credit - debit)
    const tb = await trialBalance();
    const side = (code: string, debitSide: boolean) => {
      const [debit, credit] = tb[code] ?? ['0.00', '0.00'];
      return debitSide
        ? cents(debit) - cents(credit)
        : cents(credit) - cents(debit);
    };
    for (const a of list(d.assets.accounts)) {
      expect([a.code, cents(a.amount)]).toEqual([
        a.code,
        side(text(a.code), true),
      ]);
    }
    for (const a of [
      ...list(d.liabilities.accounts),
      ...list(d.equity.accounts),
    ]) {
      expect([a.code, cents(a.amount)]).toEqual([
        a.code,
        side(text(a.code), false),
      ]);
    }
  });

  it('W6-14 VAT of November -> 200; PI-2026-000001 2026-11-24 1350.00 / 189.00 · SI-2026-000001 2026-11-27 855.00 / 119.70 · SR-2026-000001 2026-11-27 -171.00 / -23.94 · SI-2026-000003 2026-11-30 684.00 / 95.76; outputTax 191.52 · inputTax 189.00 · netVat 2.52 · taxableSales 1368.00 · taxablePurchases 1350.00 · matchesLedger true (PR-2026-000001 is CANCELLED: not a document)', async () => {
    const res = await api().get(
      '/reports/vat?dateFrom=2026-11-01&dateTo=2026-11-30',
      ctx.w6mona,
    );
    expectStatus(res, 200);
    expect(res.body.message).toBe('VAT report returned successfully');
    const d = res.body.data;
    expect(
      list(d.documents).map((x) => [
        x.type,
        x.code,
        x.date,
        x.taxableAmount,
        x.taxValue,
      ]),
    ).toEqual([
      ['PI', 'PI-2026-000001', '2026-11-24', '1350.00', '189.00'],
      ['SI', 'SI-2026-000001', '2026-11-27', '855.00', '119.70'],
      ['SR', 'SR-2026-000001', '2026-11-27', '-171.00', '-23.94'],
      ['SI', 'SI-2026-000003', '2026-11-30', '684.00', '95.76'],
    ]);
    expect([
      d.dateFrom,
      d.dateTo,
      d.outputTax,
      d.inputTax,
      d.netVat,
      d.taxableSales,
      d.taxablePurchases,
      d.matchesLedger,
    ]).toEqual([
      '2026-11-01',
      '2026-11-30',
      '191.52',
      '189.00',
      '2.52',
      '1368.00',
      '1350.00',
      true,
    ]);
  });

  it('W6-15 Aging of the customers asOf 2026-12-28 -> 200; one row صيدلية الشفاء: balance 859.52 = d0_30 779.76 (SI-2026-000003, 28 days) + d31_60 79.76 (what is left of SI-2026-000001 after its return and the voucher, 31 days) · d61_90 0.00 · over90 0.00 · advance 0.00 · oldest SI-2026-000001 31 days; = her statement closingBalance 859.52; suppliers -> rows [] (النيل 0)', async () => {
    const res = await api().get(
      '/reports/aging?type=customers&asOf=2026-12-28',
      ctx.w6mona,
    );
    expectStatus(res, 200);
    expect(res.body.message).toBe('Aging report returned successfully');
    const d = res.body.data;
    expect([d.type, d.asOf]).toEqual(['customers', '2026-12-28']);
    const rows = list(d.rows);
    expect(rows).toHaveLength(1);
    const buckets = {
      balance: '859.52',
      d0_30: '779.76',
      d31_60: '79.76',
      d61_90: '0.00',
      over90: '0.00',
      advance: '0.00',
    };
    expect(rows[0]).toEqual({
      partyId: ctx.w3customer,
      code: rows[0].code,
      name: 'صيدلية الشفاء',
      ...buckets,
      oldestDocument: 'SI-2026-000001',
      oldestDays: 31,
    });
    expect(d.totals).toEqual(buckets);

    // the aging balance = her statement's closingBalance
    const statement = await api().get(
      `/customer/${ctx.w3customer}/statement`,
      ctx.w6mona,
    );
    expectStatus(statement, 200);
    expect(statement.body.data.closingBalance).toBe('859.52');
    expect(rows[0].balance).toBe(statement.body.data.closingBalance);

    const suppliers = await api().get(
      '/reports/aging?type=suppliers&asOf=2026-12-28',
      ctx.w6mona,
    );
    expectStatus(suppliers, 200);
    expect(suppliers.body.data.type).toBe('suppliers');
    expect(suppliers.body.data.rows).toEqual([]);
    expect(suppliers.body.data.totals.balance).toBe('0.00');
  });

  it('W6-16 Dashboard of the admin, date 2026-12-01 -> 200; today 1 · 342.00 · 389.88 · returns 0.00; month 2026-12-01 -> 2026-12-01 342.00; topProducts الفرشة 24 342.00; salesChart 30 points from 2026-11-02 (27/11 684.00, 30/11 684.00, 1/12 342.00, the rest 0.00; sum 1710.00); profit today 85.64 · month 85.64; money 1101 9300.88, cashTotal 9300.88, receivables 859.52, payables 0.00; lowStock count 2', async () => {
    const res = await api().get('/dashboard?date=2026-12-01', ctx.w6token);
    expectStatus(res, 200);
    expect(res.body.message).toBe('Dashboard returned successfully');
    const d = res.body.data;
    expect([d.date, d.branch]).toEqual(['2026-12-01', null]);
    expect(d.today).toEqual({
      invoicesCount: 1,
      netSales: '342.00',
      totalWithTax: '389.88',
      returnsAmount: '0.00',
    });
    expect(d.month).toEqual({
      from: '2026-12-01',
      to: '2026-12-01',
      netSales: '342.00',
    });
    expect(d.topProducts).toEqual([
      {
        productId: ctx.w2brush,
        name: 'فرشة',
        quantity: '24',
        netSales: '342.00',
      },
    ]);
    const chart = list(d.salesChart);
    expect(chart).toHaveLength(30);
    expect([chart[0].date, chart[29].date]).toEqual([
      '2026-11-02',
      '2026-12-01',
    ]);
    expect(
      chart
        .filter((p) => p.netSales !== '0.00')
        .map((p) => [p.date, p.netSales]),
    ).toEqual([
      ['2026-11-27', '684.00'],
      ['2026-11-30', '684.00'],
      ['2026-12-01', '342.00'],
    ]);
    expect(chart.reduce((sum, p) => sum + cents(p.netSales), 0)).toBe(171000);
    expect(d.profit).toEqual({
      today: { grossProfit: '85.64' },
      month: { grossProfit: '85.64' },
    });
    expect(d.money).toEqual({
      cash: [
        {
          accountId: 'acc-1101',
          code: '1101',
          name: 'الخزنة الرئيسية',
          balance: '9300.88',
        },
      ],
      cashTotal: '9300.88',
      receivables: '859.52',
      payables: '0.00',
    });
    expect(d.lowStock.count).toBe(2);
    expect(
      list(d.lowStock.items).map((i) => [
        i.productName,
        i.warehouseName,
        i.quantity,
        i.reorderLimit,
        i.shortage,
      ]),
    ).toEqual([
      ['فرشة', 'مخزن مدينة نصر', '24', '80', '56'],
      ['فرشة', 'مخزن المعادي', '73', '80', '7'],
    ]);
  });

  it('W6-17 Dashboard of sara (Nasr City), date 2026-12-01 -> 200; branch Nasr City; today 0 · 0.00 · 0.00 · 0.00; month 0.00; topProducts []; salesChart 30 points all 0.00; NO profit (no cost.view) and NO money (no reports.daily) keys; lowStock count 1 (فرشة Nasr City 24)', async () => {
    const res = await api().get('/dashboard?date=2026-12-01', ctx.w6sara);
    expectStatus(res, 200);
    const d = res.body.data;
    expect(d.branch.id).toBe(ctx.w3nasrBranch);
    expect(d.today).toEqual({
      invoicesCount: 0,
      netSales: '0.00',
      totalWithTax: '0.00',
      returnsAmount: '0.00',
    });
    expect(d.month).toEqual({
      from: '2026-12-01',
      to: '2026-12-01',
      netSales: '0.00',
    });
    expect(d.topProducts).toEqual([]);
    const chart = list(d.salesChart);
    expect(chart).toHaveLength(30);
    expect(chart.every((p) => p.netSales === '0.00')).toBe(true);
    expect(d).not.toHaveProperty('profit');
    expect(d).not.toHaveProperty('money');
    expect(d.lowStock.count).toBe(1);
    expect(
      list(d.lowStock.items).map((i) => [
        i.productName,
        i.warehouseName,
        i.quantity,
        i.shortage,
      ]),
    ).toEqual([['فرشة', 'مخزن مدينة نصر', '24', '56']]);
  });

  it('W6-18 sara: GET /dashboard?branchId=<Maadi> -> 403 FORBIDDEN field branchId; GET /reports/sales?groupBy=user -> 403 FORBIDDEN (no reports.sales)', async () => {
    const other = await api().get(
      `/dashboard?branchId=${ctx.w2branch}`,
      ctx.w6sara,
    );
    expectError(other, 403, 'FORBIDDEN', 'branchId');
    expect(other.body.message).toBe('You can only work on your own branch');
    const sales = await api().get('/reports/sales?groupBy=user', ctx.w6sara);
    expectError(sales, 403, 'FORBIDDEN', null);
    expect(sales.body.message).toBe('You do not have permission to do this');
  });

  it('W6-19 GET /health WITHOUT a token -> 200 { status "ok", version (package.json), database "ok" } and nothing else', async () => {
    const res = await api().get('/health');
    expectStatus(res, 200);
    const pkg = JSON.parse(
      readFileSync(join(__dirname, '..', '..', '..', 'package.json'), 'utf8'),
    ) as { version: string };
    expect(res.body).toEqual({
      status: 'ok',
      version: pkg.version,
      database: 'ok',
    });
  });

  const backupIt = process.env.E2E_BACKUP === '1' ? it : it.skip;
  backupIt(
    `W6-20 POST /system/backups -> 201 { fileName drba7r-….dump, size, copyOk null }, the file exists; GET /system/status -> lastBackupFile = that file, backupWarning false${process.env.E2E_BACKUP === '1' ? '' : ' (SKIPPED: set E2E_BACKUP=1 on a machine with pg_dump 17)'}`,
    async () => {
      const dir = process.env.BACKUP_DIR ?? '';
      try {
        const res = await api().post('/system/backups', {}, ctx.w6token);
        expectStatus(res, 201);
        expect(res.body.message).toBe('Backup created successfully');
        const d = res.body.data;
        expect(text(d.fileName)).toMatch(
          /^drba7r-\d{4}-\d{2}-\d{2}-\d{4}\.dump$/,
        );
        const file = join(dir, text(d.fileName));
        expect(existsSync(file)).toBe(true);
        expect(existsSync(`${file}.partial`)).toBe(false);
        expect(d.size).toBe(statSync(file).size);
        expect(Number(d.size)).toBeGreaterThan(0);
        expect(d.copyOk).toBeNull();

        const status = await api().get('/system/status', ctx.w6token);
        expectStatus(status, 200);
        const s = status.body.data;
        expect([
          s.database,
          s.lastBackupFile,
          s.lastBackupSize,
          s.backupCopyOk,
          s.backupDir,
          s.backupCopyDir,
          s.lastError,
          s.backupWarning,
        ]).toEqual(['ok', d.fileName, d.size, null, dir, null, null, false]);

        const files = await api().get('/system/backups', ctx.w6token);
        expectStatus(files, 200);
        expect(
          list(files.body.data).map((f) => [f.fileName, f.size, f.inCopyDir]),
        ).toEqual([[d.fileName, d.size, false]]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
}
