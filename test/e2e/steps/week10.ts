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
import { expectError, expectStatus, id, list, text, type Json } from '../app';
import { api, ctx } from '../context';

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

/** Every account of the chart (the tree of GET /accounts, flattened). */
const flatten = (nodes: Json[]): Json[] =>
  nodes.flatMap((n) => [n, ...flatten(list(n.children ?? []))]);

export function week10(): void {
  it('W10-0 Login as admin -> 201 (@w10token), 96 permissions; GET /roles -> مدير 94, محاسب 63, بياع 14, أمين مخزن 15, عرض فقط 11 (مدير and محاسب have the 4 purchase-costs keys, the others none); GET /permissions -> 96 keys, المشتريات 14; the default chart still 35 accounts (decision 12: no new account)', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    const user = res.body.data.user;
    expect(user.role.isSuperAdmin).toBe(true);
    expect(list(user.permissions)).toHaveLength(96); // 92 before Week 10 Task 1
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
      ['role-accountant', 63, 4], // محاسب (59 before Week 10 Task 1)
      ['role-admin', 94, 4], // مدير (90 before Week 10 Task 1)
    ]);
    // the new keys are at the END of the stored lists (appended by the migration)
    const accountant = list(roles.body.data).find(
      (r) => r.id === ('role-accountant' as unknown as Json),
    )!;
    expect(list(accountant.permissions).slice(-4).map(text)).toEqual(keys);

    const permissions = await api().get('/permissions', ctx.w10token);
    expectStatus(permissions, 200);
    const groups = list(permissions.body.data);
    const all = groups.flatMap((g) => list(g.items));
    expect(all).toHaveLength(96); // 92 before Week 10 Task 1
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
    expect(defaults).toHaveLength(35); // no new account in Week 10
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
}
