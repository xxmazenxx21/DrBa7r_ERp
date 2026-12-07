/**
 * requests.http "WEEK 3 - THE BIG TEST" (W3-0 ... W3-22, 25 requests), step
 * by step, right after Week 2 on the same data. Every document is dated
 * 2026-11-27.
 * Final check: Maadi 218 - 60 + 12 - 24 - 1 = 145 (9 movements),
 *              Nasr City 0 + 24 = 24 (1 movement).
 */
import {
  expectError,
  expectStatus,
  id,
  itemCard,
  lastMovement,
  list,
} from '../app';
import { api, ctx } from '../context';

/** The brush in Maadi / in Nasr City (read-only checks). */
const maadiBrush = () =>
  itemCard(api(), ctx.w2brush, ctx.w2warehouse, ctx.w3token);
const nasrBrush = () => itemCard(api(), ctx.w2brush, ctx.w3nasr, ctx.w3token);

/** One line of the brush in cartons (the W3 documents). */
const cartons = (quantity: number, unitPrice?: number) => ({
  productId: ctx.w2brush,
  itemUnitId: ctx.w2carton,
  quantity,
  ...(unitPrice !== undefined && { unitPrice }),
});

export function week3(): void {
  it('W3-0 Login -> data.access_token (@w3token)', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    ctx.w3token = id(res.body.data.access_token);
  });

  it('W3-1a Branch "فرع مدينة نصر" -> 201', async () => {
    const res = await api().post(
      '/branch',
      { name: 'فرع مدينة نصر', address: 'مدينة نصر' },
      ctx.w3token,
    );
    expectStatus(res, 201);
    ctx.w3nasrBranch = id(res.body.data.id);
  });

  it('W3-1b Its warehouse "مخزن مدينة نصر" (empty) -> 201', async () => {
    const res = await api().post(
      `/inventory/branch/${ctx.w3nasrBranch}`,
      { name: 'مخزن مدينة نصر', address: 'مدينة نصر' },
      ctx.w3token,
    );
    expectStatus(res, 201);
    ctx.w3nasr = id(res.body.data.id);
  });

  it('W3-2 Customer "صيدلية الشفاء" -> 201, code CUS-...', async () => {
    const res = await api().post(
      '/customer',
      { name: 'صيدلية الشفاء' },
      ctx.w3token,
    );
    expectStatus(res, 201);
    expect(res.body.data.code).toMatch(/^CUS-/);
    ctx.w3customer = id(res.body.data.id);
  });

  it('W3-3 Sales quotation: Maadi, 5 cartons x 180, discount 5%, tax 14%, valid until 2026-12-31 -> SQ-2026-000001 DRAFT, 900 / 45 / 119.70 / 974.70', async () => {
    const res = await api().post(
      '/sales-quotations',
      {
        quotationDate: '2026-11-27',
        validUntil: '2026-12-31',
        customerId: ctx.w3customer,
        branchId: ctx.w2branch,
        warehouseId: ctx.w2warehouse,
        discountPercent: 5,
        taxPercent: 14,
        lines: [cartons(5, 180)],
      },
      ctx.w3token,
    );
    expectStatus(res, 201);
    const q = res.body.data;
    expect([q.code, q.status]).toEqual(['SQ-2026-000001', 'DRAFT']);
    // 900 / 45 / 119.70 / 974.70 (Decimals come back without trailing zeros)
    expect([q.subTotal, q.discountValue, q.taxValue, q.netTotal]).toEqual([
      '900',
      '45',
      '119.7',
      '974.7',
    ]);
    ctx.w3quotation = id(q.id);
  });

  it('W3-4a Send the quotation -> status SENT', async () => {
    const res = await api().patch(
      `/sales-quotations/${ctx.w3quotation}/status`,
      { status: 'SENT' },
      ctx.w3token,
    );
    expectStatus(res, 200);
    expect(res.body.data.status).toBe('SENT');
  });

  it('W3-4b Accept it -> status ACCEPTED', async () => {
    const res = await api().patch(
      `/sales-quotations/${ctx.w3quotation}/status`,
      { status: 'ACCEPTED' },
      ctx.w3token,
    );
    expectStatus(res, 200);
    expect(res.body.data.status).toBe('ACCEPTED');
  });

  it('W3-5 Convert to a CREDIT invoice -> SI-2026-000001 DRAFT, netTotal 974.70; the quotation is CONVERTED', async () => {
    const res = await api().post(
      `/sales-quotations/${ctx.w3quotation}/convert-to-invoice`,
      { paymentType: 'CREDIT', invoiceDate: '2026-11-27' },
      ctx.w3token,
    );
    expectStatus(res, 201);
    const inv = res.body.data.invoice;
    expect([inv.code, inv.status, inv.netTotal]).toEqual([
      'SI-2026-000001',
      'DRAFT',
      '974.7',
    ]);
    expect(res.body.data.quotation.status).toBe('CONVERTED');
    ctx.w3invoiceId = id(inv.id);
  });

  it('W3-6 The customer pays 400 now -> paidAmount 400, remainingAmount 574.70', async () => {
    const res = await api().patch(
      `/sales-invoices/${ctx.w3invoiceId}`,
      { paidAmount: 400 },
      ctx.w3token,
    );
    expectStatus(res, 200);
    expect(res.body.data.paidAmount).toBe('400');
    expect(res.body.data.remainingAmount).toBe('574.7');
  });

  it('W3-7 Post the invoice -> POSTED, stockUnitCost 10.6818, totalCost 640.91, grossProfit 214.09; Maadi 158 (SALE -60)', async () => {
    const res = await api().post(
      `/sales-invoices/${ctx.w3invoiceId}/post`,
      undefined,
      ctx.w3token,
    );
    expectStatus(res, 201);
    const inv = res.body.data;
    expect(inv.status).toBe('POSTED');
    expect(inv.lines[0].stockUnitCost).toBe('10.6818');
    expect(inv.totalCost).toBe('640.91');
    expect(inv.grossProfit).toBe('214.09');
    ctx.w3postLine = id(inv.lines[0].id);
    const card = await maadiBrush();
    expect(card.quantity).toBe('158');
    const m = lastMovement(card);
    expect([m.type, m.quantity]).toEqual(['SALE', '-60']);
  });

  it('W3-8 A CASH invoice of 20 cartons x 180 -> SI-2026-000002 DRAFT', async () => {
    const res = await api().post(
      '/sales-invoices',
      {
        invoiceDate: '2026-11-27',
        paymentType: 'CASH',
        customerId: ctx.w3customer,
        branchId: ctx.w2branch,
        warehouseId: ctx.w2warehouse,
        lines: [cartons(20, 180)],
      },
      ctx.w3token,
    );
    expectStatus(res, 201);
    expect([res.body.data.code, res.body.data.status]).toEqual([
      'SI-2026-000002',
      'DRAFT',
    ]);
    ctx.w3bigInvoice = id(res.body.data.id);
  });

  it('W3-9 Post it -> 400 INSUFFICIENT_STOCK, field lines.0.quantity ("available 158, requested 240"); nothing changes', async () => {
    const res = await api().post(
      `/sales-invoices/${ctx.w3bigInvoice}/post`,
      undefined,
      ctx.w3token,
    );
    expectError(res, 400, 'INSUFFICIENT_STOCK', 'lines.0.quantity');
    expect(res.body.message).toContain('available 158, requested 240');
    expect((await maadiBrush()).quantity).toBe('158');
    const again = await api().get(
      `/sales-invoices/${ctx.w3bigInvoice}`,
      ctx.w3token,
    );
    expect(again.body.data.status).toBe('DRAFT');
  });

  it('W3-10 Delete it (still DRAFT) -> 200; Maadi still 158', async () => {
    const res = await api().delete(
      `/sales-invoices/${ctx.w3bigInvoice}`,
      ctx.w3token,
    );
    expectStatus(res, 200);
    expect((await maadiBrush()).quantity).toBe('158');
  });

  it('W3-11 Return 6 cartons of SI-2026-000001 -> 400 QUANTITY_EXCEEDED, field lines.0.quantity ("Only 5 can still be returned ...")', async () => {
    const res = await api().post(
      '/sales-returns',
      {
        returnDate: '2026-11-27',
        salesInvoiceId: ctx.w3invoiceId,
        lines: [{ salesInvoiceLineId: ctx.w3postLine, quantity: 6 }],
      },
      ctx.w3token,
    );
    expectError(res, 400, 'QUANTITY_EXCEEDED', 'lines.0.quantity');
    expect(res.body.message).toMatch(/^Only 5 can still be returned /);
  });

  it('W3-12 Return 1 carton, reason "تالف" -> SR-2026-000001 DRAFT, 180 / 9 / 23.94 / 194.94', async () => {
    const res = await api().post(
      '/sales-returns',
      {
        returnDate: '2026-11-27',
        reason: 'تالف',
        salesInvoiceId: ctx.w3invoiceId,
        lines: [{ salesInvoiceLineId: ctx.w3postLine, quantity: 1 }],
      },
      ctx.w3token,
    );
    expectStatus(res, 201);
    const r = res.body.data;
    expect([r.code, r.status]).toEqual(['SR-2026-000001', 'DRAFT']);
    expect([r.subTotal, r.discountValue, r.taxValue, r.netTotal]).toEqual([
      '180',
      '9',
      '23.94',
      '194.94',
    ]);
    ctx.w3return = id(r.id);
  });

  it('W3-13 Post the return -> POSTED, totalCost 128.18; Maadi 170 (SALE_RETURN +12 at 10.6818)', async () => {
    const res = await api().post(
      `/sales-returns/${ctx.w3return}/post`,
      undefined,
      ctx.w3token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    expect(res.body.data.totalCost).toBe('128.18');
    const card = await maadiBrush();
    expect(card.quantity).toBe('170');
    const m = lastMovement(card);
    expect([m.type, m.quantity, m.unitCost]).toEqual([
      'SALE_RETURN',
      '12',
      '10.6818',
    ]);
  });

  it('W3-14 Cancel SI-2026-000001 -> 400 BAD_REQUEST, field status ("This invoice has 1 POSTED sales return(s): ...")', async () => {
    const res = await api().post(
      `/sales-invoices/${ctx.w3invoiceId}/cancel`,
      undefined,
      ctx.w3token,
    );
    expectError(res, 400, 'BAD_REQUEST', 'status');
    expect(res.body.message).toMatch(
      /^This invoice has 1 POSTED sales return\(s\): /,
    );
  });

  it('W3-15 Transfer 2 cartons Maadi -> Nasr City -> ST-2026-000001 DRAFT', async () => {
    const res = await api().post(
      '/stock-transfers',
      {
        transferDate: '2026-11-27',
        fromWarehouseId: ctx.w2warehouse,
        toWarehouseId: ctx.w3nasr,
        lines: [cartons(2)],
      },
      ctx.w3token,
    );
    expectStatus(res, 201);
    expect([res.body.data.code, res.body.data.status]).toEqual([
      'ST-2026-000001',
      'DRAFT',
    ]);
    ctx.w3transfer = id(res.body.data.id);
  });

  it('W3-16 Post the transfer -> POSTED, totalCost 256.36; Maadi 146 (TRANSFER_OUT -24), Nasr City 24 (TRANSFER_IN +24)', async () => {
    const res = await api().post(
      `/stock-transfers/${ctx.w3transfer}/post`,
      undefined,
      ctx.w3token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    expect(res.body.data.totalCost).toBe('256.36');
    const maadi = await maadiBrush();
    expect(maadi.quantity).toBe('146');
    const out = lastMovement(maadi);
    expect([out.type, out.quantity]).toEqual(['TRANSFER_OUT', '-24']);
    const nasr = await nasrBrush();
    expect(nasr.quantity).toBe('24');
    const into = lastMovement(nasr);
    expect([into.type, into.quantity]).toEqual(['TRANSFER_IN', '24']);
  });

  it('W3-17 Transfer Maadi -> Maadi -> 400 BAD_REQUEST, field toWarehouseId', async () => {
    const res = await api().post(
      '/stock-transfers',
      {
        transferDate: '2026-11-27',
        fromWarehouseId: ctx.w2warehouse,
        toWarehouseId: ctx.w2warehouse,
        lines: [cartons(2)],
      },
      ctx.w3token,
    );
    expectError(res, 400, 'BAD_REQUEST', 'toWarehouseId');
  });

  it('W3-18 Open a stock count on Maadi -> SC-2026-000001 DRAFT; the brush line has systemQuantity 146', async () => {
    const res = await api().post(
      '/stock-counts',
      { countDate: '2026-11-27', warehouseId: ctx.w2warehouse },
      ctx.w3token,
    );
    expectStatus(res, 201);
    const c = res.body.data;
    expect([c.code, c.status]).toEqual(['SC-2026-000001', 'DRAFT']);
    // the brush is the only product in Maadi, so it is lines[0]
    expect(list(c.lines)).toHaveLength(1);
    expect(c.lines[0].productId).toBe(ctx.w2brush);
    expect(c.lines[0].systemQuantity).toBe('146');
    ctx.w3count = id(c.id);
    ctx.w3countLine = id(c.lines[0].id);
  });

  it('W3-19 Type the count: brush = 145 -> countedQuantity 145', async () => {
    const res = await api().patch(
      `/stock-counts/${ctx.w3count}/lines`,
      { lines: [{ lineId: ctx.w3countLine, countedQuantity: 145 }] },
      ctx.w3token,
    );
    expectStatus(res, 200);
    expect(res.body.data.lines[0].countedQuantity).toBe('145');
  });

  it('W3-20 Post the count -> POSTED, difference -1; Maadi 145 (ADJUSTMENT -1, sourceCode SC-2026-000001)', async () => {
    const res = await api().post(
      `/stock-counts/${ctx.w3count}/post`,
      undefined,
      ctx.w3token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    expect(res.body.data.lines[0].difference).toBe('-1');
    const card = await maadiBrush();
    expect(card.quantity).toBe('145');
    const m = lastMovement(card);
    expect([m.type, m.quantity, m.sourceCode]).toEqual([
      'ADJUSTMENT',
      '-1',
      'SC-2026-000001',
    ]);
  });

  it('W3-21 Item card brush + Maadi -> 9 movements, quantity 145, avgCost 10.6818', async () => {
    const res = await api().get(
      `/stock-movements/item-card?productId=${ctx.w2brush}&warehouseId=${ctx.w2warehouse}`,
      ctx.w3token,
    );
    expectStatus(res, 200);
    const card = res.body.data;
    // OPENING +100, PURCHASE +120, PURCHASE_RETURN -24, PURCHASE_RETURN_CANCEL +24, ADJUSTMENT -2,
    // SALE -60, SALE_RETURN +12, TRANSFER_OUT -24, ADJUSTMENT -1 (SC-2026-000001)
    expect(
      list(card.movements).map((m) => [m.type, m.quantity, m.sourceCode]),
    ).toEqual([
      ['OPENING', '100', null],
      ['PURCHASE', '120', 'PI-2026-000001'],
      ['PURCHASE_RETURN', '-24', 'PR-2026-000001'],
      ['PURCHASE_RETURN_CANCEL', '24', 'PR-2026-000001'],
      ['ADJUSTMENT', '-2', null],
      ['SALE', '-60', 'SI-2026-000001'],
      ['SALE_RETURN', '12', 'SR-2026-000001'],
      ['TRANSFER_OUT', '-24', 'ST-2026-000001'],
      ['ADJUSTMENT', '-1', 'SC-2026-000001'],
    ]);
    expect([card.quantity, card.avgCost]).toEqual(['145', '10.6818']);
  });

  it('W3-22 Item card brush + Nasr City -> 1 movement (TRANSFER_IN +24 at 10.6818), quantity 24', async () => {
    const res = await api().get(
      `/stock-movements/item-card?productId=${ctx.w2brush}&warehouseId=${ctx.w3nasr}`,
      ctx.w3token,
    );
    expectStatus(res, 200);
    const card = res.body.data;
    expect(
      list(card.movements).map((m) => [m.type, m.quantity, m.unitCost]),
    ).toEqual([['TRANSFER_IN', '24', '10.6818']]);
    expect(card.quantity).toBe('24');
  });
}
