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
  Json,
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

export function week8(): void {
  it('W8-0 Login as admin -> 201, data.access_token (@w8token), user.role.isSuperAdmin true, 92 permissions', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    const user = res.body.data.user;
    expect(user.role.isSuperAdmin).toBe(true);
    expect(list(user.permissions)).toHaveLength(92);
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
}
