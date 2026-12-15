/**
 * requests.http "WEEK 5 - THE BIG TEST" (W5-0 ... W5-24, 29 requests), step
 * by step, right after Week 4 on the same data. Three tokens: w5token
 * (admin, مدير النظام), w5karim (karim, بياع, Maadi only, no cost.view),
 * w5mona (mona, محاسب, every branch, sees the cost). The import files are
 * test/fixtures/week5/*.xlsx, sent as multipart with .attach().
 * Final check: الشفاء 859.52 · cash acc-1101 9,300.88 · trial balance
 *              15,050.40 = 15,050.40 · Maadi brush 73 (11 movements) ·
 *              integrity ok true (11 documents with entries) · net profit 146.14.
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

const maadiBrush = () =>
  itemCard(api(), ctx.w2brush, ctx.w2warehouse, ctx.w5token);

/** The cost keys hidden from a user without cost.view (Week 5 Task 5). */
const HIDDEN = ['totalCost', 'grossProfit', 'stockUnitCost', 'lineCost'];

/** Every key name used anywhere in a JSON value. */
function keysOf(value: unknown): Set<string> {
  const keys = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        keys.add(k);
        walk(x);
      }
    }
  };
  walk(value);
  return keys;
}

/** The audit lines of a query (admin; read-only check). */
async function auditLines(query: string): Promise<Json[]> {
  const res = await api().get(`/audit-logs?${query}`, ctx.w5token);
  expectStatus(res, 200);
  return list(res.body.data.items);
}

/** "15050.40" -> 1505040 (cents), to add money without floats. */
const cents = (s: Json | undefined) => Math.round(Number(text(s)) * 100);

