/**
 * requests.http "WEEK 8 - THE BIG TEST" (W8-0 ...), step by step, right
 * after Week 7 on the same data: the product image, the cash transfers, the
 * damaged goods + scrap, the maintenance and the warranty. "Today" is the
 * fixed clock 2026-12-07 (test/e2e/env.ts).
 * Tokens: w8token (admin, مدير النظام), ctx.w6sara (sara, بياع, Nasr City:
 * products.view, no products.manage and no cash-transfers.*).
 * The steps are added task by task (Task 1: W8-0 ... W8-4, Task 3: W8-5 ...
 * W8-18, Task 4: W8-19 ... W8-23, the end; Task 2 has no step of its own).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

const FIXTURES = join(__dirname, '..', '..', 'fixtures', 'week8');
const PNG = readFileSync(join(FIXTURES, 'product.png'));
const JPG = readFileSync(join(FIXTURES, 'product.jpg'));
const FAKE = readFileSync(join(FIXTURES, 'fake.png')); // a text file named .png

const imagePath = () => `/products/${ctx.w2brush}/image`;
const upload = (bytes: Buffer, name: string, type = 'image/png') =>
  api().uploadBytes(imagePath(), bytes, name, type, ctx.w8token);

/** The `image` of the brush in GET /products/:id (read-only). */
const brushImage = async () => {
  const res = await api().get(`/products/${ctx.w2brush}`, ctx.w8token);
  expectStatus(res, 200);
  return res.body.data.image;
};

/** The balance of an account as the API shows it (read-only). */
const balanceOf = async (accountId: string) => {
  const res = await api().get(`/accounts/${accountId}`, ctx.w8token);
  expectStatus(res, 200);
  return res.body.data.balance;
};

/** POST as admin (w8token). */
const post = (path: string, body?: object) =>
  api().post(path, body, ctx.w8token);
const get = async (path: string) => {
  const res = await api().get(path, ctx.w8token);
  expectStatus(res, 200);
  return res.body.data;
};

/** [quantity, average cost] of a product in a warehouse (read-only). */
const stockOf = async (productId: string, warehouseId: string) => {
  const card = await itemCard(api(), productId, warehouseId, ctx.w8token);
  return [card.quantity, card.avgCost];
};

/** The only entry of a document: its code and its lines (read-only). */
const entryOf = async (sourceCode: string) => {
  const entries = await entriesOf(api(), sourceCode, ctx.w8token);
  expect(entries).toHaveLength(1);
  return {
    entry: entries[0],
    code: entries[0].code,
    lines: entryLines(entries[0]),
  };
};

/** One line of a sales invoice / a part / a scrap note, in pieces. */
const pieces = (productId: string, quantity: number, rest: object = {}) => ({
  productId,
  itemUnitId: ctx.w2piece,
  quantity,
  ...rest,
});

/** The message of the damaged-goods warehouse guard. */
const DAMAGED = "This is the damaged-goods warehouse: it can't be used here";

