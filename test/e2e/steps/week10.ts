/**
 * requests.http "WEEK 10 - THE BIG TEST" (W10-0 ...), step by step, right
 * after Week 9 (W9-11) on the same data: مصاريف الشراء (landed cost, LC).
 * Shipping, customs, clearance ... paid for a POSTED purchase invoice are
 * spread over its STOCK lines; the share of the goods still in the warehouse
 * raises their average cost (1104), the share of the goods already gone goes
 * to 5101 (doc/week10/00-overview.txt, doc/week10/landed-cost.txt).
 * "Today" is the fixed clock 2026-12-07 (test/e2e/env.ts).
 * Tokens: w10token (admin, مدير النظام), ctx.w6sara (sara, بياع, Nasr City:
 * no purchase-costs key).
 * The story: the invoice PI-2026-000002 of W9-7 (ctx.w9pi2: paste 12 x 20,
 * electric brush 2 x 380, Maadi), the products w7paste معجون and
 * w8electric فرشة كهربائية, the cash box acc-1101.
 * The steps are added task by task (Task 1: W10-0; Task 2: W10-1, W10-2;
 * Task 3: W10-3 ... W10-8; Task 4: W10-9 ... W10-11, the end).
 */
import {
  entriesOf,
  entryLines,
  expectError,
  expectStatus,
  id,
  itemCard,
  list,
  text,
  type Json,
} from '../app';
import { api, ctx } from '../context';
import { stripCost } from '../../../src/utils/permissions/cost-fields.interceptor';

const post = (path: string, body?: object) =>
  api().post(path, body, ctx.w10token);
const patch = (path: string, body: object) =>
  api().patch(path, body, ctx.w10token);
const get = async (path: string) => {
  const res = await api().get(path, ctx.w10token);
  expectStatus(res, 200);
  return res.body.data;
};

/**
 * The allocation of a purchase cost by product name: [baseQuantity,
 * landedCost, onHandShare, stockCost, cogsCost]; also checks that the rows
 * come in the invoice-line id order (the order of the allocation).
 */
const allocations = (d: Json) => {
  const rows = list(d.allocations);
  const ids = rows.map((a) => text(a.purchaseInvoiceLineId));
  expect(ids).toEqual([...ids].sort());
  return Object.fromEntries(
    rows.map((a) => [
      text(a.product.name),
      [a.baseQuantity, a.landedCost, a.onHandShare, a.stockCost, a.cogsCost],
    ]),
  );
};

/** A valid body of the story (LC-1): shipping 150 on credit to السريع, on PI-2. */
const lc1Body = (rest: object = {}) => ({
  costDate: '2026-12-07',
  purchaseInvoiceId: ctx.w9pi2,
  supplierId: ctx.w10shipper,
  reference: 'بوليصة 5521',
  lines: [{ type: 'SHIPPING', amount: 150 }],
  ...rest,
});

/** The audit lines of the purchase costs (admin; read-only check), oldest first. */
const costAudit = async () =>
  list((await get('/audit-logs?entityType=PurchaseCost&pageSize=100')).items)
    .map((l) => [l.action, l.entityCode])
    .reverse();

/** The entries of a document: [code, totalDebit, lines in short form], oldest first. */
const entries = async (sourceCode: string) =>
  (await entriesOf(api(), sourceCode, ctx.w10token)).map((e) => [
    e.code,
    e.totalDebit,
    entryLines(e),
  ]);

/** The item card of a product in Maadi (read-only). */
const card = (productId: string) =>
  itemCard(api(), productId, ctx.w2warehouse, ctx.w10token);

/** The quantity and average of the paste and the electric brush in Maadi. */
const averages = async () => [
  [(await card(ctx.w7paste)).quantity, (await card(ctx.w7paste)).avgCost],
  [(await card(ctx.w8electric)).quantity, (await card(ctx.w8electric)).avgCost],
];

/** The newest movement of a product in Maadi, in short form. */
const lastMove = async (productId: string) => {
  const movements = list((await card(productId)).movements);
  const m = movements[movements.length - 1];
  return [
    m.type,
    m.quantity,
    m.unitCost,
    m.totalCost,
    m.balanceAfter,
    m.avgCostAfter,
    m.sourceType,
    m.sourceCode,
  ];
};

/** How many journal entries and stock movements exist (read-only). */
const counts = async () => [
  (await get('/journal-entries?pageSize=1')).meta.total,
  (await get('/stock-movements?pageSize=1')).meta.total,
];

/** A balance as GET /supplier/:id or /customer/:id gives it. */
const balance = async (path: string) => (await get(path)).balance;

/** Every account of the chart (the tree of GET /accounts, flattened). */
const flatten = (nodes: Json[]): Json[] =>
  nodes.flatMap((n) => [n, ...flatten(list(n.children ?? []))]);

