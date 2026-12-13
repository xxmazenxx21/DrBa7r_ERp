/**
 * requests.http "WEEK 9 - THE BIG TEST" (W9-0 ...), step by step, right
 * after Week 8 (W8-23) on the same data: the tax rate moves from the
 * document header to the PRODUCT and to every document LINE. "Today" is the
 * fixed clock 2026-12-07 (test/e2e/env.ts).
 * Tokens: w9token (admin, مدير النظام), ctx.w6sara (sara, بياع, Nasr City:
 * products.view, no products.manage).
 * The products of the story: w2brush فرشة (carton = 12, 180 a carton),
 * w7paste معجون (35), w8electric فرشة كهربائية (650), w8fee أجرة صيانة
 * (service, 150).
 * The steps are added task by task (Task 1: W9-0, W9-1; Task 2: W9-2 ...
 * W9-6; Task 3: W9-7, W9-8; Task 4: W9-9 ... W9-11).
 */
import { expectError, expectStatus, id, list, text } from '../app';
import { api, ctx } from '../context';

const get = async (path: string) => {
  const res = await api().get(path, ctx.w9token);
  expectStatus(res, 200);
  return res.body.data;
};
const patch = (path: string, body: object, token = ctx.w9token) =>
  api().patch(path, body, token);

/** The taxPercent of a product as the API shows it (read-only). */
const rateOf = async (productId: string) =>
  (await get(`/products/${productId}`)).taxPercent;

/** The UPDATE Product lines of the audit log (newest first, read-only). */
const productUpdates = async () => {
  const d = await get(
    '/audit-logs?entityType=Product&action=UPDATE&pageSize=100',
  );
  return { total: d.meta.total as unknown as number, items: list(d.items) };
};

export function week9(): void {
  it('W9-0 Login as admin -> 201 (@w9token); GET /reports/vat?dateFrom=2026-12-07&dateTo=2026-12-07 -> 200: outputTax 211.40, inputTax 0.00, netVat 211.40, taxableSales 1510.00, taxablePurchases 0.00, matchesLedger true (SI-5 710.00 / 99.40, SI-6 1300.00 / 182.00, SI-7 150.00 / 21.00, SR-2 -650.00 / -91.00), kept in ctx.w9vatBefore (W9-10 compares with it); the electric brush has taxPercent "0"; SI-2026-000006 (W8-7): header taxPercent "14" and lines[0].taxPercent "14" (the migration / Task 1 gives every line its header\'s rate)', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    expect(res.body.data.user.role.isSuperAdmin).toBe(true);
    ctx.w9token = id(res.body.data.access_token);

    const vat = await api().get(
      '/reports/vat?dateFrom=2026-12-07&dateTo=2026-12-07',
      ctx.w9token,
    );
    expectStatus(vat, 200);
    const d = vat.body.data;
    expect([
      d.outputTax,
      d.inputTax,
      d.netVat,
      d.taxableSales,
      d.taxablePurchases,
      d.matchesLedger,
    ]).toEqual(['211.40', '0.00', '211.40', '1510.00', '0.00', true]);
    expect(
      list(d.documents).map((x) => [x.code, x.taxableAmount, x.taxValue]),
    ).toEqual([
      ['SI-2026-000005', '710.00', '99.40'],
      ['SI-2026-000006', '1300.00', '182.00'],
      ['SI-2026-000007', '150.00', '21.00'],
      ['SR-2026-000002', '-650.00', '-91.00'],
    ]);
    ctx.w9vatBefore = d;

    expect(await rateOf(ctx.w8electric)).toBe('0');
    const si6 = await get(`/sales-invoices/${ctx.w8si6}`);
    expect(si6.code).toBe('SI-2026-000006');
    expect(si6.taxPercent).toBe('14');
    expect(list(si6.lines).map((l) => l.taxPercent)).toEqual(['14']);
  });

  it('W9-1 PATCH /products/tax-percent { productIds: [brush, paste, fee], taxPercent: 14 } -> 200 "Products tax updated successfully", updated 3; 3 audit lines UPDATE Product { taxPercent: { from "0", to "14" } }; the electric brush stays "0". Refused (nothing changes): none of productIds / categoryId or both -> 400 VALIDATION_FAILED; an unknown id among them -> 400 DOES_NOT_EXIST field productIds; an unknown categoryId -> 400 DOES_NOT_EXIST field categoryId; taxPercent 100.5 -> 400 VALIDATION_FAILED field taxPercent; sara (no products.manage) -> 403', async () => {
    const before = await productUpdates();
    const three = [ctx.w2brush, ctx.w7paste, ctx.w8fee];

    const res = await patch('/products/tax-percent', {
      productIds: three,
      taxPercent: 14,
    });
    expectStatus(res, 200);
    expect(res.body).toEqual({
      message: 'Products tax updated successfully',
      data: { updated: 3 },
    });
    for (const productId of three) expect(await rateOf(productId)).toBe('14');
    expect(await rateOf(ctx.w8electric)).toBe('0');

    const after = await productUpdates();
    expect(after.total).toBe(before.total + 3);
    const lines = after.items.slice(0, 3);
    expect(lines.map((l) => text(l.entityId)).sort()).toEqual(
      [...three].sort(),
    );
    for (const line of lines) {
      expect(line.changes).toEqual({ taxPercent: { from: '0', to: '14' } });
    }

    // the refusals: nothing changes
    const refusals: [object, number, string, string][] = [
      [{ taxPercent: 5 }, 400, 'VALIDATION_FAILED', 'productIds'],
      [
        {
          taxPercent: 5,
          productIds: [ctx.w2brush],
          categoryId: ctx.w2category,
        },
        400,
        'VALIDATION_FAILED',
        'productIds',
      ],
      [
        { taxPercent: 5, productIds: [ctx.w2brush, 'no-such-product'] },
        400,
        'DOES_NOT_EXIST',
        'productIds',
      ],
      [
        { taxPercent: 5, categoryId: 'no-such-category' },
        400,
        'DOES_NOT_EXIST',
        'categoryId',
      ],
      [
        { taxPercent: 100.5, productIds: [ctx.w2brush] },
        400,
        'VALIDATION_FAILED',
        'taxPercent',
      ],
    ];
    for (const [body, status, code, field] of refusals) {
      expectError(
        await patch('/products/tax-percent', body),
        status,
        code,
        field,
      );
    }
    expectError(
      await patch(
        '/products/tax-percent',
        { productIds: [ctx.w2brush], taxPercent: 5 },
        ctx.w6sara,
      ),
      403,
      'FORBIDDEN',
    );
    for (const productId of three) expect(await rateOf(productId)).toBe('14');
    expect((await productUpdates()).total).toBe(after.total);
  });
}