export function week8(): void {
  it('W8-0 Login as admin -> 201, data.access_token (@w8token), user.role.isSuperAdmin true, 102 permissions (92 before Week 10 Task 1, 96 before Week 11 Prompt 1)', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    const user = res.body.data.user;
    expect(user.role.isSuperAdmin).toBe(true);
    expect(list(user.permissions)).toHaveLength(102); // 92 before Week 10 Task 1, 96 before Week 11 Prompt 1
    ctx.w8token = id(res.body.data.access_token);
  });

  it('W8-1a The image of the brush: POST product.png -> 201 { mimeType image/png, sizeBytes, updatedAt }', async () => {
    expect(await brushImage()).toBeNull();
    const res = await upload(PNG, 'product.png');
    expectStatus(res, 201);
    expect(res.body.data).toEqual({
      mimeType: 'image/png',
      sizeBytes: PNG.length,
      updatedAt: expect.any(String) as unknown,
    });
  });

  it('W8-1b POST again -> 409 ALREADY_EXISTS, field file "The product already has an image: delete it first"', async () => {
    const res = await upload(JPG, 'product.jpg', 'image/jpeg');
    expectError(
      res,
      409,
      'ALREADY_EXISTS',
      'file',
      'The product already has an image: delete it first',
    );
  });

  it('W8-1c GET the image -> 200 image/png, the very same bytes, Cache-Control private, no-cache + ETag (the same ETag again -> 304); sara (products.view) sees it, but her POST / DELETE -> 403', async () => {
    const res = await api().getFile(imagePath(), ctx.w8token);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['content-length']).toBe(String(PNG.length));
    expect(res.headers['cache-control']).toBe('private, no-cache');
    expect(res.headers.etag).toMatch(/^"[^"]+"$/);
    expect(res.bytes.equals(PNG)).toBe(true);

    const again = await api().getFile(imagePath(), ctx.w8token, {
      'If-None-Match': res.headers.etag,
    });
    expect([again.status, again.bytes.length]).toEqual([304, 0]);

    const sara = await api().getFile(imagePath(), ctx.w6sara);
    expect([sara.status, sara.bytes.equals(PNG)]).toEqual([200, true]);
    const post = await api().uploadBytes(
      imagePath(),
      PNG,
      'product.png',
      'image/png',
      ctx.w6sara,
    );
    expectError(post, 403, 'FORBIDDEN');
    const del = await api().delete(imagePath(), ctx.w6sara);
    expectError(del, 403, 'FORBIDDEN');
  });

  it('W8-1d DELETE the image (مسح نهائي) -> 200; then GET -> 404 "The product has no image", and DELETE again -> 404; image null in the product', async () => {
    const res = await api().delete(imagePath(), ctx.w8token);
    expectStatus(res, 200);
    expect(res.body.data).toBeNull();

    const none = 'The product has no image';
    const get = await api().get(imagePath(), ctx.w8token);
    expectError(get, 404, 'NOT_FOUND', null, none);
    const del = await api().delete(imagePath(), ctx.w8token);
    expectError(del, 404, 'NOT_FOUND', null, none);
    expect(await brushImage()).toBeNull();
  });

  it('W8-1e A text file named fake.png, a file over 1 MB, no file -> 400 field file; then POST product.jpg -> 201; GET /products/:id, the list and the barcode have image.mimeType "image/jpeg" and no bytes; the audit log has added / removed / added, no bytes', async () => {
    const fake = await upload(FAKE, 'fake.png');
    expectError(
      fake,
      400,
      'BAD_REQUEST',
      'file',
      'The image must be a PNG, JPEG or WebP',
    );
    // a real PNG start, so only the size can refuse it
    const tooBig = await upload(
      Buffer.concat([PNG, Buffer.alloc(1_048_576)]),
      'big.png',
    );
    expectError(
      tooBig,
      400,
      'BAD_REQUEST',
      'file',
      'The image must be at most 1MB',
    );
    const noFile = await api().post(imagePath(), {}, ctx.w8token);
    expectError(noFile, 400, 'VALIDATION_FAILED', 'file');
    const noProduct = await api().uploadBytes(
      '/products/nope/image',
      PNG,
      'product.png',
      'image/png',
      ctx.w8token,
    );
    expectError(noProduct, 404, 'NOT_FOUND');
    expect(await brushImage()).toBeNull();

    // the browser's mimetype is wrong on purpose: the type comes from the bytes
    const res = await upload(JPG, 'product.jpg', 'image/png');
    expectStatus(res, 201);
    const image = {
      mimeType: 'image/jpeg',
      sizeBytes: JPG.length,
      updatedAt: res.body.data.updatedAt,
    };
    expect(res.body.data).toEqual(image);

    const one = await api().get(`/products/${ctx.w2brush}`, ctx.w8token);
    expectStatus(one, 200);
    expect(one.body.data.image).toEqual(image);
    expect(one.body.data).toHaveProperty('warrantyMonths', null);
    const all = await api().get('/products', ctx.w8token);
    expectStatus(all, 200);
    expect(
      list(all.body.data)
        .filter((p) => p.image !== null)
        .map((p) => [p.id, p.image]),
    ).toEqual([[ctx.w2brush, image]]);
    const scan = await api().get(
      `/products/barcode/${text(one.body.data.barcode)}`,
      ctx.w8token,
    );
    expectStatus(scan, 200);
    expect(scan.body.data.product.image).toEqual(image);

    // the audit log: what happened, never the bytes
    const audit = await api().get(
      `/audit-logs?entityType=Product&entityId=${ctx.w2brush}&pageSize=3`,
      ctx.w8token,
    );
    expectStatus(audit, 200);
    expect(
      list(audit.body.data.items).map((l) => [l.action, l.changes]),
    ).toEqual([
      [
        'UPDATE',
        { image: 'added', mimeType: 'image/jpeg', sizeBytes: JPG.length },
      ],
      [
        'UPDATE',
        { image: 'removed', mimeType: 'image/png', sizeBytes: PNG.length },
      ],
      [
        'UPDATE',
        { image: 'added', mimeType: 'image/png', sizeBytes: PNG.length },
      ],
    ]);
  });

  it('W8-2 A bank: POST /accounts { بنك مصر, parentId acc-1102, isCash } -> 201, code 110201 (@w8bank); 1102 became a group (رئيسي); GET /accounts/cash has 110201 and not 1102', async () => {
    const res = await api().post(
      '/accounts',
      { name: 'بنك مصر', parentId: 'acc-1102', isCash: true },
      ctx.w8token,
    );
    expectStatus(res, 201);
    expect([res.body.data.code, res.body.data.isCash]).toEqual([
      '110201',
      true,
    ]);
    ctx.w8bank = id(res.body.data.id);

    const parent = await api().get('/accounts/acc-1102', ctx.w8token);
    expectStatus(parent, 200);
    expect(parent.body.data.isGroup).toBe(true);
    const cash = await api().get('/accounts/cash', ctx.w8token);
    expectStatus(cash, 200);
    expect(list(cash.body.data).map((a) => text(a.code))).toEqual([
      '1101',
      '110201',
      '110601',
    ]);
  });

  it('W8-3a The deposit: POST /cash-transfers 5000 from the cash box 1101 to بنك مصر, Maadi, 2026-12-07 -> 201 CT-2026-000001 DRAFT, feeAmount 0 (@w8ct1). Before it, refused: the same account twice, the van custody, the group 1102, sara (403)', async () => {
    const body = {
      transferDate: '2026-12-07',
      branchId: ctx.w2branch,
      fromAccountId: 'acc-1101',
      toAccountId: ctx.w8bank,
      amount: 5000,
    };
    const post = (over: object, token = ctx.w8token) =>
      api().post('/cash-transfers', { ...body, ...over }, token);

    expectError(
      await post({ toAccountId: 'acc-1101' }),
      400,
      'BAD_REQUEST',
      'toAccountId',
      'toAccountId must be different from fromAccountId',
    );
    expectError(
      await post({ toAccountId: ctx.w7custody }),
      400,
      'BAD_REQUEST',
      'toAccountId',
      'A vehicle custody moves through vouchers and vehicle days',
    );
    expectError(
      await post({ fromAccountId: ctx.w7custody }),
      400,
      'BAD_REQUEST',
      'fromAccountId',
      'A vehicle custody moves through vouchers and vehicle days',
    );
    expectError(
      await post({ fromAccountId: 'acc-1102' }),
      400,
      'BAD_REQUEST',
      'fromAccountId',
      'fromAccountId must be a cash account (a leaf account with isCash)',
    );
    expectError(await post({ toAccountId: 'nope' }), 400, 'DOES_NOT_EXIST');
    expectError(await post({ amount: 0 }), 400, 'VALIDATION_FAILED', 'amount');
    expectError(
      await post({ feeAmount: -1 }),
      400,
      'VALIDATION_FAILED',
      'feeAmount',
    );
    expectError(await post({}, ctx.w6sara), 403, 'FORBIDDEN');

    const res = await post({});
    expectStatus(res, 201);
    const d = res.body.data;
    expect([d.code, d.status, d.amount, d.feeAmount, d.journalEntry]).toEqual([
      'CT-2026-000001', // the refused ones took no number
      'DRAFT',
      '5000',
      '0',
      null,
    ]);
    expect([d.fromAccount.code, d.toAccount.name, d.branchId]).toEqual([
      '1101',
      'بنك مصر',
      ctx.w2branch,
    ]);
    ctx.w8ct1 = id(d.id);
  });

  it('W8-3b Post it -> POSTED, JE-2026-000030: 110201 Dr 5000 / 1101 Cr 5000; twice -> 409 INVALID_STATUS', async () => {
    const res = await api().post(
      `/cash-transfers/${ctx.w8ct1}/post`,
      undefined,
      ctx.w8token,
    );
    expectStatus(res, 201);
    expect([res.body.data.status, res.body.data.journalEntry.code]).toEqual([
      'POSTED',
      'JE-2026-000030',
    ]);
    const entries = await entriesOf(api(), 'CT-2026-000001', ctx.w8token);
    expect(entries).toHaveLength(1);
    const [entry] = entries;
    expect([
      entry.sourceType,
      entry.entryDate,
      entry.branchId,
      entry.description,
    ]).toEqual([
      'CT',
      '2026-12-07T00:00:00.000Z',
      ctx.w2branch,
      'تحويل نقدية CT-2026-000001 من الخزنة الرئيسية إلى بنك مصر',
    ]);
    expect(entryLines(entry)).toEqual(['110201 Dr 5000', '1101 Cr 5000']);
    const line = (l: Json) => [l.branchId, l.description];
    for (const l of list(entry.lines)) {
      expect(line(l)).toEqual([ctx.w2branch, entry.description]);
    }
    expect(await balanceOf(ctx.w8bank)).toBe('5000.00');
    expect(await balanceOf('acc-1101')).toBe('4071.56');

    const twice = await api().post(
      `/cash-transfers/${ctx.w8ct1}/post`,
      undefined,
      ctx.w8token,
    );
    expectError(twice, 409, 'INVALID_STATUS', 'status');
  });

  it('W8-4a The withdrawal: POST /cash-transfers 500 from بنك مصر to the cash box 1101, feeAmount 5, reference "سحب" -> 201 CT-2026-000002 DRAFT (@w8ct2)', async () => {
    const res = await api().post(
      '/cash-transfers',
      {
        transferDate: '2026-12-07',
        branchId: ctx.w2branch,
        fromAccountId: ctx.w8bank,
        toAccountId: 'acc-1101',
        amount: 500,
        feeAmount: 5,
        reference: 'سحب',
      },
      ctx.w8token,
    );
    expectStatus(res, 201);
    const d = res.body.data;
    expect([d.code, d.status, d.amount, d.feeAmount, d.reference]).toEqual([
      'CT-2026-000002',
      'DRAFT',
      '500',
      '5',
      'سحب',
    ]);
    ctx.w8ct2 = id(d.id);
  });

  it('W8-4b Post it -> POSTED, JE-2026-000031: 1101 Dr 500 + 5207 Dr 5 / 110201 Cr 505; the bank 4495.00, the cash box 4571.56; the list by account = the two transfers; the trial balance still 16309.80, the books ok', async () => {
    const res = await api().post(
      `/cash-transfers/${ctx.w8ct2}/post`,
      undefined,
      ctx.w8token,
    );
    expectStatus(res, 201);
    expect([res.body.data.status, res.body.data.journalEntry.code]).toEqual([
      'POSTED',
      'JE-2026-000031',
    ]);
    const [entry] = await entriesOf(api(), 'CT-2026-000002', ctx.w8token);
    expect(entryLines(entry)).toEqual([
      '1101 Dr 500',
      '5207 Dr 5',
      '110201 Cr 505',
    ]);
    expect(await balanceOf(ctx.w8bank)).toBe('4495.00');
    expect(await balanceOf('acc-1101')).toBe('4571.56');
    expect(await balanceOf('acc-5207')).toBe('5.00');

    // accountId = from OR to; newest first
    const all = await api().get(
      `/cash-transfers?accountId=${ctx.w8bank}&status=POSTED`,
      ctx.w8token,
    );
    expectStatus(all, 200);
    expect(list(all.body.data.items).map((t) => t.code)).toEqual([
      'CT-2026-000002',
      'CT-2026-000001',
    ]);
    const found = await api().get(
      `/cash-transfers?accountId=acc-1101&search=${encodeURIComponent('سحب')}`,
      ctx.w8token,
    );
    expectStatus(found, 200);
    expect(list(found.body.data.items).map((t) => t.code)).toEqual([
      'CT-2026-000002',
    ]);

    const trial = await api().get('/accounts/trial-balance', ctx.w8token);
    expectStatus(trial, 200);
    const { balanceDebit, balanceCredit } = trial.body.data.totals;
    expect([balanceDebit, balanceCredit]).toEqual(['16309.80', '16309.80']);
    const books = await api().get('/accounts/integrity', ctx.w8token);
    expectStatus(books, 200);
    expect(books.body.data.ok).toBe(true);
  });

  it('W8-5 A new product فرشة كهربائية: piece, STOCK, retail 650, warrantyMonths 12 -> 201, warrantyMonths 12, image null (@w8electric); 121 months -> 400 field warrantyMonths', async () => {
    const body = {
      name: 'فرشة كهربائية',
      categoryId: ctx.w2category,
      primaryItemUnitId: ctx.w2piece,
      itemType: 'STOCK',
      retailPrice: 650,
      wholesalePrice: 650,
      bulkWholesalePrice: 650,
      warrantyMonths: 12,
    };
    expectError(
      await post('/products', { ...body, warrantyMonths: 121 }),
      400,
      'VALIDATION_FAILED',
      'warrantyMonths',
    );
    const res = await post('/products', body);
    expectStatus(res, 201);
    expect([res.body.data.warrantyMonths, res.body.data.image]).toEqual([
      12,
      null,
    ]);
    ctx.w8electric = id(res.body.data.id);
  });

  it('W8-6 Its opening stock in Maadi: 5 at 400 -> 201; JE-2026-000032: 1104 Dr 2000 / 3102 Cr 2000', async () => {
    const res = await post(`/product-inventory/inventory/${ctx.w2warehouse}`, {
      productId: ctx.w8electric,
      quantity: 5,
      costPrice: 400,
    });
    expectStatus(res, 201);
    expect(await stockOf(ctx.w8electric, ctx.w2warehouse)).toEqual([
      '5',
      '400',
    ]);
    // an OPENING_STOCK entry has no document code: the last entry
    const all = await get('/journal-entries?sourceType=OPENING_STOCK');
    const last = list(all.items).find((e) => text(e.code) === 'JE-2026-000032');
    const entry = await get(`/journal-entries/${id(last!.id)}`);
    expect(entryLines(entry)).toEqual(['1104 Dr 2000', '3102 Cr 2000']);
  });

  it('W8-7a The sale: النور, CREDIT, Maadi, 2 electric brushes x 650, tax 14% -> 201, SI-2026-000006 DRAFT, 1300 / 182 / 1482 (@w8si6)', async () => {
    const res = await post('/sales-invoices', {
      invoiceDate: '2026-12-07',
      paymentType: 'CREDIT',
      customerId: ctx.w7customer,
      branchId: ctx.w2branch,
      warehouseId: ctx.w2warehouse,
      taxPercent: 14,
      lines: [pieces(ctx.w8electric, 2, { unitPrice: 650 })],
    });
    expectStatus(res, 201);
    const d = res.body.data;
    expect([d.code, d.status, d.subTotal, d.taxValue, d.netTotal]).toEqual([
      'SI-2026-000006',
      'DRAFT',
      '1300',
      '182',
      '1482',
    ]);
    ctx.w8si6 = id(d.id);
    ctx.w8si6line = id(d.lines[0].id);

    // not POSTED yet: no warranty from it
    expectError(
      await post('/maintenance-orders', {
        branchId: ctx.w2branch,
        customerId: ctx.w7customer,
        productId: ctx.w8electric,
        salesInvoiceId: ctx.w8si6,
        receivedDate: '2026-12-07',
        complaint: 'مبتشحنش',
      }),
      400,
      'BAD_REQUEST',
      'salesInvoiceId',
      'salesInvoiceId must be a POSTED invoice (this one is DRAFT)',
    );
  });

  it('W8-7b Post it -> POSTED; JE-2026-000033: 1103 Dr 1482, 4101 Cr 1300, 2102 Cr 182, 5101 Dr 800, 1104 Cr 800 (2282 each side); Maadi 3', async () => {
    const res = await post(`/sales-invoices/${ctx.w8si6}/post`);
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    const { entry, code, lines } = await entryOf('SI-2026-000006');
    expect([code, entry.totalDebit, entry.totalCredit]).toEqual([
      'JE-2026-000033',
      '2282',
      '2282',
    ]);
    expect(lines).toEqual([
      '1103 Dr 1482',
      '4101 Cr 1300',
      '2102 Cr 182',
      '5101 Dr 800',
      '1104 Cr 800',
    ]);
    expect(await stockOf(ctx.w8electric, ctx.w2warehouse)).toEqual([
      '3',
      '400',
    ]);
  });

  it('W8-8 النور brings one back: POST /maintenance-orders { Maadi, فرشة كهربائية, SI-2026-000006, 2026-12-07, "مبتشحنش" } -> 201, MO-2026-000001 RECEIVED, underWarranty true, warrantyUntil 2027-12-07 (@w8mo1). Before it, refused: an invoice of الشفاء, a product that is not on the invoice, tomorrow, the warranty sent by the client, sara in Maadi (403)', async () => {
    const body = {
      branchId: ctx.w2branch,
      customerId: ctx.w7customer,
      productId: ctx.w8electric,
      salesInvoiceId: ctx.w8si6,
      receivedDate: '2026-12-07',
      complaint: 'مبتشحنش',
    };
    const send = (over: object, token = ctx.w8token) =>
      api().post('/maintenance-orders', { ...body, ...over }, token);

    expectError(
      await send({ salesInvoiceId: ctx.w3invoiceId }),
      400,
      'BAD_REQUEST',
      'salesInvoiceId',
      "salesInvoiceId must be an invoice of the order's customer",
    );
    expectError(
      await send({ productId: ctx.w2brush }),
      400,
      'BAD_REQUEST',
      'salesInvoiceId',
      "The invoice doesn't contain this product",
    );
    expectError(
      await send({ receivedDate: '2026-12-08' }),
      400,
      'BAD_REQUEST',
      'receivedDate',
      "receivedDate can't be in the future",
    );
    expectError(
      await send({ underWarranty: true }),
      400,
      'VALIDATION_FAILED',
      'underWarranty',
    );
    expectError(await send({}, ctx.w6sara), 403, 'FORBIDDEN', 'branchId');

    const res = await send({});
    expectStatus(res, 201);
    const d = res.body.data;
    expect([
      d.code, // the refused ones took no number
      d.status,
      d.underWarranty,
      d.warrantyUntil,
      d.salesInvoice.code,
      d.daysOpen,
    ]).toEqual([
      'MO-2026-000001',
      'RECEIVED',
      true,
      '2027-12-07T00:00:00.000Z',
      'SI-2026-000006',
      0,
    ]);
    ctx.w8mo1 = id(d.id);

    // sara (بياع, Nasr City) doesn't see an order of Maadi
    const sara = await api().get(
      `/maintenance-orders/${ctx.w8mo1}`,
      ctx.w6sara,
    );
    expectError(sara, 404, 'NOT_FOUND');
  });

  it('W8-9 POST :id/status { IN_REPAIR, diagnosis "البطارية بايظة" } -> IN_REPAIR; deliver now -> 409 INVALID_STATUS; delete -> 409; another customer now -> 409', async () => {
    const path = `/maintenance-orders/${ctx.w8mo1}`;
    const res = await post(`${path}/status`, {
      status: 'IN_REPAIR',
      diagnosis: 'البطارية بايظة',
    });
    expectStatus(res, 201);
    expect([res.body.data.status, res.body.data.diagnosis]).toEqual([
      'IN_REPAIR',
      'البطارية بايظة',
    ]);
    expectError(
      await post(`${path}/deliver`),
      409,
      'INVALID_STATUS',
      'status',
      'This maintenance order is IN_REPAIR: only a READY maintenance order can be delivered',
    );
    const del = await api().delete(path, ctx.w8token);
    expectError(del, 409, 'INVALID_STATUS', 'status');
    const patch = await api().patch(
      path,
      { customerId: ctx.w3customer },
      ctx.w8token,
    );
    expectError(patch, 409, 'INVALID_STATUS', 'status');
  });

  it("W8-10 PUT :id/parts (1 electric brush from Maadi); status READY without a result -> 400 field result; { READY, REPLACED } -> READY; no stock moved yet (Maadi 3). Refused parts: from Nasr City, a unit the product doesn't have, quantity 0", async () => {
    const path = `/maintenance-orders/${ctx.w8mo1}`;
    const put = (line: object) =>
      api().put(`${path}/parts`, { lines: [line] }, ctx.w8token);
    const part = pieces(ctx.w8electric, 1, { warehouseId: ctx.w2warehouse });

    expectError(
      await put({ ...part, warehouseId: ctx.w3nasr }),
      400,
      'BAD_REQUEST',
      'lines.0.warehouseId',
    );
    expectError(
      await put({ ...part, itemUnitId: ctx.w2carton }),
      400,
      'BAD_REQUEST',
      'lines.0.itemUnitId',
    );
    expectError(
      await put({ ...part, quantity: 0 }),
      400,
      'VALIDATION_FAILED',
      'lines.0.quantity',
    );
    const res = await put(part);
    expectStatus(res, 200);
    const parts = list(res.body.data.parts);
    expect(
      parts.map((p) => [p.product.name, p.baseQuantity, p.unitCost]),
    ).toEqual([['فرشة كهربائية', '1', null]]);

    expectError(
      await post(`${path}/status`, { status: 'READY' }),
      400,
      'VALIDATION_FAILED',
      'result',
    );
    const ready = await post(`${path}/status`, {
      status: 'READY',
      result: 'REPLACED',
    });
    expectStatus(ready, 201);
    expect([ready.body.data.status, ready.body.data.result]).toEqual([
      'READY',
      'REPLACED',
    ]);
    expect((await stockOf(ctx.w8electric, ctx.w2warehouse))[0]).toBe('3');
  });

  it('W8-11 Deliver (two calls at once -> one 201, one 409) -> DELIVERED, deliveredDate 2026-12-07; ONE entry JE-2026-000034: 5104 Dr 400 / 1104 Cr 400, no customer on 5104; Maadi 2; then PUT parts -> 409', async () => {
    const path = `/maintenance-orders/${ctx.w8mo1}`;
    expectError(
      await post(`${path}/deliver`, { deliveredDate: '2026-12-06' }),
      400,
      'BAD_REQUEST',
      'deliveredDate',
      'deliveredDate must be on or after receivedDate',
    );
    const both = await Promise.all([
      post(`${path}/deliver`),
      post(`${path}/deliver`),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const lost = both.find((r) => r.status === 409)!;
    expectError(lost, 409, 'INVALID_STATUS', 'status');

    const d = both.find((r) => r.status === 201)!.body.data;
    expect([d.status, d.deliveredDate, d.journalEntry.code]).toEqual([
      'DELIVERED',
      '2026-12-07T00:00:00.000Z',
      'JE-2026-000034',
    ]);
    expect([d.parts[0].unitCost, d.parts[0].totalCost]).toEqual(['400', '400']);

    const { entry, code, lines } = await entryOf('MO-2026-000001');
    expect([code, entry.sourceType, entry.description]).toEqual([
      'JE-2026-000034',
      'MO',
      'صيانة في الضمان MO-2026-000001 - سوبر ماركت النور - فرشة كهربائية',
    ]);
    expect(lines).toEqual(['5104 Dr 400', '1104 Cr 400']);
    expect(
      list(entry.lines).map((l) => [l.customerId, l.warehouseId, l.branchId]),
    ).toEqual([
      [null, null, ctx.w2branch],
      [null, ctx.w2warehouse, ctx.w2branch],
    ]);
    expect((await stockOf(ctx.w8electric, ctx.w2warehouse))[0]).toBe('2');
    const move = lastMovement(
      await itemCard(api(), ctx.w8electric, ctx.w2warehouse, ctx.w8token),
    );
    expect([move.type, move.quantity, move.sourceCode]).toEqual([
      'MAINTENANCE',
      '-1',
      'MO-2026-000001',
    ]);
    // delivered: nothing changes any more
    const again = await api().put(`${path}/parts`, { lines: [] }, ctx.w8token);
    expectError(again, 409, 'INVALID_STATUS', 'status');
  });

  it('W8-12 A service: POST /products أجرة صيانة, SERVICE, 150 -> 201 (@w8fee)', async () => {
    const res = await post('/products', {
      name: 'أجرة صيانة',
      categoryId: ctx.w2category,
      primaryItemUnitId: ctx.w2piece,
      itemType: 'SERVICE',
      retailPrice: 150,
      wholesalePrice: 150,
      bulkWholesalePrice: 150,
    });
    expectStatus(res, 201);
    ctx.w8fee = id(res.body.data.id);
  });

  it('W8-13 الشفاء, an electric brush without an invoice, "الزرار واقع" -> 201, MO-2026-000002, underWarranty false, warrantyUntil null (@w8mo2); PUT parts -> 400 field lines', async () => {
    const res = await post('/maintenance-orders', {
      branchId: ctx.w2branch,
      customerId: ctx.w3customer,
      productId: ctx.w8electric,
      receivedDate: '2026-12-07',
      complaint: 'الزرار واقع',
    });
    expectStatus(res, 201);
    const d = res.body.data;
    expect([d.code, d.underWarranty, d.warrantyUntil]).toEqual([
      'MO-2026-000002',
      false,
      null,
    ]);
    ctx.w8mo2 = id(d.id);
    const parts = await api().put(
      `/maintenance-orders/${ctx.w8mo2}/parts`,
      { lines: [pieces(ctx.w8electric, 1, { warehouseId: ctx.w2warehouse })] },
      ctx.w8token,
    );
    expectError(
      parts,
      400,
      'BAD_REQUEST',
      'lines',
      'Out of warranty: sell the parts on the charge invoice',
    );
  });

  it('W8-14 The charge invoice: الشفاء, CASH, Maadi, أجرة صيانة 1 x 150, tax 14%, posted -> SI-2026-000007, 171 (@w8si7); JE-2026-000035: 1101 Dr 171, 4101 Cr 150, 2102 Cr 21, no 5101 (+ 1103 Dr 171 / Cr 171, like every cash invoice); cash 4742.56', async () => {
    const res = await post('/sales-invoices', {
      invoiceDate: '2026-12-07',
      paymentType: 'CASH',
      customerId: ctx.w3customer,
      branchId: ctx.w2branch,
      warehouseId: ctx.w2warehouse,
      taxPercent: 14,
      lines: [pieces(ctx.w8fee, 1, { unitPrice: 150 })],
    });
    expectStatus(res, 201);
    expect([res.body.data.code, res.body.data.netTotal]).toEqual([
      'SI-2026-000007',
      '171',
    ]);
    ctx.w8si7 = id(res.body.data.id);
    expectStatus(await post(`/sales-invoices/${ctx.w8si7}/post`), 201);
    const { entry, code, lines } = await entryOf('SI-2026-000007');
    expect([code, entry.totalDebit, entry.totalCredit]).toEqual([
      'JE-2026-000035',
      '342',
      '342',
    ]);
    expect(lines).toEqual([
      '1103 Dr 171',
      '4101 Cr 150',
      '2102 Cr 21',
      '1101 Dr 171',
      '1103 Cr 171',
    ]);
    expect(await balanceOf('acc-1101')).toBe('4742.56');
  });

  it('W8-15 PATCH MO-2 { chargeInvoiceId: SI-7 }, IN_REPAIR, { READY, REPAIRED }, deliver -> DELIVERED, journalEntryId null, no entry; SI-7 on MO-1 -> 409 ALREADY_EXISTS field chargeInvoiceId; an invoice of النور on MO-2 -> 400', async () => {
    const path = `/maintenance-orders/${ctx.w8mo2}`;
    const link = (order: string, chargeInvoiceId: string) =>
      api().patch(
        `/maintenance-orders/${order}`,
        { chargeInvoiceId },
        ctx.w8token,
      );
    expectError(
      await link(ctx.w8mo2, ctx.w8si6),
      400,
      'BAD_REQUEST',
      'chargeInvoiceId',
      "chargeInvoiceId must be an invoice of the order's customer",
    );
    const res = await link(ctx.w8mo2, ctx.w8si7);
    expectStatus(res, 200);
    expect(res.body.data.chargeInvoice.code).toBe('SI-2026-000007');
    expectError(
      await link(ctx.w8mo1, ctx.w8si7),
      409,
      'ALREADY_EXISTS',
      'chargeInvoiceId',
      'This invoice is already linked to another maintenance order',
    );

    for (const body of [
      { status: 'IN_REPAIR' },
      { status: 'READY', result: 'REPAIRED' },
    ]) {
      expectStatus(await post(`${path}/status`, body), 201);
    }
    const done = await post(`${path}/deliver`);
    expectStatus(done, 201);
    expect([done.body.data.status, done.body.data.journalEntryId]).toEqual([
      'DELIVERED',
      null,
    ]);
    expect(await entriesOf(api(), 'MO-2026-000002', ctx.w8token)).toEqual([]);

    const all = await get('/maintenance-orders?underWarranty=true');
    expect(list(all.items).map((o) => o.code)).toEqual(['MO-2026-000001']);
    const found = await get(
      `/maintenance-orders?status=DELIVERED&search=${encodeURIComponent('الزرار')}`,
    );
    expect(list(found.items).map((o) => o.code)).toEqual(['MO-2026-000002']);
  });

  it("W8-16a النور returns the second one DAMAGED: POST /sales-returns 1 of SI-2026-000006, condition DAMAGED, refund 0 -> 201, SR-2026-000002 (@w8sr2), in «تالف - فرع المعادي», made by itself (isDamaged true); the invoice's warehouse sent with DAMAGED -> 400 field warehouseId", async () => {
    const body = {
      returnDate: '2026-12-07',
      salesInvoiceId: ctx.w8si6,
      condition: 'DAMAGED',
      refundAmount: 0,
      lines: [{ salesInvoiceLineId: ctx.w8si6line, quantity: 1 }],
    };
    const damaged = async () =>
      list(await get('/inventory')).filter((w) => text(w.isDamaged) === 'true');
    expect(await damaged()).toEqual([]);
    expectError(
      await post('/sales-returns', { ...body, warehouseId: ctx.w2warehouse }),
      400,
      'BAD_REQUEST',
      'warehouseId',
    );
    expect(await damaged()).toEqual([]); // rolled back

    const res = await post('/sales-returns', body);
    expectStatus(res, 201);
    const d = res.body.data;
    expect([d.code, d.condition, d.warehouse.name]).toEqual([
      'SR-2026-000002',
      'DAMAGED',
      'تالف - فرع المعادي',
    ]);
    ctx.w8sr2 = id(d.id);
    ctx.w8damaged = id(d.warehouseId);
    expect(
      (await damaged()).map((w) => [w.id, w.name, w.address, w.branchId]),
    ).toEqual([
      [ctx.w8damaged, 'تالف - فرع المعادي', 'مخزن التالف', ctx.w2branch],
    ]);
  });

  it('W8-16b Post it -> POSTED; JE-2026-000036: 4102 Dr 650, 2102 Dr 91, 1103 Cr 741, 1104 (damaged) Dr 400, 5101 Cr 400 (1141 each side); the damaged warehouse has 1 at 400', async () => {
    const res = await post(`/sales-returns/${ctx.w8sr2}/post`);
    expectStatus(res, 201);
    const { entry, code, lines } = await entryOf('SR-2026-000002');
    expect([code, entry.totalDebit, entry.totalCredit]).toEqual([
      'JE-2026-000036',
      '1141',
      '1141',
    ]);
    expect(lines).toEqual([
      '4102 Dr 650',
      '2102 Dr 91',
      '1103 Cr 741',
      '1104 Dr 400',
      '5101 Cr 400',
    ]);
    expect(list(entry.lines)[3].warehouseId).toBe(ctx.w8damaged);
    expect(await stockOf(ctx.w8electric, ctx.w8damaged)).toEqual(['1', '400']);
    expect((await stockOf(ctx.w8electric, ctx.w2warehouse))[0]).toBe('2');
  });

  it('W8-6 (the negative part, possible only now) The opening stock on «تالف - فرع المعادي» -> 400 field warehouseId', async () => {
    const res = await post(`/product-inventory/inventory/${ctx.w8damaged}`, {
      productId: ctx.w2brush,
      quantity: 5,
      costPrice: 400,
    });
    expectError(res, 400, 'BAD_REQUEST', 'warehouseId', DAMAGED);
  });

  it('W8-17 Scrap note: «تالف - فرع المعادي», 1 electric brush, DEFECT, posted -> SW-2026-000001 (@w8sw1), JE-2026-000037: 5103 Dr 400 / 1104 Cr 400; the damaged warehouse 0; a sales invoice from it -> 400 field warehouseId', async () => {
    const sale = await post('/sales-invoices', {
      invoiceDate: '2026-12-07',
      paymentType: 'CASH',
      customerId: ctx.w3customer,
      branchId: ctx.w2branch,
      warehouseId: ctx.w8damaged,
      lines: [pieces(ctx.w8electric, 1, { unitPrice: 650 })],
    });
    expectError(sale, 400, 'BAD_REQUEST', 'warehouseId', DAMAGED);

    const line = pieces(ctx.w8electric, 1, { reason: 'DEFECT' });
    const body = { scrapDate: '2026-12-07', warehouseId: ctx.w8damaged };
    expectError(
      await post('/scrap-notes', { ...body, lines: [line, line] }),
      400,
      'BAD_REQUEST',
      'lines.1.productId',
    );
    expectError(
      await post('/scrap-notes', {
        ...body,
        lines: [{ ...line, productId: ctx.w8fee }],
      }),
      400,
      'BAD_REQUEST',
      'lines.0.productId',
    );
    const res = await post('/scrap-notes', { ...body, lines: [line] });
    expectStatus(res, 201);
    ctx.w8sw1 = id(res.body.data.id);
    const done = await post(`/scrap-notes/${ctx.w8sw1}/post`);
    expectStatus(done, 201);
    const d = done.body.data;
    expect([d.code, d.status, d.lines[0].totalCost]).toEqual([
      'SW-2026-000001',
      'POSTED',
      '400',
    ]);
    const { entry, code, lines } = await entryOf('SW-2026-000001');
    expect(code).toBe('JE-2026-000037');
    expect(lines).toEqual(['5103 Dr 400', '1104 Cr 400']);
    expect(list(entry.lines)[1].warehouseId).toBe(ctx.w8damaged);
    expect((await stockOf(ctx.w8electric, ctx.w8damaged))[0]).toBe('0');
  });

  it('W8-18 Scrap note: Maadi, 2 فرشة, BROKEN, posted -> SW-2026-000002 (@w8sw2), JE-2026-000038: 5103 Dr 21.36 / 1104 Cr 21.36; Maadi brush 46; the end of the story: scrap 421.36, warranty 400.00, النور 1050.40, trial balance 19871.80, the books ok', async () => {
    const res = await post('/scrap-notes', {
      scrapDate: '2026-12-07',
      warehouseId: ctx.w2warehouse,
      lines: [pieces(ctx.w2brush, 2, { reason: 'BROKEN' })],
    });
    expectStatus(res, 201);
    ctx.w8sw2 = id(res.body.data.id);
    const done = await post(`/scrap-notes/${ctx.w8sw2}/post`);
    expectStatus(done, 201);
    expect(done.body.data.code).toBe('SW-2026-000002');
    const { code, lines } = await entryOf('SW-2026-000002');
    expect(code).toBe('JE-2026-000038');
    expect(lines).toEqual(['5103 Dr 21.36', '1104 Cr 21.36']);
    expect((await stockOf(ctx.w2brush, ctx.w2warehouse))[0]).toBe('46');

    expect(await balanceOf('acc-5103')).toBe('421.36');
    expect(await balanceOf('acc-5104')).toBe('400.00');
    const customer = await get(`/customer/${ctx.w7customer}`);
    expect(customer.balance).toBe('1050.40');
    const { balanceDebit, balanceCredit } = (
      await get('/accounts/trial-balance')
    ).totals;
    expect([balanceDebit, balanceCredit]).toEqual(['19871.80', '19871.80']);
    const books = await get('/accounts/integrity');
    expect(books.ok).toBe(true);
    // MO-2026-000002 was delivered without parts: no entry, on purpose
    const check = list(books.checks).find(
      (c) => text(c.name) === 'DOCUMENTS_HAVE_ENTRIES',
    )!;
    expect([check.ok, check.details.problemCount]).toEqual([true, 0]);
  });

  it('W8-19 The scrap rate 2026-12-01 .. 2026-12-07 of the electric brush -> 200: sold 2, damaged return 1, scrap 1, scrapRate 50.00, maintenance 2 (1 under warranty), totalCost 400.00, byReason DEFECT 1; without productId the brush is the first row: scrap 2, totalCost 21.36; a missing date -> 400', async () => {
    const period = 'dateFrom=2026-12-01&dateTo=2026-12-07';
    const numbers = {
      soldQty: '2',
      damagedReturnQty: '1',
      scrapQty: '1',
      scrapRate: '50.00',
      maintenanceCount: 2,
      warrantyCount: 1,
      totalCost: '400.00',
    };
    const one = await get(
      `/reports/scrap-rate?${period}&productId=${ctx.w8electric}`,
    );
    expect(one).toEqual({
      rows: [
        {
          productId: ctx.w8electric,
          code: expect.any(String) as unknown,
          name: 'فرشة كهربائية',
          unitName: expect.any(String) as unknown,
          ...numbers,
        },
      ],
      totals: numbers,
      byReason: [{ reason: 'DEFECT', quantity: '1', totalCost: '400.00' }],
      bySupplier: [], // no scrap line has a supplier
    });

    const all = await get(`/reports/scrap-rate?${period}`);
    const rows = list(all.rows);
    expect(rows.slice(0, 2).map((r) => r.productId)).toEqual([
      ctx.w2brush, // scrap 2
      ctx.w8electric, // scrap 1
    ]);
    expect([rows[0].scrapQty, rows[0].totalCost]).toEqual(['2', '21.36']);
    expect([all.totals.scrapQty, all.totals.totalCost]).toEqual([
      '3',
      '421.36', // = the balance of 5103
    ]);
    expect(all.byReason).toEqual([
      { reason: 'BROKEN', quantity: '2', totalCost: '21.36' },
      { reason: 'DEFECT', quantity: '1', totalCost: '400.00' },
    ]);

    const noDate = await api().get(
      '/reports/scrap-rate?dateTo=2026-12-07',
      ctx.w8token,
    );
    expectError(noDate, 400, 'VALIDATION_FAILED', 'dateFrom');
  });

  it('W8-20 The maintenance report 2026-12-01 .. 2026-12-07 -> 200: received 2, delivered 2, cancelled 0, under warranty 1, open [], REPLACED 1 + REPAIRED 1, avgDaysToDeliver 0.00, warranty { 1, 400.00 }, chargedNet 150.00', async () => {
    const d = await get(
      '/reports/maintenance?dateFrom=2026-12-01&dateTo=2026-12-07',
    );
    expect(d).toEqual({
      received: 2,
      delivered: 2,
      cancelled: 0,
      underWarranty: 1,
      byStatus: {
        RECEIVED: 0,
        IN_REPAIR: 0,
        READY: 0,
        DELIVERED: 2,
        CANCELLED: 0,
      },
      byResult: {
        REPAIRED: 1,
        REPLACED: 1,
        SCRAPPED: 0,
        RETURNED_TO_SUPPLIER: 0,
        NO_FAULT: 0,
      },
      open: [],
      avgDaysToDeliver: '0.00',
      warranty: { orders: 1, totalCost: '400.00' }, // = the balance of 5104
      chargedNet: '150.00',
    });
  });

  it('W8-21 sara (بياع, Nasr City): GET /maintenance-orders -> 200 []; MO-2026-000001 of Maadi -> 404; POST /cash-transfers -> 403; GET /reports/scrap-rate -> 403', async () => {
    const all = await api().get('/maintenance-orders', ctx.w6sara);
    expectStatus(all, 200);
    expect(list(all.body.data.items)).toEqual([]);
    const one = await api().get(`/maintenance-orders/${ctx.w8mo1}`, ctx.w6sara);
    expectError(one, 404, 'NOT_FOUND');
    const transfer = await api().post(
      '/cash-transfers',
      {
        transferDate: '2026-12-07',
        branchId: ctx.w3nasrBranch,
        fromAccountId: 'acc-1101',
        toAccountId: ctx.w8bank,
        amount: 100,
      },
      ctx.w6sara,
    );
    expectError(transfer, 403, 'FORBIDDEN');
    const report = await api().get(
      '/reports/scrap-rate?dateFrom=2026-12-01&dateTo=2026-12-07',
      ctx.w6sara,
    );
    expectError(report, 403, 'FORBIDDEN');
  });

  it('W8-22 The trial balance to 2026-12-07 -> 200, 19871.80 = 19871.80, every account of the story', async () => {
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
      '1103': ['1609.92', '0.00'], // العملاء (النور 1050.40 + الشفاء 559.52)
      '1104': ['3227.74', '0.00'], // المخزون
      '1105': ['189.00', '0.00'], // ضريبة المشتريات
      '110601': ['0.00', '0.00'], // عهدة العربية (settled in Week 7)
      '1107': ['0.00', '0.00'], // سلف وعهد الموظفين (paid back in Week 7)
      '2101': ['0.00', '450.00'], // الموردين
      '2102': ['0.00', '450.80'], // ضريبة المبيعات
      '3101': ['0.00', '10000.00'], // رأس المال
      '3102': ['0.00', '4930.00'], // أرصدة افتتاحية
      '4101': ['0.00', '4041.00'], // المبيعات
      '4102': ['821.00', '0.00'], // مردودات المبيعات
      '5101': ['2188.18', '0.00'], // تكلفة البضاعة المباعة
      '5102': ['32.04', '0.00'], // فروق وتسويات المخزون
      '5103': ['421.36', '0.00'], // الهالك والتالف
      '5104': ['400.00', '0.00'], // مصروفات الضمان
      '5201': ['250.00', '0.00'], // مصروفات عامة
      '5202': ['1040.00', '0.00'], // وقود العربيات
      '5203': ['450.00', '0.00'], // صيانة العربيات
      '5207': ['5.00', '0.00'], // مصروفات بنكية
    });
    expect([d.totals.balanceDebit, d.totals.balanceCredit, d.balanced]).toEqual(
      ['19871.80', '19871.80', true],
    );
    expect(await balanceOf('acc-1101')).toBe('4742.56');
    expect(await balanceOf(ctx.w8bank)).toBe('4495.00');
  });

  it('W8-23 The books -> 200, ok true, the inventory difference of Maadi 0.02 (the books 2971.38, worked out 2971.3628; Nasr City -0.0032, so 0.01 in total); the final stock: Maadi electric brush 2 and brush 46, «تالف - فرع المعادي» 0', async () => {
    const d = await get('/accounts/integrity');
    expect(d.ok).toBe(true);
    const inventory = list(d.checks).find(
      (c) => text(c.name) === 'INVENTORY_VALUE',
    )!;
    const maadi = list(inventory.details.warehouses).find(
      (w) => text(w.warehouseId) === ctx.w2warehouse,
    )!;
    expect([maadi.ledger, maadi.stockValue, maadi.difference]).toEqual([
      '2971.38',
      '2971.36',
      '0.02',
    ]);
    expect(inventory.details.total.difference).toBe('0.01'); // as W7-30

    expect((await stockOf(ctx.w8electric, ctx.w2warehouse))[0]).toBe('2');
    expect((await stockOf(ctx.w2brush, ctx.w2warehouse))[0]).toBe('46');
    expect((await stockOf(ctx.w8electric, ctx.w8damaged))[0]).toBe('0');
  });
}