export function week10(): void {
  it('W10-0 Login as admin -> 201 (@w10token), 102 permissions (96 before Week 11 Prompt 1); GET /roles -> مدير 100, محاسب 68 (94 / 63 before Week 11 Prompt 1), بياع 14, أمين مخزن 15, عرض فقط 11 (مدير and محاسب have the 4 purchase-costs keys, the others none); GET /permissions -> 102 keys, المشتريات 14; the default chart 37 accounts (35 before Week 11 Prompt 1; none of them is of Week 10, decision 12)', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    const user = res.body.data.user;
    expect(user.role.isSuperAdmin).toBe(true);
    expect(list(user.permissions)).toHaveLength(102); // 92 before Week 10 Task 1, 96 before Week 11 Prompt 1
    ctx.w10token = id(res.body.data.access_token);

    const roles = await api().get('/roles', ctx.w10token);
    expectStatus(roles, 200);
    const keys = [
      'purchase-costs.view',
      'purchase-costs.create',
      'purchase-costs.post',
      'purchase-costs.cancel',
    ];
    expect(
      list(roles.body.data).map((r) => {
        const permissions = list(r.permissions).map(text);
        return [
          r.id,
          permissions.length,
          keys.filter((k) => permissions.includes(k)).length,
        ];
      }),
    ).toEqual([
      ['role-superadmin', 0, 0], // passes everything
      ['role-storekeeper', 15, 0], // أمين مخزن
      ['role-sales', 14, 0], // بياع
      ['role-viewer', 11, 0], // عرض فقط
      ['role-accountant', 68, 4], // محاسب (59 before Week 10 Task 1, 63 before Week 11 Prompt 1)
      ['role-admin', 100, 4], // مدير (90 before Week 10 Task 1, 94 before Week 11 Prompt 1)
    ]);
    // the new keys were appended by the migration: right before the 5 of Week 11
    // (the last 4 of the list before Week 11 Prompt 1)
    const accountant = list(roles.body.data).find(
      (r) => r.id === ('role-accountant' as unknown as Json),
    )!;
    expect(list(accountant.permissions).slice(-9, -5).map(text)).toEqual(keys);

    const permissions = await api().get('/permissions', ctx.w10token);
    expectStatus(permissions, 200);
    const groups = list(permissions.body.data);
    const all = groups.flatMap((g) => list(g.items));
    expect(all).toHaveLength(102); // 92 before Week 10 Task 1, 96 before Week 11 Prompt 1
    const purchases = groups.find(
      (g) => g.group === ('المشتريات' as unknown as Json),
    )!;
    expect(
      list(purchases.items)
        .slice(-4)
        .map((p) => [p.key, p.label]),
    ).toEqual([
      ['purchase-costs.view', 'عرض مصاريف الشراء'],
      ['purchase-costs.create', 'إنشاء مصاريف الشراء'],
      ['purchase-costs.post', 'ترحيل مصاريف الشراء'],
      ['purchase-costs.cancel', 'إلغاء مصاريف الشراء'],
    ]);
    expect(list(purchases.items)).toHaveLength(14); // 10 before Week 10 Task 1

    const chart = await api().get('/accounts', ctx.w10token);
    expectStatus(chart, 200);
    const defaults = flatten(list(chart.body.data)).filter((a) =>
      text(a.id).startsWith('acc-'),
    );
    expect(defaults).toHaveLength(37); // no new account in Week 10; 35 before Week 11 Prompt 1
  });

  it('W10-1 POST /supplier «شركة السريع للشحن» -> 201 (@w10shipper). Refused POST /purchase-costs (nothing saved, no LC number used): an unknown purchaseInvoiceId -> 400 DOES_NOT_EXIST; costDate 2026-12-06 (before the invoice) -> 400 BAD_REQUEST field costDate; cashAccountId AND supplierId -> 400 field cashAccountId; neither -> 400 field cashAccountId; cashAccountId acc-1104 (not a cash account) -> 400 field cashAccountId; lines [] -> 400 VALIDATION_FAILED field lines; amount 0 -> 400 VALIDATION_FAILED field lines.0.amount', async () => {
    const supplier = await post('/supplier', { name: 'شركة السريع للشحن' });
    expectStatus(supplier, 201);
    ctx.w10shipper = id(supplier.body.data.id);

    expectError(
      await post(
        '/purchase-costs',
        lc1Body({ purchaseInvoiceId: 'no-such-invoice' }),
      ),
      400,
      'DOES_NOT_EXIST',
      'purchaseInvoiceId',
      'purchaseInvoiceId does not exist',
    );
    expectError(
      await post('/purchase-costs', lc1Body({ costDate: '2026-12-06' })),
      400,
      'BAD_REQUEST',
      'costDate',
      'costDate must be on or after invoiceDate',
    );
    expectError(
      await post('/purchase-costs', lc1Body({ cashAccountId: 'acc-1101' })),
      400,
      'BAD_REQUEST',
      'cashAccountId',
      'Send cashAccountId OR supplierId',
    );
    expectError(
      await post('/purchase-costs', lc1Body({ supplierId: undefined })),
      400,
      'BAD_REQUEST',
      'cashAccountId',
      'Send cashAccountId OR supplierId',
    );
    expectError(
      await post(
        '/purchase-costs',
        lc1Body({ supplierId: undefined, cashAccountId: 'acc-1104' }),
      ),
      400,
      'BAD_REQUEST',
      'cashAccountId',
      'cashAccountId must be a cash account (a leaf account with isCash)',
    );
    expectError(
      await post('/purchase-costs', lc1Body({ lines: [] })),
      400,
      'VALIDATION_FAILED',
      'lines',
    );
    expectError(
      await post(
        '/purchase-costs',
        lc1Body({ lines: [{ type: 'SHIPPING', amount: 0 }] }),
      ),
      400,
      'VALIDATION_FAILED',
      'lines.0.amount',
    );

    // nothing saved
    const all = await get('/purchase-costs');
    expect(all.meta.total).toBe(0);
    expect(await costAudit()).toEqual([]);
  });

  it('W10-2 POST /purchase-costs { PI-2, supplierId السريع, reference «بوليصة 5521», SHIPPING 150 } -> 201 "Purchase cost created successfully", LC-2026-000001 DRAFT (@w10lc1), Maadi (the invoice\'s branch / warehouse), allocationMethod VALUE, totalAmount 150; allocations paste 12 / 36, electric 2 / 114 (150 x 240 / 1000, the last takes the rest), onHandShare / stockCost / cogsCost null. PATCH { allocationMethod: QUANTITY } -> 128.57 / 21.43; PATCH { allocationMethod: VALUE } -> 36 / 114 again. GET ?purchaseInvoiceId=PI-2 -> 1 item (the invoice code, the payee, no lines / allocations); audit CREATE, UPDATE, UPDATE. sara (بياع) GET /purchase-costs -> 403', async () => {
    const res = await post('/purchase-costs', lc1Body());
    expectStatus(res, 201);
    expect(res.body.message).toBe('Purchase cost created successfully');
    const d = res.body.data;
    ctx.w10lc1 = id(d.id);
    expect([
      d.code,
      d.status,
      d.costDate,
      d.allocationMethod,
      d.totalAmount,
      d.reference,
      d.cashAccountId,
      d.supplierId,
      d.branchId,
      d.warehouseId,
    ]).toEqual([
      'LC-2026-000001',
      'DRAFT',
      '2026-12-07T00:00:00.000Z',
      'VALUE',
      '150',
      'بوليصة 5521',
      null,
      ctx.w10shipper,
      ctx.w2branch,
      ctx.w2warehouse,
    ]);
    expect([
      d.purchaseInvoice.code,
      d.purchaseInvoice.invoiceDate,
      d.purchaseInvoice.supplier.name,
      d.supplier.name,
      d.cashAccount,
    ]).toEqual([
      'PI-2026-000002',
      '2026-12-07T00:00:00.000Z',
      'شركة النيل للأدوات',
      'شركة السريع للشحن',
      null,
    ]);
    expect(list(d.lines).map((l) => [l.type, l.amount, l.notes])).toEqual([
      ['SHIPPING', '150', null],
    ]);
    expect(allocations(d)).toEqual({
      'معجون نعناع': ['12', '36', null, null, null],
      'فرشة كهربائية': ['2', '114', null, null, null],
    });
    expect(
      list(d.allocations)
        .map((a) => text(a.purchaseInvoiceLineId))
        .sort(),
    ).toEqual([...ctx.w9pi2lines].sort());

    const byQuantity = await patch(`/purchase-costs/${ctx.w10lc1}`, {
      allocationMethod: 'QUANTITY',
    });
    expectStatus(byQuantity, 200);
    expect(byQuantity.body.message).toBe('Purchase cost updated successfully');
    expect([
      byQuantity.body.data.allocationMethod,
      byQuantity.body.data.totalAmount,
    ]).toEqual(['QUANTITY', '150']);
    expect(allocations(byQuantity.body.data)).toEqual({
      'معجون نعناع': ['12', '128.57', null, null, null],
      'فرشة كهربائية': ['2', '21.43', null, null, null],
    });

    const byValue = await patch(`/purchase-costs/${ctx.w10lc1}`, {
      allocationMethod: 'VALUE',
    });
    expectStatus(byValue, 200);
    expect(allocations(byValue.body.data)).toEqual({
      'معجون نعناع': ['12', '36', null, null, null],
      'فرشة كهربائية': ['2', '114', null, null, null],
    });
    expect([
      byValue.body.data.code,
      byValue.body.data.status,
      byValue.body.data.reference,
      byValue.body.data.supplierId,
    ]).toEqual(['LC-2026-000001', 'DRAFT', 'بوليصة 5521', ctx.w10shipper]);

    const one = await get(`/purchase-costs?purchaseInvoiceId=${ctx.w9pi2}`);
    expect(one.meta.total).toBe(1);
    const [item] = list(one.items);
    expect([
      item.code,
      item.status,
      item.totalAmount,
      item.purchaseInvoice.code,
      item.supplier.name,
      item.lines,
      item.allocations,
    ]).toEqual([
      'LC-2026-000001',
      'DRAFT',
      '150',
      'PI-2026-000002',
      'شركة السريع للشحن',
      undefined,
      undefined,
    ]);

    expect(await costAudit()).toEqual([
      ['CREATE', 'LC-2026-000001'],
      ['UPDATE', 'LC-2026-000001'],
      ['UPDATE', 'LC-2026-000001'],
    ]);

    const sara = await api().get('/purchase-costs', ctx.w6sara);
    expectError(sara, 403, 'FORBIDDEN');
  });

  it('W10-3 POST /purchase-costs/:lc1/post -> 201 "Purchase cost posted successfully", POSTED; allocations paste 12 / 36 / share 1 / stock 36 / 5101 0, electric 2 / 114 / 1 / 114 / 0 (nothing left the warehouse yet); JE-2026-000042 (150): 1104 Dr 150 (Maadi), 2101 Cr 150 (السريع); السريع 150.00; Maadi paste 40 @ 24.4 (a LANDED_COST movement: quantity 0, unitCost 0, totalCost +36, balance 40), electric 4 @ 418.5 (+114); post again -> 409 INVALID_STATUS; audit POST', async () => {
    const res = await post(`/purchase-costs/${ctx.w10lc1}/post`);
    expectStatus(res, 201);
    expect(res.body.message).toBe('Purchase cost posted successfully');
    const d = res.body.data;
    expect([d.code, d.status, d.totalAmount]).toEqual([
      'LC-2026-000001',
      'POSTED',
      '150',
    ]);
    expect(d.postedBy).toBeTruthy();
    expect(d.postedDate).toBeTruthy();
    expect(allocations(d)).toEqual({
      'معجون نعناع': ['12', '36', '1', '36', '0'],
      'فرشة كهربائية': ['2', '114', '1', '114', '0'],
    });

    expect(await entries('LC-2026-000001')).toEqual([
      ['JE-2026-000042', '150', ['1104 Dr 150', '2101 Cr 150']],
    ]);
    const [entry] = await entriesOf(api(), 'LC-2026-000001', ctx.w10token);
    expect([
      entry.entryDate,
      entry.sourceType,
      entry.branchId,
      entry.description,
      list(entry.lines).map((l) => [l.warehouseId, l.supplierId]),
    ]).toEqual([
      '2026-12-07T00:00:00.000Z',
      'LC',
      ctx.w2branch,
      'مصاريف شراء LC-2026-000001 - PI-2026-000002 - شركة السريع للشحن',
      [
        [ctx.w2warehouse, null],
        [null, ctx.w10shipper],
      ],
    ]);
    expect(await balance(`/supplier/${ctx.w10shipper}`)).toBe('150.00');

    expect(await averages()).toEqual([
      ['40', '24.4'], // (40 x 23.5 + 36) / 40
      ['4', '418.5'], // (4 x 390 + 114) / 4
    ]);
    expect(await lastMove(ctx.w7paste)).toEqual([
      'LANDED_COST',
      '0',
      '0',
      '36',
      '40',
      '24.4',
      'LC',
      'LC-2026-000001',
    ]);
    expect(await lastMove(ctx.w8electric)).toEqual([
      'LANDED_COST',
      '0',
      '0',
      '114',
      '4',
      '418.5',
      'LC',
      'LC-2026-000001',
    ]);

    expectError(
      await post(`/purchase-costs/${ctx.w10lc1}/post`),
      409,
      'INVALID_STATUS',
      'status',
      'This purchase cost is POSTED: only a DRAFT purchase cost can be posted',
    );
    expect((await costAudit()).slice(-1)).toEqual([['POST', 'LC-2026-000001']]);
  });

  it("W10-4 POST /sales-invoices CREDIT to الأمل, Maadi: 10 paste x 35 + 3 electric x 650 -> post (@w10si10): SI-2026-000010 subTotal 2300, tax 49, net 2349, taxes [{ 0, 1950.00, 0.00 }, { 14, 350.00, 49.00 }]; JE-2026-000043 (3848.50): 1103 Dr 2349, 4101 Cr 2300, 2102 Cr 49, 5101 Dr 1499.50, 1104 Cr 1499.50 (= 10 x 24.4 + 3 x 418.5: the sale takes the cost WITH the shipping); الأمل 2762.25; Maadi paste 30, electric 1 (the averages don't move)", async () => {
    const created = await post('/sales-invoices', {
      invoiceDate: '2026-12-07',
      paymentType: 'CREDIT',
      customerId: ctx.w9customer,
      branchId: ctx.w2branch,
      warehouseId: ctx.w2warehouse,
      lines: [
        {
          productId: ctx.w7paste,
          itemUnitId: ctx.w2piece,
          quantity: 10,
          unitPrice: 35,
        },
        {
          productId: ctx.w8electric,
          itemUnitId: ctx.w2piece,
          quantity: 3,
          unitPrice: 650,
        },
      ],
    });
    expectStatus(created, 201);
    ctx.w10si10 = id(created.body.data.id);
    const res = await post(`/sales-invoices/${ctx.w10si10}/post`);
    expectStatus(res, 201);
    const d = res.body.data;
    expect([
      d.code,
      d.status,
      d.subTotal,
      d.taxValue,
      d.netTotal,
      d.totalCost,
    ]).toEqual(['SI-2026-000010', 'POSTED', '2300', '49', '2349', '1499.5']);
    expect(
      list(d.taxes).map((t) => [t.taxPercent, t.taxableAmount, t.taxValue]),
    ).toEqual([
      ['0', '1950.00', '0.00'],
      ['14', '350.00', '49.00'],
    ]);
    expect(await entries('SI-2026-000010')).toEqual([
      [
        'JE-2026-000043',
        '3848.5',
        [
          '1103 Dr 2349',
          '4101 Cr 2300',
          '2102 Cr 49',
          '5101 Dr 1499.5',
          '1104 Cr 1499.5',
        ],
      ],
    ]);
    expect(await balance(`/customer/${ctx.w9customer}`)).toBe('2762.25');
    expect(await averages()).toEqual([
      ['30', '24.4'],
      ['1', '418.5'],
    ]);
  });

  it('W10-5 POST /purchase-costs { PI-2, cashAccountId acc-1101, CUSTOMS 200 + CLEARANCE 50 } -> 201 LC-2026-000002 (@w10lc2), 250, allocation 60 / 190 -> post: paste share 0.75 (40 -> 30), stock 45, 5101 15; electric 0.25 (4 -> 1), 47.50 / 142.50; JE-2026-000044 (250): 1104 Dr 92.50, 5101 Dr 157.50, 1101 Cr 250; Maadi paste 30 @ 25.9, electric 1 @ 466', async () => {
    const created = await post('/purchase-costs', {
      costDate: '2026-12-07',
      purchaseInvoiceId: ctx.w9pi2,
      cashAccountId: 'acc-1101',
      lines: [
        { type: 'CUSTOMS', amount: 200 },
        { type: 'CLEARANCE', amount: 50 },
      ],
    });
    expectStatus(created, 201);
    const draft = created.body.data;
    ctx.w10lc2 = id(draft.id);
    expect([
      draft.code,
      draft.status,
      draft.totalAmount,
      draft.allocationMethod,
      draft.cashAccount.code,
      draft.supplier,
    ]).toEqual(['LC-2026-000002', 'DRAFT', '250', 'VALUE', '1101', null]);
    expect(allocations(draft)).toEqual({
      'معجون نعناع': ['12', '60', null, null, null],
      'فرشة كهربائية': ['2', '190', null, null, null],
    });

    const res = await post(`/purchase-costs/${ctx.w10lc2}/post`);
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    expect(allocations(res.body.data)).toEqual({
      'معجون نعناع': ['12', '60', '0.75', '45', '15'],
      'فرشة كهربائية': ['2', '190', '0.25', '47.5', '142.5'],
    });
    expect(await entries('LC-2026-000002')).toEqual([
      [
        'JE-2026-000044',
        '250',
        ['1104 Dr 92.5', '5101 Dr 157.5', '1101 Cr 250'],
      ],
    ]);
    const [entry] = await entriesOf(api(), 'LC-2026-000002', ctx.w10token);
    expect(entry.description).toBe(
      'مصاريف شراء LC-2026-000002 - PI-2026-000002 - الخزنة الرئيسية',
    );
    expect(await averages()).toEqual([
      ['30', '25.9'], // (30 x 24.4 + 45) / 30
      ['1', '466'], // 418.5 + 47.50
    ]);
    expect(await lastMove(ctx.w7paste)).toEqual([
      'LANDED_COST',
      '0',
      '0',
      '45',
      '30',
      '25.9',
      'LC',
      'LC-2026-000002',
    ]);
    expect(await lastMove(ctx.w8electric)).toEqual([
      'LANDED_COST',
      '0',
      '0',
      '47.5',
      '1',
      '466',
      'LC',
      'LC-2026-000002',
    ]);
  });

  it('W10-6 POST /purchase-invoices/:pi2/cancel -> 400 BAD_REQUEST field status "This invoice has 2 POSTED purchase cost(s): cancel them first": PI-2 still POSTED, no new entry, no new movement; PATCH LC-1 (POSTED) -> 409 INVALID_STATUS; DELETE LC-1 -> 409 INVALID_STATUS', async () => {
    const before = await counts();
    expectError(
      await post(`/purchase-invoices/${ctx.w9pi2}/cancel`),
      400,
      'BAD_REQUEST',
      'status',
      'This invoice has 2 POSTED purchase cost(s): cancel them first',
    );
    expect((await get(`/purchase-invoices/${ctx.w9pi2}`)).status).toBe(
      'POSTED',
    );
    expect(await counts()).toEqual(before);
    expect(await averages()).toEqual([
      ['30', '25.9'],
      ['1', '466'],
    ]);

    expectError(
      await patch(`/purchase-costs/${ctx.w10lc1}`, { notes: 'تعديل' }),
      409,
      'INVALID_STATUS',
      'status',
      'This purchase cost is POSTED: only a DRAFT purchase cost can be edited',
    );
    expectError(
      await api().delete(`/purchase-costs/${ctx.w10lc1}`, ctx.w10token),
      409,
      'INVALID_STATUS',
      'status',
      'This purchase cost is POSTED: only a DRAFT purchase cost can be deleted',
    );
    expect(await counts()).toEqual(before);
  });

  it('W10-7 POST /purchase-costs/:lc1/cancel -> 201 "Purchase cost cancelled successfully", CANCELLED (the allocations stay as posted); LANDED_COST_CANCEL movements: paste -27.00 (36 x 0.75), electric -28.50 (114 x 0.25); JE-2026-000045 (150), the reversal: 1104 Cr 55.50, 2101 Dr 150, 5102 Cr 94.50 (the part of the shipping the sale already took through the higher average: 10 x 0.90 + 3 x 28.50); JE-2026-000042 CANCELLED; السريع 0.00; Maadi paste 30 @ 25, electric 1 @ 437.5; cancel again -> 409 INVALID_STATUS; audit CANCEL', async () => {
    const res = await post(`/purchase-costs/${ctx.w10lc1}/cancel`);
    expectStatus(res, 201);
    expect(res.body.message).toBe('Purchase cost cancelled successfully');
    const d = res.body.data;
    expect(d.status).toBe('CANCELLED');
    expect(d.cancelledBy).toBeTruthy();
    expect(d.cancelledDate).toBeTruthy();
    expect(allocations(d)).toEqual({
      'معجون نعناع': ['12', '36', '1', '36', '0'],
      'فرشة كهربائية': ['2', '114', '1', '114', '0'],
    });

    expect(await lastMove(ctx.w7paste)).toEqual([
      'LANDED_COST_CANCEL',
      '0',
      '0',
      '-27',
      '30',
      '25', // (30 x 25.9 - 27) / 30
      'LC',
      'LC-2026-000001',
    ]);
    expect(await lastMove(ctx.w8electric)).toEqual([
      'LANDED_COST_CANCEL',
      '0',
      '0',
      '-28.5',
      '1',
      '437.5', // 466 - 28.50
      'LC',
      'LC-2026-000001',
    ]);
    expect(await averages()).toEqual([
      ['30', '25'],
      ['1', '437.5'],
    ]);

    const all = await entriesOf(api(), 'LC-2026-000001', ctx.w10token);
    expect(
      all.map((e) => [
        e.code,
        e.status,
        e.isReversal,
        e.totalDebit,
        entryLines(e),
      ]),
    ).toEqual([
      [
        'JE-2026-000042',
        'CANCELLED',
        false,
        '150',
        ['1104 Dr 150', '2101 Cr 150'],
      ],
      [
        'JE-2026-000045',
        'POSTED',
        true,
        '150',
        ['1104 Cr 55.5', '2101 Dr 150', '5102 Cr 94.5'],
      ],
    ]);
    expect(all[1].entryDate).toBe('2026-12-07T00:00:00.000Z');
    expect(await balance(`/supplier/${ctx.w10shipper}`)).toBe('0.00');

    expectError(
      await post(`/purchase-costs/${ctx.w10lc1}/cancel`),
      409,
      'INVALID_STATUS',
      'status',
      'This purchase cost is CANCELLED: only a POSTED purchase cost can be cancelled',
    );
    expect((await costAudit()).slice(-1)).toEqual([
      ['CANCEL', 'LC-2026-000001'],
    ]);
  });

  it('W10-8 POST /purchase-costs { PI-2, supplierId النيل, QUANTITY, LOADING 30 } -> 201 LC-2026-000003 DRAFT, allocation 25.71 / 4.29 (30 x 12 / 14, the electric takes the rest) -> GET 200 -> DELETE 200 "Purchase cost deleted successfully" -> GET 404; no entry, no movement', async () => {
    const before = await counts();
    const created = await post('/purchase-costs', {
      costDate: '2026-12-07',
      purchaseInvoiceId: ctx.w9pi2,
      supplierId: ctx.w9supplier,
      allocationMethod: 'QUANTITY',
      lines: [{ type: 'LOADING', amount: 30 }],
    });
    expectStatus(created, 201);
    const d = created.body.data;
    const lc3 = id(d.id);
    expect([d.code, d.status, d.totalAmount, d.supplier.name]).toEqual([
      'LC-2026-000003',
      'DRAFT',
      '30',
      'شركة النيل للأدوات',
    ]);
    expect(allocations(d)).toEqual({
      'معجون نعناع': ['12', '25.71', null, null, null],
      'فرشة كهربائية': ['2', '4.29', null, null, null],
    });

    expect((await get(`/purchase-costs/${lc3}`)).code).toBe('LC-2026-000003');
    const del = await api().delete(`/purchase-costs/${lc3}`, ctx.w10token);
    expectStatus(del, 200);
    expect(del.body.message).toBe('Purchase cost deleted successfully');
    expectError(
      await api().get(`/purchase-costs/${lc3}`, ctx.w10token),
      404,
      'NOT_FOUND',
    );
    expect(await entries('LC-2026-000003')).toEqual([]);
    expect(await counts()).toEqual(before);
    expect((await costAudit()).slice(-2)).toEqual([
      ['CREATE', 'LC-2026-000003'],
      ['DELETE', 'LC-2026-000003'],
    ]);
  });

  it('W10-9 GET /purchase-invoices/:pi2 -> 200: landedCost 250.00 (the POSTED LC-2 only: LC-1 is cancelled, LC-3 deleted); paste landedCost 60.00, landedUnitCost 25 (20 + 60 / 12); electric 190.00 / 475 (380 + 190 / 2); stockUnitCost still 20 / 380; none of the 3 without cost.view; a SERVICE line -> landedCost 0.00, landedUnitCost null; an invoice without costs -> 0.00; the list has no new key. The item card of the paste in Maadi, the last 5 movements: PURCHASE +12 (40 @ 23.5), LANDED_COST 0 / +36 (24.4), SALE -10 / -244 (24.4), LANDED_COST 0 / +45 (25.9), LANDED_COST_CANCEL 0 / -27 (25); GET /stock-movements?type=LANDED_COST / LANDED_COST_CANCEL -> 4 / 2', async () => {
    const res = await api().get(
      `/purchase-invoices/${ctx.w9pi2}`,
      ctx.w10token,
    );
    expectStatus(res, 200);
    const d = res.body.data;
    expect([d.code, d.status, d.landedCost]).toEqual([
      'PI-2026-000002',
      'POSTED',
      '250.00',
    ]);
    expect(
      list(d.lines).map((l) => [
        l.product.name,
        l.baseQuantity,
        l.stockUnitCost,
        l.landedCost,
        l.landedUnitCost,
      ]),
    ).toEqual([
      ['معجون نعناع', '12', '20', '60.00', '25'],
      ['فرشة كهربائية', '2', '380', '190.00', '475'],
    ]);
    // a user without cost.view: the interceptor (stripCost) removes them
    expect(JSON.stringify(stripCost(res.body))).not.toContain('landed');

    // the first invoice: no purchase cost on it
    const all = list((await get('/purchase-invoices?pageSize=100')).items);
    for (const item of all) {
      expect(Object.keys(item)).not.toContain('landedCost');
    }
    const pi1 = all.find((i) => text(i.code) === 'PI-2026-000001')!;
    const old = await get(`/purchase-invoices/${text(pi1.id)}`);
    expect(old.landedCost).toBe('0.00');
    for (const line of list(old.lines)) {
      expect([line.landedCost, line.landedUnitCost]).toEqual([
        '0.00',
        line.stockUnitCost,
      ]);
    }

    const movements = list((await card(ctx.w7paste)).movements).slice(-5);
    expect(
      movements.map((m) => [
        m.type,
        m.quantity,
        m.totalCost,
        m.balanceAfter,
        m.avgCostAfter,
      ]),
    ).toEqual([
      ['PURCHASE', '12', '240', '40', '23.5'],
      ['LANDED_COST', '0', '36', '40', '24.4'],
      ['SALE', '-10', '-244', '30', '24.4'],
      ['LANDED_COST', '0', '45', '30', '25.9'],
      ['LANDED_COST_CANCEL', '0', '-27', '30', '25'],
    ]);
    expect([
      (await get('/stock-movements?type=LANDED_COST')).meta.total,
      (await get('/stock-movements?type=LANDED_COST_CANCEL')).meta.total,
    ]).toEqual([4, 2]);
  });

  it('W10-10 GET /purchase-costs/summary?dateFrom=2026-12-07&dateTo=2026-12-07 -> 200 "Purchase costs summary returned successfully": count 1, 250.00 = 92.50 stock + 157.50 COGS, CUSTOMS 200.00, CLEARANCE 50.00, PI-2026-000002 النيل 250.00 (LC-1 cancelled, LC-3 deleted: not counted). supplierId = the supplier of the GOODS: النيل -> the same, السريع (the payee of LC-1) -> count 0; Nasr City / the day before -> count 0; dateFrom after dateTo -> 400 field dateTo; an unknown branchId / supplierId -> 404; without cost.view: no stockCost / cogsCost; sara (بياع) -> 403', async () => {
    const day = 'dateFrom=2026-12-07&dateTo=2026-12-07';
    const path = `/purchase-costs/summary?${day}`;
    const res = await api().get(path, ctx.w10token);
    expectStatus(res, 200);
    expect(res.body.message).toBe(
      'Purchase costs summary returned successfully',
    );
    const summary = {
      count: 1,
      totalAmount: '250.00',
      stockCost: '92.50',
      cogsCost: '157.50',
      byType: [
        { type: 'CUSTOMS', amount: '200.00' },
        { type: 'CLEARANCE', amount: '50.00' },
      ],
      byInvoice: [
        {
          purchaseInvoiceId: ctx.w9pi2,
          code: 'PI-2026-000002',
          supplierName: 'شركة النيل للأدوات',
          amount: '250.00',
        },
      ],
    };
    expect(res.body.data).toEqual(summary);
    const hidden = Object.keys(stripCost(res.body).data);
    expect(hidden).toEqual(['count', 'totalAmount', 'byType', 'byInvoice']);

    expect(await get(`${path}&supplierId=${ctx.w9supplier}`)).toEqual(summary);
    expect(await get(`${path}&branchId=${ctx.w2branch}`)).toEqual(summary);
    expect(await get('/purchase-costs/summary')).toEqual(summary); // no dates
    const empty = {
      count: 0,
      totalAmount: '0.00',
      stockCost: '0.00',
      cogsCost: '0.00',
      byType: [],
      byInvoice: [],
    };
    for (const query of [
      `${day}&supplierId=${ctx.w10shipper}`,
      `${day}&branchId=${ctx.w3nasrBranch}`,
      'dateTo=2026-12-06',
    ]) {
      expect(await get(`/purchase-costs/summary?${query}`)).toEqual(empty);
    }

    const refused = (query: string) =>
      api().get(`/purchase-costs/summary?${query}`, ctx.w10token);
    expectError(
      await refused('dateFrom=2026-12-08&dateTo=2026-12-07'),
      400,
      'BAD_REQUEST',
      'dateTo',
      'dateTo must be on or after dateFrom',
    );
    expectError(await refused('branchId=no-such'), 404, 'NOT_FOUND');
    expectError(await refused('supplierId=no-such'), 404, 'NOT_FOUND');
    expectError(await api().get(path, ctx.w6sara), 403, 'FORBIDDEN');
  });

  it('W10-11 The trial balance to 2026-12-07 -> 200, 24414.11 = 24414.11 (movement 48840.69), every account of the story; GET /accounts/integrity -> ok true (37 documents with entries: + SI-10, LC-1, LC-2), the inventory Maadi 2480.70 / 2480.68 (0.02), total 2737.06 / 2737.04 (0.02); the VAT report of the day: outputTax 293.65, inputTax 33.60, matchesLedger true, no purchase cost in it; the sales report of the day for الأمل: paste 294.00 (10 x 24.4 + 2 x 25), electric 1255.50 (3 x 418.5): the cost and the profit follow the averages, net 2680.00, profit 1002.32', async () => {
    const d = await get('/accounts/trial-balance?dateTo=2026-12-07');
    expect(
      Object.fromEntries(
        list(d.accounts).map((a) => [
          text(a.code),
          [a.balanceDebit, a.balanceCredit],
        ]),
      ),
    ).toEqual({
      '1101': ['4492.56', '0.00'], // الخزنة الرئيسية (- 250 LC-2)
      '110201': ['4495.00', '0.00'], // بنك مصر
      '1103': ['4372.17', '0.00'], // العملاء (+ 2349 الأمل)
      '1104': ['2737.06', '0.00'], // المخزون
      '1105': ['222.60', '0.00'], // ضريبة المشتريات (as W9-11: no VAT on the costs)
      '110601': ['0.00', '0.00'], // عهدة العربية
      '1107': ['0.00', '0.00'], // سلف وعهد الموظفين
      '2101': ['0.00', '1483.60'], // الموردين (السريع 0.00)
      '2102': ['0.00', '533.05'], // ضريبة المبيعات (+ 49)
      '3101': ['0.00', '10000.00'], // رأس المال
      '3102': ['0.00', '4930.00'], // أرصدة افتتاحية
      '4101': ['0.00', '7405.00'], // المبيعات (+ 2300)
      '4102': ['1505.00', '0.00'], // مردودات المبيعات
      '5101': ['4023.36', '0.00'], // تكلفة البضاعة المباعة (+ 1499.50 + 157.50)
      '5102': ['0.00', '62.46'], // فروق وتسويات المخزون (32.04 Dr - 94.50)
      '5103': ['421.36', '0.00'], // الهالك والتالف
      '5104': ['400.00', '0.00'], // مصروفات الضمان
      '5201': ['250.00', '0.00'], // مصروفات عامة
      '5202': ['1040.00', '0.00'], // وقود العربيات
      '5203': ['450.00', '0.00'], // صيانة العربيات
      '5207': ['5.00', '0.00'], // مصروفات بنكية
    });
    expect([
      d.totals.debit,
      d.totals.credit,
      d.totals.balanceDebit,
      d.totals.balanceCredit,
      d.balanced,
    ]).toEqual(['48840.69', '48840.69', '24414.11', '24414.11', true]);

    const integrity = await get('/accounts/integrity');
    expect(integrity.ok).toBe(true);
    const checks = list(integrity.checks);
    expect(new Set(checks.map((c) => c.ok))).toEqual(new Set([true]));
    const named = (name: string) =>
      checks.find((c) => text(c.name) === name)!.details;
    expect(named('DOCUMENTS_HAVE_ENTRIES').documents).toBe(37); // 34 + SI-10, LC-1, LC-2
    const inventory = named('INVENTORY_VALUE');
    const maadi = list(inventory.warehouses).find(
      (w) => text(w.warehouseId) === ctx.w2warehouse,
    )!;
    expect([maadi.ledger, maadi.stockValue, maadi.difference]).toEqual([
      '2480.70',
      '2480.68',
      '0.02',
    ]);
    expect([
      inventory.total.ledger,
      inventory.total.stockValue,
      inventory.total.difference,
    ]).toEqual(['2737.06', '2737.04', '0.02']);

    // the VAT report doesn't see the purchase costs (decision 12)
    const day = 'dateFrom=2026-12-07&dateTo=2026-12-07';
    const vat = await get(`/reports/vat?${day}`);
    expect([vat.outputTax, vat.inputTax, vat.matchesLedger]).toEqual([
      '293.65',
      '33.60',
      true,
    ]);
    expect(
      list(vat.documents).filter((x) => text(x.code).startsWith('LC')),
    ).toEqual([]);

    // the sales report: SI-10 at the averages WITH the shipping
    const sales = await get(
      `/reports/sales?groupBy=product&${day}&customerId=${ctx.w9customer}`,
    );
    const sold = (productId: string) => {
      const row = list(sales.rows).find((r) => text(r.key) === productId)!;
      return [row.quantity, row.netSales, row.totalCost, row.grossProfit];
    };
    expect([sold(ctx.w7paste), sold(ctx.w8electric)]).toEqual([
      ['12', '416.50', '294.00', '122.50'], // 10 x 24.4 (SI-10) + 2 x 25 (SI-8 - SR-3)
      ['3', '1950.00', '1255.50', '694.50'], // 3 x 418.5 (SI-10)
    ]);
    expect([
      sales.totals.netSales,
      sales.totals.totalCost,
      sales.totals.grossProfit,
    ]).toEqual(['2680.00', '1677.68', '1002.32']);
  });
}
