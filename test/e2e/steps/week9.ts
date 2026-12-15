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
 * W9-6; Task 3: W9-7, W9-8; Task 4: W9-9 ... W9-11, the end).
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
  type Answer,
  type Json,
} from '../app';
import { api, ctx } from '../context';

const get = async (path: string) => {
  const res = await api().get(path, ctx.w9token);
  expectStatus(res, 200);
  return res.body.data;
};
const patch = (path: string, body: object, token = ctx.w9token) =>
  api().patch(path, body, token);

const post = (path: string, body?: object) =>
  api().post(path, body, ctx.w9token);

/** One line in pieces (the paste, the electric brush, the fee). */
const pieces = (productId: string, quantity: number, rest: object = {}) => ({
  productId,
  itemUnitId: ctx.w2piece,
  quantity,
  ...rest,
});
/** One carton of the brush (12 pieces) at 180. */
const brushCarton = (rest: object = {}) => ({
  productId: ctx.w2brush,
  itemUnitId: ctx.w2carton,
  quantity: 1,
  unitPrice: 180,
  ...rest,
});

/** The header totals + rate of a document as the API sends them. */
const head = (d: Json) => [
  d.subTotal,
  d.discountValue,
  d.taxValue,
  d.netTotal,
  d.taxPercent,
];
/** The rate of every line by its product's name (the line order is the ids'). */
const rates = (d: Json) =>
  Object.fromEntries(
    list(d.lines).map((l) => [text(l.product.name), l.taxPercent]),
  );
const B = 'فرشة';
const P = 'معجون نعناع';
const E = 'فرشة كهربائية';
const F = 'أجرة صيانة';
/** The taxes of an answer as [rate, taxable, tax]. */
const taxes = (d: Json) =>
  list(d.taxes).map((t) => [t.taxPercent, t.taxableAmount, t.taxValue]);

/** The only entry of a document: code, totals, lines in short form. */
const entryOf = async (sourceCode: string) => {
  const entries = await entriesOf(api(), sourceCode, ctx.w9token);
  expect(entries).toHaveLength(1);
  const [entry] = entries;
  return [entry.code, entry.totalDebit, entry.totalCredit, entryLines(entry)];
};

/** The quantity of a product in Maadi (item card, read-only). */
const maadi = async (productId: string) =>
  (await itemCard(api(), productId, ctx.w2warehouse, ctx.w9token)).quantity;

