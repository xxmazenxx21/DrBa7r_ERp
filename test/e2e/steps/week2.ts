/**
 * requests.http "WEEK 2 - THE BIG TEST" (W2-0 ... W2-16, 24 requests), step
 * by step: the same method, path and body; the status and every number /
 * code / status of the request's comment. Runs first, on an EMPTY database.
 * Final check: 100 + 120 - 24 + 24 - 2 = 218 @ 10.6818.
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

/** The brush in Maadi (read-only check). */
const maadiBrush = () =>
  itemCard(api(), ctx.w2brush, ctx.w2warehouse, ctx.w2token);

export function week2(): void {
  it('W2-0 Login (admin / admin123 is created on an empty database)', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    expect(res.body.data.user.username).toBe('admin');
    ctx.w2token = id(res.body.data.access_token);
  });

  it('W2-1 EGP, the default currency -> isDefault true', async () => {
    const res = await api().post(
      '/currency',
      { code: 'EGP', name: 'جنيه مصري', symbol: 'ج.م', isDefault: true },
      ctx.w2token,
    );
    expectStatus(res, 201);
    expect(res.body.data.code).toBe('EGP');
    expect(res.body.data.isDefault).toBe(true);
    ctx.w2egp = id(res.body.data.id);
  });

  it('W2-2a Branch', async () => {
    const res = await api().post(
      '/branch',
      { name: 'فرع المعادي', address: 'المعادي' },
      ctx.w2token,
    );
    expectStatus(res, 201);
    ctx.w2branch = id(res.body.data.id);
  });

  it('W2-2b Warehouse in the branch', async () => {
    const res = await api().post(
      `/inventory/branch/${ctx.w2branch}`,
      { name: 'مخزن المعادي', address: 'المعادي' },
      ctx.w2token,
    );
    expectStatus(res, 201);
    ctx.w2warehouse = id(res.body.data.id);
  });

  it('W2-2c Category', async () => {
    const res = await api().post(
      '/categories',
      { name: 'أدوات العناية' },
      ctx.w2token,
    );
    expectStatus(res, 201);
    ctx.w2category = id(res.body.data.id);
  });

  it('W2-2d Unit: piece (قطعة)', async () => {
    const res = await api().post('/item-unit', { name: 'قطعة' }, ctx.w2token);
    expectStatus(res, 201);
    ctx.w2piece = id(res.body.data.id);
  });

  it('W2-2e Unit: carton (كرتونة)', async () => {
    const res = await api().post('/item-unit', { name: 'كرتونة' }, ctx.w2token);
    expectStatus(res, 201);
    ctx.w2carton = id(res.body.data.id);
  });

  it('W2-2f Product: brush (فرشة), primary unit = piece', async () => {
    const res = await api().post(
      '/products',
      {
        name: 'فرشة',
        categoryId: ctx.w2category,
        primaryItemUnitId: ctx.w2piece,
        retailPrice: 15,
        wholesalePrice: 13,
        bulkWholesalePrice: 12,
      },
      ctx.w2token,
    );
    expectStatus(res, 201);
    expect(res.body.data.primaryItemUnitId).toBe(ctx.w2piece);
    ctx.w2brush = id(res.body.data.id);
    ctx.w2brushCode = id(res.body.data.code);
  });

  it('W2-2g Supplier "النيل"', async () => {
    const res = await api().post('/supplier', { name: 'النيل' }, ctx.w2token);
    expectStatus(res, 201);
    ctx.w2supplier = id(res.body.data.id);
  });

  it('W2-3 Carton = 12 pieces -> factor "12"', async () => {
    const res = await api().post(
      `/products/${ctx.w2brush}/units`,
      { itemUnitId: ctx.w2carton, factor: 12 },
      ctx.w2token,
    );
    expectStatus(res, 201);
    expect(res.body.data.factor).toBe('12');
    ctx.w2cartonUnit = id(res.body.data.id);
  });

  it('W2-4 Opening balance: 100 brushes at 10 -> OPENING +100', async () => {
    const res = await api().post(
      `/product-inventory/inventory/${ctx.w2warehouse}`,
      { productId: ctx.w2brush, quantity: 100, costPrice: 10 },
      ctx.w2token,
    );
    expectStatus(res, 201);
    expect(res.body.data.quantity).toBe('100');
    expect(res.body.data.costPrice).toBe('10');
    ctx.w2stock = id(res.body.data.id);
    const m = lastMovement(await maadiBrush());
    expect([m.type, m.quantity]).toEqual(['OPENING', '100']);
  });

  it('W2-5 Quotation: 10 cartons x 150, discount 10%, tax 14% -> PQ-2026-000001, netTotal 1539', async () => {
    const res = await api().post(
      '/purchase-quotations',
      {
        quotationDate: '2026-11-20',
        validUntil: '2026-12-31',
        supplierId: ctx.w2supplier,
        branchId: ctx.w2branch,
        warehouseId: ctx.w2warehouse,
        discountPercent: 10,
        taxPercent: 14,
        lines: [
          {
            productId: ctx.w2brush,
            itemUnitId: ctx.w2carton,
            quantity: 10,
            unitPrice: 150,
          },
        ],
      },
      ctx.w2token,
    );
    expectStatus(res, 201);
    expect(res.body.data.code).toBe('PQ-2026-000001');
    expect(res.body.data.netTotal).toBe('1539');
    ctx.w2quotation = id(res.body.data.id);
  });

  it('W2-6a Quotation DRAFT -> SENT', async () => {
    const res = await api().patch(
      `/purchase-quotations/${ctx.w2quotation}/status`,
      { status: 'SENT' },
      ctx.w2token,
    );
    expectStatus(res, 200);
    expect(res.body.data.status).toBe('SENT');
  });

  it('W2-6b Quotation SENT -> ACCEPTED', async () => {
    const res = await api().patch(
      `/purchase-quotations/${ctx.w2quotation}/status`,
      { status: 'ACCEPTED' },
      ctx.w2token,
    );
    expectStatus(res, 200);
    expect(res.body.data.status).toBe('ACCEPTED');
  });

  it('W2-7 Convert to a CREDIT invoice -> PI-2026-000001 DRAFT, quotation CONVERTED', async () => {
    const res = await api().post(
      `/purchase-quotations/${ctx.w2quotation}/convert-to-invoice`,
      { paymentType: 'CREDIT', invoiceDate: '2026-11-24' },
      ctx.w2token,
    );
    expectStatus(res, 201);
    expect(res.body.data.invoice.code).toBe('PI-2026-000001');
    expect(res.body.data.invoice.status).toBe('DRAFT');
    expect(res.body.data.quotation.status).toBe('CONVERTED');
    ctx.w2invoiceId = id(res.body.data.invoice.id);
  });

  it('W2-8 Pay 500 -> paidAmount 500, remainingAmount 1039', async () => {
    const res = await api().patch(
      `/purchase-invoices/${ctx.w2invoiceId}`,
      { paidAmount: 500 },
      ctx.w2token,
    );
    expectStatus(res, 200);
    expect(res.body.data.paidAmount).toBe('500');
    expect(res.body.data.remainingAmount).toBe('1039');
  });

  it('W2-9 Post the invoice -> stock 220, average 10.6818 (PURCHASE +120 at 11.25)', async () => {
    const res = await api().post(
      `/purchase-invoices/${ctx.w2invoiceId}/post`,
      undefined,
      ctx.w2token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    ctx.w2postLine = id(res.body.data.lines[0].id);
    const card = await maadiBrush();
    expect([card.quantity, card.avgCost]).toEqual(['220', '10.6818']);
    const m = lastMovement(card);
    expect([m.type, m.quantity, m.unitCost]).toEqual([
      'PURCHASE',
      '120',
      '11.25',
    ]);
  });

  it('W2-10 Post it again -> 409 INVALID_STATUS', async () => {
    const res = await api().post(
      `/purchase-invoices/${ctx.w2invoiceId}/post`,
      undefined,
      ctx.w2token,
    );
    expectError(res, 409, 'INVALID_STATUS');
  });

  it('W2-11 Return 2 cartons of the invoice (linked) -> PR-2026-000001, netTotal 307.80', async () => {
    const res = await api().post(
      '/purchase-returns',
      {
        returnDate: '2026-11-25',
        purchaseInvoiceId: ctx.w2invoiceId,
        reason: 'تالف',
        lines: [{ purchaseInvoiceLineId: ctx.w2postLine, quantity: 2 }],
      },
      ctx.w2token,
    );
    expectStatus(res, 201);
    expect(res.body.data.code).toBe('PR-2026-000001');
    expect(res.body.data.netTotal).toBe('307.8'); // 307.80
    ctx.w2return = id(res.body.data.id);
  });

  it('W2-12 Post the return -> stock 196, average 10.6818 (PURCHASE_RETURN -24)', async () => {
    const res = await api().post(
      `/purchase-returns/${ctx.w2return}/post`,
      undefined,
      ctx.w2token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    const card = await maadiBrush();
    expect([card.quantity, card.avgCost]).toEqual(['196', '10.6818']);
    const m = lastMovement(card);
    expect([m.type, m.quantity]).toEqual(['PURCHASE_RETURN', '-24']);
  });

  it('W2-13 Cancel the invoice -> 400 (it has a POSTED return)', async () => {
    const res = await api().post(
      `/purchase-invoices/${ctx.w2invoiceId}/cancel`,
      undefined,
      ctx.w2token,
    );
    expectStatus(res, 400);
  });

  it('W2-14 Cancel the return -> stock 220 (PURCHASE_RETURN_CANCEL +24)', async () => {
    const res = await api().post(
      `/purchase-returns/${ctx.w2return}/cancel`,
      undefined,
      ctx.w2token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('CANCELLED');
    const card = await maadiBrush();
    expect(card.quantity).toBe('220');
    const m = lastMovement(card);
    expect([m.type, m.quantity]).toEqual(['PURCHASE_RETURN_CANCEL', '24']);
  });

  it('W2-15 Stock count: set the stock to 218, reason "جرد" -> ADJUSTMENT -2', async () => {
    const res = await api().patch(
      `/product-inventory/${ctx.w2stock}`,
      { quantity: 218, reason: 'جرد' },
      ctx.w2token,
    );
    expectStatus(res, 200);
    expect(res.body.data.quantity).toBe('218');
    const m = lastMovement(await maadiBrush());
    expect([m.type, m.quantity, m.reason]).toEqual(['ADJUSTMENT', '-2', 'جرد']);
  });

  it('W2-16 Item card -> 5 movements (OPENING +100, PURCHASE +120, PURCHASE_RETURN -24, PURCHASE_RETURN_CANCEL +24, ADJUSTMENT -2), quantity 218', async () => {
    const res = await api().get(
      `/stock-movements/item-card?productId=${ctx.w2brush}&warehouseId=${ctx.w2warehouse}`,
      ctx.w2token,
    );
    expectStatus(res, 200);
    const card = res.body.data;
    expect(list(card.movements).map((m) => [m.type, m.quantity])).toEqual([
      ['OPENING', '100'],
      ['PURCHASE', '120'],
      ['PURCHASE_RETURN', '-24'],
      ['PURCHASE_RETURN_CANCEL', '24'],
      ['ADJUSTMENT', '-2'],
    ]);
    expect(card.quantity).toBe('218');
    expect(card.avgCost).toBe('10.6818'); // the final check: 218 @ 10.6818
  });
}