export function week5(): void {
  it('W5-0 Login as admin -> 201, data.access_token (@w5token), user.role.isSuperAdmin true, 102 permissions (62 before Week 6 Task 1, 68 before Week 7 Task 1, 79 before Week 8 Task 1, 92 before Week 10 Task 1, 96 before Week 11 Prompt 1)', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    const user = res.body.data.user;
    expect(user.role.isSuperAdmin).toBe(true);
    expect(list(user.permissions)).toHaveLength(102); // 79 before Week 8 Task 1, 92 before Week 10 Task 1, 96 before Week 11 Prompt 1
    ctx.w5token = id(res.body.data.access_token);
  });

  it('W5-1 Company settings (the print header) -> 200, companyName "البحر للتجارة", taxNumber "123-456-789", defaultTaxPercent "14" (only a suggestion: no document reads it); one audit line UPDATE CompanySetting', async () => {
    const res = await api().patch(
      '/settings',
      {
        companyName: 'البحر للتجارة',
        taxNumber: '123-456-789',
        defaultTaxPercent: 14,
        invoiceFooter: 'البضاعة المباعة لا ترد بعد 14 يوم',
      },
      ctx.w5token,
    );
    expectStatus(res, 200);
    const s = res.body.data;
    expect([s.companyName, s.taxNumber, s.defaultTaxPercent]).toEqual([
      'البحر للتجارة',
      '123-456-789',
      '14',
    ]);
    const lines = await auditLines('entityType=CompanySetting');
    expect(lines.map((l) => l.action)).toEqual(['UPDATE']);
  });

  it('W5-2 The roles -> 200, 6 roles; مدير النظام (role-superadmin, isSuperAdmin true) first with usersCount 1 (the admin), the 5 others by name with usersCount 0', async () => {
    const res = await api().get('/roles', ctx.w5token);
    expectStatus(res, 200);
    const roles = list(res.body.data);
    expect(roles.map((r) => [r.id, r.isSuperAdmin, r.usersCount])).toEqual([
      ['role-superadmin', true, 1],
      ['role-storekeeper', false, 0], // أمين مخزن
      ['role-sales', false, 0], // بياع
      ['role-viewer', false, 0], // عرض فقط
      ['role-accountant', false, 0], // محاسب
      ['role-admin', false, 0], // مدير
    ]);
    expect(roles[0].name).toBe('مدير النظام');
  });

  it('W5-3 User mona on role-accountant (محاسب: 38 keys since Week 6 Task 1, 33 before, with branches.all and cost.view, so no branch needed) -> 201, roleId "role-accountant", role.name "محاسب", branchId null', async () => {
    const res = await api().post(
      '/users',
      { username: 'mona', password: 'mona1234', roleId: 'role-accountant' },
      ctx.w5token,
    );
    expectStatus(res, 201);
    const u = res.body.data;
    expect([u.roleId, u.role.name, u.branchId]).toEqual([
      'role-accountant',
      'محاسب',
      null,
    ]);
    ctx.w5monaUser = id(u.id);
  });

  it('W5-4 User karim on role-sales (بياع: 10 keys since Week 6 Task 1, 9 before; no branches.all, no cost.view) in Maadi -> 201, role.name "بياع", branchId = Maadi', async () => {
    const res = await api().post(
      '/users',
      {
        username: 'karim',
        password: 'karim123',
        roleId: 'role-sales',
        branchId: ctx.w2branch,
      },
      ctx.w5token,
    );
    expectStatus(res, 201);
    expect([res.body.data.role.name, res.body.data.branchId]).toEqual([
      'بياع',
      ctx.w2branch,
    ]);
    ctx.w5karimUser = id(res.body.data.id);
  });

  it('W5-5 karim logs in -> 201, token (@w5karim), user.role.isSuperAdmin false, 14 permissions (9 before Week 6 Task 1: + dashboard.view; 10 before Week 7 Task 1: + vehicles.view; 11 before Week 8 Task 1: + maintenance.view / create / deliver), branchId = Maadi', async () => {
    const res = await api().post('/auth/login', {
      username: 'karim',
      password: 'karim123',
    });
    expectStatus(res, 201);
    const user = res.body.data.user;
    expect(user.role.isSuperAdmin).toBe(false);
    expect(list(user.permissions)).toHaveLength(14); // 11 before Week 8 Task 1
    expect(user.permissions).toContain('dashboard.view');
    expect(user.branchId).toBe(ctx.w2branch);
    ctx.w5karim = id(res.body.data.access_token);
  });

  it('W5-6 karim opens the brush -> 200; productInventories = Maadi only (quantity "97"; the Nasr City row is not there: branch scope); no costPrice key anywhere (hidden cost)', async () => {
    const res = await api().get(`/products/${ctx.w2brush}`, ctx.w5karim);
    expectStatus(res, 200);
    const rows = list(res.body.data.productInventories);
    expect(rows.map((r) => [r.inventoryId, r.quantity])).toEqual([
      [ctx.w2warehouse, '97'],
    ]);
    expect(keysOf(res.body).has('costPrice')).toBe(false);
  });

  it('W5-7 karim: a CASH sales invoice to الشفاء in Maadi, 2 cartons x 180, discount 5%, tax 14%, 2026-12-01 -> 201 SI-2026-000004 DRAFT, subTotal 360 / discountValue 18 / taxValue 47.88 / netTotal 389.88, paidAmount 389.88, remainingAmount 0', async () => {
    const res = await api().post(
      '/sales-invoices',
      {
        invoiceDate: '2026-12-01',
        paymentType: 'CASH',
        customerId: ctx.w3customer,
        branchId: ctx.w2branch,
        warehouseId: ctx.w2warehouse,
        discountPercent: 5,
        taxPercent: 14,
        lines: [
          {
            productId: ctx.w2brush,
            itemUnitId: ctx.w2carton,
            quantity: 2,
            unitPrice: 180,
          },
        ],
      },
      ctx.w5karim,
    );
    expectStatus(res, 201);
    const inv = res.body.data;
    expect([inv.code, inv.status]).toEqual(['SI-2026-000004', 'DRAFT']);
    expect([
      inv.subTotal,
      inv.discountValue,
      inv.taxValue,
      inv.netTotal,
      inv.paidAmount,
      inv.remainingAmount,
    ]).toEqual(['360', '18', '47.88', '389.88', '389.88', '0']);
    ctx.w5invoice = id(inv.id);
  });

  it('W5-8 karim posts it -> 201 POSTED; the keys totalCost, grossProfit, stockUnitCost and lineCost are NOT in the answer (karim has no cost.view); Maadi 73 (SALE -24 at 10.6818); entry JE-2026-000015 (1103 Dr 389.88 / 4101 Cr 342.00 / 2102 Cr 47.88 / 5101 Dr 256.36 / 1104 Cr 256.36 / 1101 Dr 389.88 / 1103 Cr 389.88 = 1,036.12)', async () => {
    const res = await api().post(
      `/sales-invoices/${ctx.w5invoice}/post`,
      undefined,
      ctx.w5karim,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    const keys = keysOf(res.body);
    for (const k of HIDDEN) expect([k, keys.has(k)]).toEqual([k, false]);
    const card = await maadiBrush();
    expect(card.quantity).toBe('73');
    const m = lastMovement(card);
    expect([m.type, m.quantity, m.unitCost]).toEqual([
      'SALE',
      '-24',
      '10.6818',
    ]);
    const [entry] = await entriesOf(api(), 'SI-2026-000004', ctx.w5token);
    expect(entry.code).toBe('JE-2026-000015');
    expect(entryLines(entry).sort()).toEqual(
      [
        '1103 Dr 389.88',
        '4101 Cr 342',
        '2102 Cr 47.88',
        '5101 Dr 256.36',
        '1104 Cr 256.36',
        '1101 Dr 389.88',
        '1103 Cr 389.88',
      ].sort(),
    );
    expect([entry.totalDebit, entry.totalCredit]).toEqual([
      '1036.12',
      '1036.12',
    ]);
  });

  it('W5-9 karim cancels it -> 403 FORBIDDEN "You do not have permission to do this" (بياع has no sales-invoices.cancel); still POSTED', async () => {
    const res = await api().post(
      `/sales-invoices/${ctx.w5invoice}/cancel`,
      undefined,
      ctx.w5karim,
    );
    expectError(
      res,
      403,
      'FORBIDDEN',
      null,
      'You do not have permission to do this',
    );
    const inv = await api().get(
      `/sales-invoices/${ctx.w5invoice}`,
      ctx.w5token,
    );
    expect(inv.body.data.status).toBe('POSTED');
  });

  it('W5-10 karim edits the Maadi stock by hand -> 403 FORBIDDEN (no stock.adjust); still 73', async () => {
    const res = await api().patch(
      `/product-inventory/${ctx.w2stock}`,
      { quantity: 100, reason: 'تجربة' },
      ctx.w5karim,
    );
    expectError(res, 403, 'FORBIDDEN');
    expect((await maadiBrush()).quantity).toBe('73');
  });

  it('W5-11 karim: an invoice in Nasr City (another branch) -> 403 FORBIDDEN, field branchId ("You can only work on your own branch"); nothing saved, no number used', async () => {
    const res = await api().post(
      '/sales-invoices',
      {
        invoiceDate: '2026-12-01',
        paymentType: 'CASH',
        customerId: ctx.w3customer,
        branchId: ctx.w3nasrBranch,
        warehouseId: ctx.w3nasr,
        lines: [
          {
            productId: ctx.w2brush,
            itemUnitId: ctx.w2piece,
            quantity: 1,
            unitPrice: 15,
          },
        ],
      },
      ctx.w5karim,
    );
    expectError(
      res,
      403,
      'FORBIDDEN',
      'branchId',
      'You can only work on your own branch',
    );
    const nasr = await api().get(
      `/sales-invoices?branchId=${ctx.w3nasrBranch}`,
      ctx.w5token,
    );
    expect(nasr.body.data.meta.total).toBe(0);
  });

  it('W5-12a mona logs in -> 201, token (@w5mona), user.role.name "محاسب", 68 permissions (33 before Week 6 Task 1, 38 before Week 7 Task 1, 48 before Week 8 Task 1, 59 before Week 10 Task 1, 63 before Week 11 Prompt 1)', async () => {
    const res = await api().post('/auth/login', {
      username: 'mona',
      password: 'mona1234',
    });
    expectStatus(res, 201);
    const user = res.body.data.user;
    expect(user.role.name).toBe('محاسب');
    expect(list(user.permissions)).toHaveLength(68); // 48 before Week 8 Task 1, 59 before Week 10 Task 1, 63 before Week 11 Prompt 1
    ctx.w5mona = id(res.body.data.access_token);
  });

  it('W5-12b mona opens karim\'s invoice -> 200, the cost IS there: totalCost "256.36", grossProfit "85.64" (342.00 - 256.36), lines[0].stockUnitCost "10.6818" (per piece), lineCost "256.36"', async () => {
    const res = await api().get(`/sales-invoices/${ctx.w5invoice}`, ctx.w5mona);
    expectStatus(res, 200);
    const inv = res.body.data;
    expect([inv.totalCost, inv.grossProfit]).toEqual(['256.36', '85.64']);
    expect([inv.lines[0].stockUnitCost, inv.lines[0].lineCost]).toEqual([
      '10.6818',
      '256.36',
    ]);
  });

  it('W5-13 mona creates a user -> 403 FORBIDDEN (محاسب has no users.manage)', async () => {
    const res = await api().post(
      '/users',
      {
        username: 'mona.helper',
        password: 'mona1234',
        roleId: 'role-viewer',
        branchId: ctx.w2branch,
      },
      ctx.w5mona,
    );
    expectError(res, 403, 'FORBIDDEN');
  });

  it("W5-14 The audit log of karim's invoice -> 200, 2 lines, newest first: POST (username karim, entityCode SI-2026-000004) then CREATE (karim); the refused cancel (403) wrote nothing", async () => {
    const res = await api().get(
      `/audit-logs?entityType=SalesInvoice&entityId=${ctx.w5invoice}`,
      ctx.w5token,
    );
    expectStatus(res, 200);
    expect(
      list(res.body.data.items).map((l) => [
        l.action,
        l.username,
        l.entityCode,
      ]),
    ).toEqual([
      ['POST', 'karim', 'SI-2026-000004'],
      ['CREATE', 'karim', 'SI-2026-000004'],
    ]);
  });

  it("W5-15a The brush's barcode 6221000000017 -> 200", async () => {
    const res = await api().patch(
      `/products/${ctx.w2brush}`,
      { barcode: '6221000000017' },
      ctx.w5token,
    );
    expectStatus(res, 200);
    expect(res.body.data.barcode).toBe('6221000000017');
  });

  it("W5-15b The carton's barcode 6221000000024 -> 200", async () => {
    const res = await api().patch(
      `/product-units/${ctx.w2cartonUnit}`,
      { barcode: '6221000000024' },
      ctx.w5token,
    );
    expectStatus(res, 200);
    expect(res.body.data.barcode).toBe('6221000000024');
  });

  it('W5-16 A new product with the carton\'s barcode -> 409 ALREADY_EXISTS, field barcode ("barcode is already used by PRD-... فرشة (كرتونة)"); nothing saved', async () => {
    const res = await api().post(
      '/products',
      {
        name: 'صنف تجربة باركود',
        barcode: '6221000000024',
        categoryId: ctx.w2category,
        primaryItemUnitId: ctx.w2piece,
        retailPrice: 1,
        wholesalePrice: 1,
        bulkWholesalePrice: 1,
      },
      ctx.w5token,
    );
    expectError(
      res,
      409,
      'ALREADY_EXISTS',
      'barcode',
      `barcode is already used by ${ctx.w2brushCode} فرشة (كرتونة)`,
    );
    const products = await api().get('/products', ctx.w5token);
    expect(
      list(products.body.data).filter(
        (p) => p.name === ('صنف تجربة باركود' as unknown as Json),
      ),
    ).toEqual([]);
  });

  it('W5-17 The scanner reads 6221000000024 -> 200, product.name "فرشة", unit.name "كرتونة", factor "12"', async () => {
    const res = await api().get('/products/barcode/6221000000024', ctx.w5token);
    expectStatus(res, 200);
    const d = res.body.data;
    expect([d.product.name, d.unit.name, d.factor]).toEqual([
      'فرشة',
      'كرتونة',
      '12',
    ]);
  });

  it('W5-18 Import preview of products-bad.xlsx -> 200, ok false, total 3, valid 2, ONE error { row 3, column "المجموعة", code DOES_NOT_EXIST } (the category "معجون" does not exist); nothing saved', async () => {
    const res = await api().upload(
      '/import/products?dryRun=true',
      'products-bad.xlsx',
      ctx.w5token,
    );
    expectStatus(res, 200);
    const d = res.body.data;
    expect([d.ok, d.total, d.valid]).toEqual([false, 3, 2]);
    expect(list(d.errors).map((e) => [e.row, e.column, e.code])).toEqual([
      [3, 'المجموعة', 'DOES_NOT_EXIST'],
    ]);
    // nothing saved: none of its barcodes exists
    const products = await api().get('/products', ctx.w5token);
    expect(list(products.body.data)).toHaveLength(1); // the brush only
  });

  it('W5-19 Import products.xlsx -> 201, type "products", created 3 (معجون نعناع 6221000000031, فرشة أطفال 6221000000048, خيط أسنان 6221000000055; codes PRD-...); one audit line IMPORT', async () => {
    const res = await api().upload(
      '/import/products',
      'products.xlsx',
      ctx.w5token,
    );
    expectStatus(res, 201);
    expect([res.body.data.type, res.body.data.created]).toEqual([
      'products',
      3,
    ]);
    for (const [barcode, name] of [
      ['6221000000031', 'معجون نعناع'],
      ['6221000000048', 'فرشة أطفال'],
      ['6221000000055', 'خيط أسنان'],
    ]) {
      const p = await api().get(`/products/barcode/${barcode}`, ctx.w5token);
      expectStatus(p, 200);
      expect(p.body.data.product.name).toBe(name);
      expect(p.body.data.product.code).toMatch(/^PRD-/);
    }
    const lines = await auditLines('action=IMPORT&entityType=Product');
    expect(lines).toHaveLength(1);
  });

  it('W5-20 Import opening-stock.xlsx into مخزن المعادي -> 201, type "opening-stock", created 3; 3 OPENING movements and 3 entries 1104 Dr / 3102 Cr: JE-2026-000016 1,000.00 (40 x 25), JE-2026-000017 480.00 (60 x 8), JE-2026-000018 450.00 (30 x 15) = 1,930.00', async () => {
    const res = await api().upload(
      '/import/opening-stock',
      'opening-stock.xlsx',
      ctx.w5token,
      { warehouseId: ctx.w2warehouse },
    );
    expectStatus(res, 201);
    expect([res.body.data.type, res.body.data.created]).toEqual([
      'opening-stock',
      3,
    ]);
    // the 3 OPENING movements in Maadi
    for (const [barcode, quantity, unitCost] of [
      ['6221000000031', '40', '25'],
      ['6221000000048', '60', '8'],
      ['6221000000055', '30', '15'],
    ]) {
      const p = await api().get(`/products/barcode/${barcode}`, ctx.w5token);
      const card = await itemCard(
        api(),
        id(p.body.data.product.id),
        ctx.w2warehouse,
        ctx.w5token,
      );
      expect(
        list(card.movements).map((m) => [m.type, m.quantity, m.unitCost]),
      ).toEqual([['OPENING', quantity, unitCost]]);
    }
    // the 3 entries (JE-2026-000001 is the brush's opening of W2-4)
    const entries = await api().get(
      '/journal-entries?sourceType=OPENING_STOCK&pageSize=100',
      ctx.w5token,
    );
    const imported = list(entries.body.data.items)
      .filter((e) => text(e.code) > 'JE-2026-000015')
      .sort((a, b) => text(a.code).localeCompare(text(b.code)));
    expect(imported.map((e) => [e.code, e.totalDebit])).toEqual([
      ['JE-2026-000016', '1000'],
      ['JE-2026-000017', '480'],
      ['JE-2026-000018', '450'],
    ]);
    for (const e of imported) {
      const one = await api().get(`/journal-entries/${id(e.id)}`, ctx.w5token);
      expect(entryLines(one.body.data)).toEqual([
        `1104 Dr ${text(e.totalDebit)}`,
        `3102 Cr ${text(e.totalDebit)}`,
      ]);
    }
    expect(imported.reduce((s, e) => s + cents(e.totalDebit), 0)).toBe(193000);
  });

  it('W5-21 karim changes his password karim123 -> karim456 -> 200 "Password changed successfully", data null (his token stays valid)', async () => {
    const res = await api().patch(
      '/auth/password',
      { currentPassword: 'karim123', newPassword: 'karim456' },
      ctx.w5karim,
    );
    expectStatus(res, 200);
    expect([res.body.message, res.body.data]).toEqual([
      'Password changed successfully',
      null,
    ]);
    expectStatus(await api().get('/auth/me', ctx.w5karim), 200);
  });

  it('W5-22a The admin deletes karim -> 200 "User deleted successfully", data null', async () => {
    const res = await api().delete(`/users/${ctx.w5karimUser}`, ctx.w5token);
    expectStatus(res, 200);
    expect([res.body.message, res.body.data]).toEqual([
      'User deleted successfully',
      null,
    ]);
  });

  it("W5-22b karim's token right after -> 401 UNAUTHORIZED (the user is read from the database on every request)", async () => {
    const res = await api().get('/auth/me', ctx.w5karim);
    expectError(res, 401, 'UNAUTHORIZED');
  });

  it('W5-23a Trial balance -> 13 accounts, totals balanceDebit "15050.40" = balanceCredit "15050.40", balanced true', async () => {
    const res = await api().get('/accounts/trial-balance', ctx.w5token);
    expectStatus(res, 200);
    const d = res.body.data;
    const rows: Record<string, [string, string]> = {};
    for (const a of list(d.accounts)) {
      rows[text(a.code)] = [text(a.balanceDebit), text(a.balanceCredit)];
    }
    expect(rows).toEqual({
      '1101': ['9300.88', '0.00'], // الخزنة الرئيسية
      '1103': ['859.52', '0.00'], // العملاء
      '1104': ['2966.14', '0.00'], // المخزون
      '1105': ['189.00', '0.00'], // ضريبة المشتريات
      '2101': ['0.00', '0.00'], // الموردين
      '2102': ['0.00', '239.40'], // ضريبة المبيعات
      '3101': ['0.00', '10000.00'], // رأس المال
      '3102': ['0.00', '2930.00'], // أرصدة افتتاحية
      '4101': ['0.00', '1881.00'], // المبيعات
      '4102': ['171.00', '0.00'], // مردودات المبيعات
      '5101': ['1281.82', '0.00'], // تكلفة البضاعة المباعة
      '5102': ['32.04', '0.00'], // فروق وتسويات المخزون
      '5201': ['250.00', '0.00'], // مصروفات عامة
    });
    expect(d.totals.balanceDebit).toBe('15050.40');
    expect(d.totals.balanceCredit).toBe('15050.40');
    expect(d.balanced).toBe(true);
    // net profit = 1,881.00 - 171.00 - 1,281.82 - 32.04 - 250.00 = 146.14
    const net =
      cents(rows['4101'][1]) -
      cents(rows['4102'][0]) -
      cents(rows['5101'][0]) -
      cents(rows['5102'][0]) -
      cents(rows['5201'][0]);
    expect(net).toBe(14614);
  });

  it('W5-23b Item card brush + Maadi -> 11 movements (the 10 of W4-23 + SALE -24 of SI-2026-000004, totalCost "-256.36"), quantity 73, avgCost 10.6818', async () => {
    const res = await api().get(
      `/stock-movements/item-card?productId=${ctx.w2brush}&warehouseId=${ctx.w2warehouse}`,
      ctx.w5token,
    );
    expectStatus(res, 200);
    const card = res.body.data;
    const movements = list(card.movements);
    expect(movements).toHaveLength(11);
    const m = movements[10];
    expect([m.type, m.quantity, m.sourceCode, m.totalCost]).toEqual([
      'SALE',
      '-24',
      'SI-2026-000004',
      '-256.36',
    ]);
    expect([card.quantity, card.avgCost]).toEqual(['73', '10.6818']);
  });

  it('W5-24 Integrity check -> ok true, the 5 checks ok (DOCUMENTS_HAVE_ENTRIES: 11 documents); INVENTORY_VALUE Maadi ledger 2709.78 vs stock 2709.77 ("0.01" rounding), Nasr City 256.36 = 256.36, total 2966.14 vs 2966.13 (difference "0.01", under 1.00)', async () => {
    const res = await api().get('/accounts/integrity', ctx.w5token);
    expectStatus(res, 200);
    const d = res.body.data;
    expect(d.ok).toBe(true);
    const checks = list(d.checks);
    expect(checks.map((c) => [c.name, c.ok])).toEqual([
      ['ENTRIES_BALANCED', true],
      ['LEDGER_BALANCED', true],
      ['DOCUMENTS_HAVE_ENTRIES', true],
      ['PARTY_LINES', true],
      ['INVENTORY_VALUE', true],
    ]);
    expect(checks[2].details.documents).toBe(11);
    const inv = checks[4].details;
    const row = (w: string) =>
      list(inv.warehouses).find(
        (r) => r.warehouseId === (w as unknown as Json),
      );
    const maadi = row(ctx.w2warehouse);
    expect([maadi?.ledger, maadi?.stockValue, maadi?.difference]).toEqual([
      '2709.78',
      '2709.77',
      '0.01',
    ]);
    const nasr = row(ctx.w3nasr);
    expect([nasr?.ledger, nasr?.stockValue, nasr?.difference]).toEqual([
      '256.36',
      '256.36',
      '0.00',
    ]);
    expect([
      inv.total.ledger,
      inv.total.stockValue,
      inv.total.difference,
    ]).toEqual(['2966.14', '2966.13', '0.01']);
  });
}