/** The data of a 200 / 201 answer. */
const dataOf = (res: Answer, status: number) => {
  expectStatus(res, status);
  return res.body.data;
};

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
  it('W9-0 Login as admin -> 201 (@w9token); GET /reports/vat?dateFrom=2026-12-07&dateTo=2026-12-07 -> 200: outputTax 211.40, inputTax 0.00, netVat 211.40, taxableSales 1510.00, taxablePurchases 0.00, matchesLedger true (SI-5 710.00 / 99.40, SI-6 1300.00 / 182.00, SI-7 150.00 / 21.00, SR-2 -650.00 / -91.00), kept in ctx.w9vatBefore (W9-10 compares with it); the electric brush has taxPercent "0"; SI-2026-000006 (W8-7): header taxPercent "14" and lines[0].taxPercent "14" (the migration / Task 1 gives every line its header\'s rate), taxes [{ "14", "1300.00", "182.00" }] (Task 2)', async () => {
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
    // Task 2: the taxes of ONE document, computed from its stored lines
    expect(si6.taxes).toEqual([
      { taxPercent: '14', taxableAmount: '1300.00', taxValue: '182.00' },
    ]);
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
  it('W9-2 POST /customer { name: "صيدلية الأمل" } -> 201 (@w9customer)', async () => {
    const d = dataOf(await post('/customer', { name: 'صيدلية الأمل' }), 201);
    expect(d.name).toBe('صيدلية الأمل');
    ctx.w9customer = id(d.id);
  });

  it("W9-3 POST /sales-quotations for الأمل, Maadi, 5% off: 1 carton of brushes x 180, 4 paste x 35, 1 electric x 650, 1 fee x 150 with taxPercent 0 on its line, no header rate -> 201 SQ-2026-000002 (@w9sq): 1120 / 56 / 42.56 / 1106.56, header taxPercent null, lines 14 / 14 / 0 / 0 (the products; the fee's line wins), taxes [{ 0, 760.00, 0.00 }, { 14, 304.00, 42.56 }]; the list shows the header taxPercent null and no taxes. Refused (nothing saved, no SQ number used): a line rate 101 -> 400 VALIDATION_FAILED field lines.0.taxPercent; 14.555 (3 decimals) -> the same. Then SENT, ACCEPTED", async () => {
    const body = (lineRate?: number) => ({
      quotationDate: '2026-12-07',
      customerId: ctx.w9customer,
      branchId: ctx.w2branch,
      warehouseId: ctx.w2warehouse,
      discountPercent: 5,
      lines: [
        brushCarton(lineRate === undefined ? {} : { taxPercent: lineRate }),
        pieces(ctx.w7paste, 4, { unitPrice: 35 }),
        pieces(ctx.w8electric, 1, { unitPrice: 650 }),
        pieces(ctx.w8fee, 1, { unitPrice: 150, taxPercent: 0 }),
      ],
    });
    for (const bad of [101, 14.555]) {
      expectError(
        await post('/sales-quotations', body(bad)),
        400,
        'VALIDATION_FAILED',
        'lines.0.taxPercent',
      );
    }

    const d = dataOf(await post('/sales-quotations', body()), 201);
    ctx.w9sq = id(d.id);
    expect([d.code, d.status]).toEqual(['SQ-2026-000002', 'DRAFT']);
    expect(head(d)).toEqual(['1120', '56', '42.56', '1106.56', null]);
    expect(rates(d)).toEqual({ [B]: '14', [P]: '14', [E]: '0', [F]: '0' });
    expect(taxes(d)).toEqual([
      ['0', '760.00', '0.00'],
      ['14', '304.00', '42.56'],
    ]);

    const found = list(
      (await get(`/sales-quotations?customerId=${ctx.w9customer}`)).items,
    );
    expect(found).toHaveLength(1);
    expect(found[0].taxPercent).toBeNull();
    expect(found[0].taxes).toBeUndefined();

    for (const status of ['SENT', 'ACCEPTED']) {
      const res = await patch(`/sales-quotations/${ctx.w9sq}/status`, {
        status,
      });
      expect(dataOf(res, 200).status).toBe(status);
    }
  });

  it("W9-4 POST /sales-quotations/:id/convert-to-invoice { paymentType: CREDIT, invoiceDate: 2026-12-07 } -> 201: the quotation CONVERTED, SI-2026-000008 DRAFT (@w9si8) with the same numbers and the quotation lines' rates (no header rate passed): 1120 / 56 / 42.56 / 1106.56, header null, lines 14 / 14 / 0 / 0, the same taxes; converting again -> 409 INVALID_STATUS. Post -> POSTED; JE-2026-000039 (1734.74): 1103 Dr 1106.56, 4101 Cr 1064, 2102 Cr 42.56, 5101 Dr 628.18, 1104 Cr 628.18; Maadi brush 34, paste 26, electric 1", async () => {
    const res = await post(`/sales-quotations/${ctx.w9sq}/convert-to-invoice`, {
      paymentType: 'CREDIT',
      invoiceDate: '2026-12-07',
    });
    const { quotation, invoice } = dataOf(res, 201);
    expect(quotation.status).toBe('CONVERTED');
    expect(taxes(quotation)).toEqual([
      ['0', '760.00', '0.00'],
      ['14', '304.00', '42.56'],
    ]);
    ctx.w9si8 = id(invoice.id);
    expect([invoice.code, invoice.status]).toEqual(['SI-2026-000008', 'DRAFT']);
    expect(head(invoice)).toEqual(['1120', '56', '42.56', '1106.56', null]);
    expect([invoice.paidAmount, invoice.remainingAmount]).toEqual([
      '0',
      '1106.56',
    ]);
    expect(rates(invoice)).toEqual({
      [B]: '14',
      [P]: '14',
      [E]: '0',
      [F]: '0',
    });
    expect(taxes(invoice)).toEqual([
      ['0', '760.00', '0.00'],
      ['14', '304.00', '42.56'],
    ]);
    const lines = list(invoice.lines);
    expect(lines).toHaveLength(4);
    ctx.w9si8lines = [ctx.w2brush, ctx.w7paste, ctx.w8electric, ctx.w8fee].map(
      (productId) => id(lines.find((l) => text(l.productId) === productId)!.id),
    );

    expectError(
      await post(`/sales-quotations/${ctx.w9sq}/convert-to-invoice`, {
        paymentType: 'CREDIT',
        invoiceDate: '2026-12-07',
      }),
      409,
      'INVALID_STATUS',
    );

    const posted = dataOf(await post(`/sales-invoices/${ctx.w9si8}/post`), 201);
    expect(posted.status).toBe('POSTED');
    expect(head(posted)).toEqual(['1120', '56', '42.56', '1106.56', null]);
    expect(await entryOf('SI-2026-000008')).toEqual([
      'JE-2026-000039',
      '1734.74',
      '1734.74',
      [
        '1103 Dr 1106.56',
        '4101 Cr 1064',
        '2102 Cr 42.56',
        '5101 Dr 628.18',
        '1104 Cr 628.18',
      ],
    ]);
    expect(await maadi(ctx.w2brush)).toBe('34');
    expect(await maadi(ctx.w7paste)).toBe('26');
    expect(await maadi(ctx.w8electric)).toBe('1');
  });

  it("W9-5 POST /sales-returns of SI-2026-000008 (SOUND, refund 0): 2 paste + 1 electric -> 201 SR-2026-000003 (@w9sr3): 720 / 36 (= m2(720 x 56 / 1120)) / 9.31 / 693.31, header null, lines 14 / 0 (their invoice lines' rates), taxes [{ 0, 617.50, 0.00 }, { 14, 66.50, 9.31 }]; a rate sent on a return line -> 400 VALIDATION_FAILED field lines.0.taxPercent (the rate comes from the invoice). Post -> JE-2026-000040 (1143.31): 4102 Dr 684, 2102 Dr 9.31, 1103 Cr 693.31, 1104 Dr 450, 5101 Cr 450; الأمل 413.25; Maadi paste 28, electric 2", async () => {
    const [, paste, electric] = ctx.w9si8lines;
    const body = (rest: object = {}) => ({
      returnDate: '2026-12-07',
      salesInvoiceId: ctx.w9si8,
      refundAmount: 0,
      lines: [
        { salesInvoiceLineId: paste, quantity: 2, ...rest },
        { salesInvoiceLineId: electric, quantity: 1 },
      ],
    });
    expectError(
      await post('/sales-returns', body({ taxPercent: 0 })),
      400,
      'VALIDATION_FAILED',
      'lines.0.taxPercent',
    );

    const d = dataOf(await post('/sales-returns', body()), 201);
    ctx.w9sr3 = id(d.id);
    expect([d.code, d.status, d.condition]).toEqual([
      'SR-2026-000003',
      'DRAFT',
      'SOUND',
    ]);
    expect(head(d)).toEqual(['720', '36', '9.31', '693.31', null]);
    expect(rates(d)).toEqual({ [P]: '14', [E]: '0' });
    expect(taxes(d)).toEqual([
      ['0', '617.50', '0.00'],
      ['14', '66.50', '9.31'],
    ]);

    const posted = dataOf(await post(`/sales-returns/${ctx.w9sr3}/post`), 201);
    expect(posted.status).toBe('POSTED');
    expect(taxes(posted)).toEqual(taxes(d));
    expect(await entryOf('SR-2026-000003')).toEqual([
      'JE-2026-000040',
      '1143.31',
      '1143.31',
      [
        '4102 Dr 684',
        '2102 Dr 9.31',
        '1103 Cr 693.31',
        '1104 Dr 450',
        '5101 Cr 450',
      ],
    ]);
    expect((await get(`/customer/${ctx.w9customer}`)).balance).toBe('413.25');
    expect(await maadi(ctx.w7paste)).toBe('28');
    expect(await maadi(ctx.w8electric)).toBe('2');
  });

  it('W9-6 An OLD screen: POST /sales-invoices DRAFT for الأمل with the header taxPercent 14, 1 carton of brushes x 180 + 1 electric x 650, no line rates -> 201 SI-2026-000009: both lines 14, 830 x 14% = 116.20, net 946.20, header "14" (the old formula exactly). The three PATCH forms: new lines without any rate -> the STORED header rate stays (14 / 14, 116.20); { taxPercent: 0 } without lines -> every line 0 (0.00 / 830.00, header "0"); the two lines with brush 14 + electric 0 -> 25.20 / 855.20, header null, taxes [{ 0, 650.00, 0.00 }, { 14, 180.00, 25.20 }]; { notes } alone -> the stored line rates (25.20 again). DELETE -> 200; no entry of SI-2026-000009 at all', async () => {
    const lines = (brush: object = {}, electric: object = {}) => [
      brushCarton(brush),
      pieces(ctx.w8electric, 1, { unitPrice: 650, ...electric }),
    ];
    const d = dataOf(
      await post('/sales-invoices', {
        invoiceDate: '2026-12-07',
        paymentType: 'CREDIT',
        customerId: ctx.w9customer,
        branchId: ctx.w2branch,
        warehouseId: ctx.w2warehouse,
        taxPercent: 14,
        lines: lines(),
      }),
      201,
    );
    const si9 = id(d.id);
    expect([d.code, d.status]).toEqual(['SI-2026-000009', 'DRAFT']);
    expect(head(d)).toEqual(['830', '0', '116.2', '946.2', '14']);
    expect(rates(d)).toEqual({ [B]: '14', [E]: '14' });
    expect(taxes(d)).toEqual([['14', '830.00', '116.20']]);

    const edit = async (body: object) =>
      dataOf(await patch(`/sales-invoices/${si9}`, body), 200);

    // 1. new lines, no rate anywhere: the stored header rate (14) stays
    let e = await edit({ lines: lines() });
    expect(head(e)).toEqual(['830', '0', '116.2', '946.2', '14']);
    expect(rates(e)).toEqual({ [B]: '14', [E]: '14' });
    // 2. a header rate without lines: every line takes it (the old meaning)
    e = await edit({ taxPercent: 0 });
    expect(head(e)).toEqual(['830', '0', '0', '830', '0']);
    expect(rates(e)).toEqual({ [B]: '0', [E]: '0' });
    // 3. the lines with their own rates (the PDF row)
    e = await edit({
      lines: lines({ taxPercent: 14 }, { taxPercent: 0 }),
    });
    expect(head(e)).toEqual(['830', '0', '25.2', '855.2', null]);
    expect(rates(e)).toEqual({ [B]: '14', [E]: '0' });
    expect(taxes(e)).toEqual([
      ['0', '650.00', '0.00'],
      ['14', '180.00', '25.20'],
    ]);
    // 4. neither lines nor a rate: the stored line rates
    e = await edit({ notes: 'شاشة قديمة' });
    expect(head(e)).toEqual(['830', '0', '25.2', '855.2', null]);
    expect(rates(e)).toEqual({ [B]: '14', [E]: '0' });

    const del = await api().delete(`/sales-invoices/${si9}`, ctx.w9token);
    expectStatus(del, 200);
    expect(await entriesOf(api(), 'SI-2026-000009', ctx.w9token)).toEqual([]);
  });
  it('W9-7 POST /supplier { name: "شركة النيل للأدوات" } (@w9supplier) -> POST /purchase-invoices CREDIT, Maadi: 12 paste x 20 + 2 electric x 380, no rates -> 201 PI-2026-000002 (@w9pi2): 1000 / 0 / 33.60 / 1033.60, header null, lines paste 14 / electric 0 (the products), taxes [{ 0, 760.00, 0.00 }, { 14, 240.00, 33.60 }]; a line rate 100.5 -> 400 VALIDATION_FAILED field lines.0.taxPercent (nothing saved, no PI number used). Post -> JE-2026-000041 (1033.60): 1104 Dr 1000, 1105 Dr 33.60, 2101 Cr 1033.60 (the tax is never part of the cost); النيل 1033.60; Maadi averages: paste 23.5 (40 pieces), electric 390 (4 pieces)', async () => {
    const sup = dataOf(
      await post('/supplier', { name: 'شركة النيل للأدوات' }),
      201,
    );
    ctx.w9supplier = id(sup.id);

    const body = (paste: object = {}) => ({
      invoiceDate: '2026-12-07',
      paymentType: 'CREDIT',
      supplierId: ctx.w9supplier,
      branchId: ctx.w2branch,
      warehouseId: ctx.w2warehouse,
      lines: [
        pieces(ctx.w7paste, 12, { unitCost: 20, ...paste }),
        pieces(ctx.w8electric, 2, { unitCost: 380 }),
      ],
    });
    expectError(
      await post('/purchase-invoices', body({ taxPercent: 100.5 })),
      400,
      'VALIDATION_FAILED',
      'lines.0.taxPercent',
    );

    const d = dataOf(await post('/purchase-invoices', body()), 201);
    ctx.w9pi2 = id(d.id);
    expect([d.code, d.status]).toEqual(['PI-2026-000002', 'DRAFT']);
    expect(head(d)).toEqual(['1000', '0', '33.6', '1033.6', null]);
    expect(rates(d)).toEqual({ [P]: '14', [E]: '0' });
    expect(taxes(d)).toEqual([
      ['0', '760.00', '0.00'],
      ['14', '240.00', '33.60'],
    ]);
    const lines = list(d.lines);
    ctx.w9pi2lines = [ctx.w7paste, ctx.w8electric].map((productId) =>
      id(lines.find((l) => text(l.productId) === productId)!.id),
    );

    const found = list(
      (await get(`/purchase-invoices?supplierId=${ctx.w9supplier}`)).items,
    );
    expect(found.map((x) => [x.code, x.taxPercent, x.taxes])).toEqual([
      ['PI-2026-000002', null, undefined],
    ]);

    const posted = dataOf(
      await post(`/purchase-invoices/${ctx.w9pi2}/post`),
      201,
    );
    expect(posted.status).toBe('POSTED');
    expect(head(posted)).toEqual(['1000', '0', '33.6', '1033.6', null]);
    expect(taxes(posted)).toEqual(taxes(d));
    expect(await entryOf('PI-2026-000002')).toEqual([
      'JE-2026-000041',
      '1033.6',
      '1033.6',
      ['1104 Dr 1000', '1105 Dr 33.6', '2101 Cr 1033.6'],
    ]);
    expect((await get(`/supplier/${ctx.w9supplier}`)).balance).toBe('1033.60');
    for (const [productId, quantity, avgCost] of [
      [ctx.w7paste, '40', '23.5'],
      [ctx.w8electric, '4', '390'],
    ]) {
      const card = await itemCard(
        api(),
        productId,
        ctx.w2warehouse,
        ctx.w9token,
      );
      expect([card.quantity, card.avgCost]).toEqual([quantity, avgCost]);
    }
  });

  it('W9-8 POST /purchase-returns DRAFT of PI-2026-000002: 2 paste + 1 electric -> 201 PR-2026-000002: 420 / 0 / 5.60 / 425.60, header null, lines paste 14 / electric 0 (their invoice lines\' rates), taxes [{ 0, 380.00, 0.00 }, { 14, 40.00, 5.60 }]. A rate sent on a LINKED line is ignored (still 14). PATCH unlinked (purchaseInvoiceId null, the same lines with product / unit / cost and no rate) -> decision 3: the products\' rates, the same 420 / 5.60 / 425.60; PATCH { taxPercent: 0 } without lines -> every line 0 (0 / 420, header "0"). DELETE -> 200; no entry of PR-2026-000002 at all; the averages stay 23.5 / 390', async () => {
    const [paste, electric] = ctx.w9pi2lines;
    const linked = (pasteRest: object = {}) => [
      { purchaseInvoiceLineId: paste, quantity: 2, ...pasteRest },
      { purchaseInvoiceLineId: electric, quantity: 1 },
    ];
    const d = dataOf(
      await post('/purchase-returns', {
        returnDate: '2026-12-07',
        purchaseInvoiceId: ctx.w9pi2,
        lines: linked(),
      }),
      201,
    );
    const pr2 = id(d.id);
    expect([d.code, d.status]).toEqual(['PR-2026-000002', 'DRAFT']);
    expect(head(d)).toEqual(['420', '0', '5.6', '425.6', null]);
    expect(rates(d)).toEqual({ [P]: '14', [E]: '0' });
    expect(taxes(d)).toEqual([
      ['0', '380.00', '0.00'],
      ['14', '40.00', '5.60'],
    ]);

    const edit = async (body: object) =>
      dataOf(await patch(`/purchase-returns/${pr2}`, body), 200);

    // a rate on a linked line: ignored (the invoice line's rate wins)
    let e = await edit({ lines: linked({ taxPercent: 0 }) });
    expect(rates(e)).toEqual({ [P]: '14', [E]: '0' });
    expect(head(e)).toEqual(['420', '0', '5.6', '425.6', null]);
    // not linked: decision 3 (no rate sent -> the products' rates)
    e = await edit({
      purchaseInvoiceId: null,
      supplierId: ctx.w9supplier,
      branchId: ctx.w2branch,
      warehouseId: ctx.w2warehouse,
      lines: [
        pieces(ctx.w7paste, 2, { unitCost: 20 }),
        pieces(ctx.w8electric, 1, { unitCost: 380 }),
      ],
    });
    expect(e.purchaseInvoiceId).toBeNull();
    expect(rates(e)).toEqual({ [P]: '14', [E]: '0' });
    expect(head(e)).toEqual(['420', '0', '5.6', '425.6', null]);
    // a header rate without lines: every line takes it
    e = await edit({ taxPercent: 0 });
    expect(rates(e)).toEqual({ [P]: '0', [E]: '0' });
    expect(head(e)).toEqual(['420', '0', '0', '420', '0']);

    const del = await api().delete(`/purchase-returns/${pr2}`, ctx.w9token);
    expectStatus(del, 200);
    expect(await entriesOf(api(), 'PR-2026-000002', ctx.w9token)).toEqual([]);
    for (const [productId, avgCost] of [
      [ctx.w7paste, '23.5'],
      [ctx.w8electric, '390'],
    ]) {
      const card = await itemCard(
        api(),
        productId,
        ctx.w2warehouse,
        ctx.w9token,
      );
      expect(card.avgCost).toBe(avgCost);
    }
  });
  it('W9-9 GET /reports/sales?groupBy=product&customerId=<الأمل>&dateFrom=2026-12-07&dateTo=2026-12-07 -> 200: the tax goes to the taxed lines only (Task 4): brush sold 171.00, tax 23.94 · paste sold 133.00 (tax 18.62), returned 66.50 (tax 9.31) -> taxValue 9.31 · electric sold 617.50, returned 617.50, tax 0.00 · fee 142.50, tax 0.00; totals tax 33.25 (= 42.56 - 9.31 = the 2102 of JE-39 / JE-40). The purchases report of النيل: paste 240.00 / 33.60, electric 760.00 / 0.00', async () => {
    const d = await get(
      `/reports/sales?groupBy=product&customerId=${ctx.w9customer}&dateFrom=2026-12-07&dateTo=2026-12-07`,
    );
    expect(
      list(d.rows).map((r) => [
        text(r.name),
        r.salesAmount,
        r.returnsAmount,
        r.netSales,
        r.taxValue,
      ]),
    ).toEqual([
      [B, '171.00', '0.00', '171.00', '23.94'],
      [F, '142.50', '0.00', '142.50', '0.00'],
      [P, '133.00', '66.50', '66.50', '9.31'], // 18.62 sold - 9.31 returned
      [E, '617.50', '617.50', '0.00', '0.00'],
    ]);
    expect([
      d.totals.invoicesCount,
      d.totals.returnsCount,
      d.totals.salesAmount,
      d.totals.returnsAmount,
      d.totals.netSales,
      d.totals.taxValue,
      d.totals.totalWithTax,
    ]).toEqual([1, 1, '1064.00', '684.00', '380.00', '33.25', '413.25']);

    const p = await get(
      `/reports/purchases?groupBy=product&supplierId=${ctx.w9supplier}&dateFrom=2026-12-07&dateTo=2026-12-07`,
    );
    expect(
      list(p.rows).map((r) => [text(r.name), r.netPurchases, r.taxValue]),
    ).toEqual([
      [E, '760.00', '0.00'],
      [P, '240.00', '33.60'],
    ]);
    expect([p.totals.netPurchases, p.totals.taxValue]).toEqual([
      '1000.00',
      '33.60',
    ]);
  });

  it('W9-10 GET /reports/vat for 2026-12-07 -> 200, compared with ctx.w9vatBefore (W9-0): outputTax +33.25, inputTax +33.60, netVat -0.35, taxableSales +237.50, taxablePurchases +240.00, exemptSales +142.50, exemptPurchases +760.00; byRate 14%: sales +237.50 / +33.25, purchases +240.00 / +33.60; byRate 0%: sales +142.50, purchases +760.00; the new documents SI-8 304.00 / exempt 760.00 / 42.56, SR-3 -66.50 / -617.50 / -9.31, PI-2 240.00 / 760.00 / 33.60, the old ones unchanged; matchesLedger true', async () => {
    const before = ctx.w9vatBefore;
    const d = await get('/reports/vat?dateFrom=2026-12-07&dateTo=2026-12-07');
    // in cents (the amounts are strings with 2 decimals; a missing one = 0)
    const cents = (x: Json) => Math.round(Number(text(x ?? '0')) * 100);
    const delta = (after: Json, was: Json) =>
      ((cents(after) - cents(was)) / 100).toFixed(2);
    const keys = [
      'outputTax',
      'inputTax',
      'netVat',
      'taxableSales',
      'taxablePurchases',
      'exemptSales',
      'exemptPurchases',
    ];
    expect(
      Object.fromEntries(keys.map((k) => [k, delta(d[k], before[k])])),
    ).toEqual({
      outputTax: '33.25',
      inputTax: '33.60',
      netVat: '-0.35',
      taxableSales: '237.50',
      taxablePurchases: '240.00',
      exemptSales: '142.50',
      exemptPurchases: '760.00',
    });

    const rateRow = (data: Json, rate: string) =>
      list(data.byRate).find((r) => text(r.taxPercent) === rate) ?? {};
    const rateDelta = (rate: string) => {
      const [a, b] = [rateRow(d, rate), rateRow(before, rate)];
      return [
        'taxableSales',
        'salesTax',
        'taxablePurchases',
        'purchasesTax',
      ].map((k) => delta(a[k], b[k]));
    };
    expect(list(d.byRate).map((r) => r.taxPercent)).toEqual(['0', '14']);
    expect(rateDelta('14')).toEqual(['237.50', '33.25', '240.00', '33.60']);
    expect(rateDelta('0')).toEqual(['142.50', '0.00', '760.00', '0.00']);

    const row = (x: Json) => [
      x.code,
      x.taxableAmount,
      x.exemptAmount,
      x.taxValue,
    ];
    const was = list(before.documents).map(row);
    const now = list(d.documents).map(row);
    expect(now.filter((x) => !was.some((w) => w[0] === x[0]))).toEqual([
      ['PI-2026-000002', '240.00', '760.00', '33.60'],
      ['SI-2026-000008', '304.00', '760.00', '42.56'],
      ['SR-2026-000003', '-66.50', '-617.50', '-9.31'],
    ]);
    // the old documents: the same numbers, nothing exempt (one rate each)
    expect(now.filter((x) => was.some((w) => w[0] === x[0]))).toEqual(was);
    expect(new Set(was.map((w) => w[2]))).toEqual(new Set(['0.00']));
    expect(list(d.documents).map((x) => x.code)).toEqual([
      'PI-2026-000002',
      'SI-2026-000005',
      'SI-2026-000006',
      'SI-2026-000007',
      'SI-2026-000008',
      'SR-2026-000002',
      'SR-2026-000003',
    ]);
    expect(d.matchesLedger).toBe(true);
  });

  it('W9-11 The trial balance to 2026-12-07 -> 200, 22002.65 = 22002.65 (movement 44442.19), every account of the story; GET /accounts/integrity -> ok true (34 documents with entries), the inventory difference Maadi 0.02 (the books 3793.20, worked out 3793.18), total 4049.56 / 4049.54 (0.02); item cards in Maadi: brush 34 @ 10.6818, paste 40 @ 23.5, electric 4 @ 390', async () => {
    const d = await get('/accounts/trial-balance?dateTo=2026-12-07');
    expect(
      Object.fromEntries(
        list(d.accounts).map((a) => [
          text(a.code),
          [a.balanceDebit, a.balanceCredit],
        ]),
      ),
    ).toEqual({
      '1101': ['4742.56', '0.00'], // الخزنة الرئيسية
      '110201': ['4495.00', '0.00'], // بنك مصر
      '1103': ['2023.17', '0.00'], // العملاء (+ الأمل 413.25)
      '1104': ['4049.56', '0.00'], // المخزون
      '1105': ['222.60', '0.00'], // ضريبة المشتريات (+ 33.60)
      '110601': ['0.00', '0.00'], // عهدة العربية
      '1107': ['0.00', '0.00'], // سلف وعهد الموظفين
      '2101': ['0.00', '1483.60'], // الموردين (+ النيل 1033.60)
      '2102': ['0.00', '484.05'], // ضريبة المبيعات (+ 33.25)
      '3101': ['0.00', '10000.00'], // رأس المال
      '3102': ['0.00', '4930.00'], // أرصدة افتتاحية
      '4101': ['0.00', '5105.00'], // المبيعات
      '4102': ['1505.00', '0.00'], // مردودات المبيعات
      '5101': ['2366.36', '0.00'], // تكلفة البضاعة المباعة
      '5102': ['32.04', '0.00'], // فروق وتسويات المخزون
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
    ]).toEqual(['44442.19', '44442.19', '22002.65', '22002.65', true]);

    const integrity = await get('/accounts/integrity');
    expect(integrity.ok).toBe(true);
    const checks = list(integrity.checks);
    expect(new Set(checks.map((c) => c.ok))).toEqual(new Set([true]));
    const named = (name: string) =>
      checks.find((c) => text(c.name) === name)!.details;
    expect(named('DOCUMENTS_HAVE_ENTRIES').documents).toBe(34);
    const inventory = named('INVENTORY_VALUE');
    const maadi = list(inventory.warehouses).find(
      (w) => text(w.warehouseId) === ctx.w2warehouse,
    )!;
    expect([maadi.ledger, maadi.stockValue, maadi.difference]).toEqual([
      '3793.20',
      '3793.18',
      '0.02',
    ]);
    expect([
      inventory.total.ledger,
      inventory.total.stockValue,
      inventory.total.difference,
    ]).toEqual(['4049.56', '4049.54', '0.02']);

    for (const [productId, quantity, avgCost] of [
      [ctx.w2brush, '34', '10.6818'],
      [ctx.w7paste, '40', '23.5'],
      [ctx.w8electric, '4', '390'],
    ]) {
      const card = await itemCard(
        api(),
        productId,
        ctx.w2warehouse,
        ctx.w9token,
      );
      expect([card.quantity, card.avgCost]).toEqual([quantity, avgCost]);
    }
  });
}
