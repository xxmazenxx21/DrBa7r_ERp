/**
 * requests.http "WEEK 4 - THE BIG TEST" (W4-0 ... W4-24, 25 requests), step
 * by step, right after Week 3 on the same data. Every document is dated
 * 2026-11-30, except the capital (2026-11-01). The default accounts by their
 * fixed ids (acc-1101 الخزنة الرئيسية, acc-3101 رأس المال, acc-5201 مصروفات عامة).
 * Final check: الشفاء 859.52 · النيل 0.00 · cash acc-1101 8,911.00 ·
 *              trial balance 12,730.52 = 12,730.52 · Maadi 97 (10 movements) ·
 *              integrity ok true.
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
  itemCard(api(), ctx.w2brush, ctx.w2warehouse, ctx.w4token);

/** Every node of the chart of accounts tree (roots + children, depth first). */
function flatten(nodes: Json[]): Json[] {
  return nodes.flatMap((n) => [n, ...flatten(list(n.children ?? []))]);
}

/** A statement / ledger line as [date, document, debit, credit, balance]. */
function statementRow(l: Json): (string | null)[] {
  return [
    text(l.date).slice(0, 10),
    (l.sourceCode ?? l.entryCode) as unknown as string,
    text(l.debit),
    text(l.credit),
    text(l.balance),
  ];
}

/** Trial balance rows: code -> [balanceDebit, balanceCredit]. */
function trialRows(data: Json): Record<string, [string, string]> {
  const out: Record<string, [string, string]> = {};
  for (const a of list(data.accounts)) {
    out[text(a.code)] = [text(a.balanceDebit), text(a.balanceCredit)];
  }
  return out;
}

/** A balance read back with GET /customer/:id or /supplier/:id (read-only check). */
async function balanceOf(path: string): Promise<string> {
  const res = await api().get(path, ctx.w4token);
  expectStatus(res, 200);
  return text(res.body.data.balance);
}

export function week4(): void {
  it('W4-0 Login -> data.access_token (@w4token)', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    ctx.w4token = id(res.body.data.access_token);
  });

  it('W4-1 The chart of accounts -> 5 roots (1 الأصول, 2 الخصوم, 3 حقوق الملكية, 4 الإيرادات, 5 المصروفات), 37 accounts (25 before Week 7 Task 1: + the 7 fleet accounts; 32 before Week 8 Task 1: + 5103, 5104, 5207; 35 before Week 11 Prompt 1: + 2103, 5208); acc-1101 الخزنة الرئيسية isCash true, systemKey CASH', async () => {
    const res = await api().get('/accounts', ctx.w4token);
    expectStatus(res, 200);
    const roots = list(res.body.data);
    expect(roots.map((r) => [r.code, r.name])).toEqual([
      ['1', 'الأصول'],
      ['2', 'الخصوم'],
      ['3', 'حقوق الملكية'],
      ['4', 'الإيرادات'],
      ['5', 'المصروفات'],
    ]);
    const all = flatten(roots);
    expect(all).toHaveLength(37); // 25 before Week 7 Task 1, 32 before Week 8 Task 1, 35 before Week 11 Prompt 1
    const cash = all.find((a) => a.id === ('acc-1101' as unknown as Json));
    expect(cash).toBeDefined();
    expect([cash!.name, cash!.isCash, cash!.systemKey]).toEqual([
      'الخزنة الرئيسية',
      true,
      'CASH',
    ]);
  });

  it('W4-2 Trial balance after W3 -> totals balanceDebit "3089.76" = balanceCredit "3089.76", balanced true; acc-1101 balanceCredit "100.00" (paid 500 on PI-2026-000001, received 400 on SI-2026-000001)', async () => {
    const res = await api().get('/accounts/trial-balance', ctx.w4token);
    expectStatus(res, 200);
    const d = res.body.data;
    expect(d.totals.balanceDebit).toBe('3089.76');
    expect(d.totals.balanceCredit).toBe('3089.76');
    expect(d.balanced).toBe(true);
    const cash = list(d.accounts).find(
      (a) => a.accountId === ('acc-1101' as unknown as Json),
    );
    expect(cash?.balanceCredit).toBe('100.00');
  });

  it('W4-3 صيدلية الشفاء -> "balance": "379.76" (974.70 - 400 paid - 194.94 returned)', async () => {
    const res = await api().get(`/customer/${ctx.w3customer}`, ctx.w4token);
    expectStatus(res, 200);
    expect(res.body.data.balance).toBe('379.76');
  });

  it('W4-4 Manual entry: capital 10,000 on 2026-11-01, branch Maadi: acc-1101 debit 10000 / acc-3101 credit 10000 -> 201 JE-2026-000010 DRAFT, sourceType MANUAL', async () => {
    const res = await api().post(
      '/journal-entries',
      {
        entryDate: '2026-11-01',
        description: 'رأس المال',
        branchId: ctx.w2branch,
        lines: [
          {
            accountId: 'acc-1101',
            debit: 10000,
            description: 'إيداع رأس المال في الخزنة',
          },
          { accountId: 'acc-3101', credit: 10000 },
        ],
      },
      ctx.w4token,
    );
    expectStatus(res, 201);
    const e = res.body.data;
    expect([e.code, e.status, e.sourceType]).toEqual([
      'JE-2026-000010',
      'DRAFT',
      'MANUAL',
    ]);
    ctx.w4capital = id(e.id);
  });

  it('W4-5 Post it -> 201 POSTED (postedBy / postedDate set; now it counts in every balance)', async () => {
    const res = await api().post(
      `/journal-entries/${ctx.w4capital}/post`,
      undefined,
      ctx.w4token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    expect(res.body.data.postedBy).toEqual(expect.any(String));
    expect(res.body.data.postedDate).toEqual(expect.any(String));
  });

  it('W4-6 An unbalanced entry: debit 10,000 / credit 9,000 -> 400 UNBALANCED_ENTRY, field lines ("The entry is not balanced: total debit 10000.00 != total credit 9000.00"); nothing saved, no number used', async () => {
    const res = await api().post(
      '/journal-entries',
      {
        entryDate: '2026-11-01',
        description: 'قيد غير متوازن',
        branchId: ctx.w2branch,
        lines: [
          { accountId: 'acc-1101', debit: 10000 },
          { accountId: 'acc-3101', credit: 9000 },
        ],
      },
      ctx.w4token,
    );
    expectError(
      res,
      400,
      'UNBALANCED_ENTRY',
      'lines',
      'The entry is not balanced: total debit 10000.00 != total credit 9000.00',
    );
    // nothing saved (no number used: W4-8 gets JE-2026-000011)
    const list1 = await api().get(
      `/journal-entries?sourceType=MANUAL`,
      ctx.w4token,
    );
    expect(list1.body.data.meta.total).toBe(1);
  });

  it('W4-7 Receipt voucher: 300 from صيدلية الشفاء into acc-1101, branch Maadi, 2026-11-30 -> 201 RV-2026-000001 DRAFT, journalEntry null', async () => {
    const res = await api().post(
      '/receipt-vouchers',
      {
        voucherDate: '2026-11-30',
        branchId: ctx.w2branch,
        cashAccountId: 'acc-1101',
        partyType: 'CUSTOMER',
        customerId: ctx.w3customer,
        amount: 300,
      },
      ctx.w4token,
    );
    expectStatus(res, 201);
    const v = res.body.data;
    expect([v.code, v.status, v.journalEntry]).toEqual([
      'RV-2026-000001',
      'DRAFT',
      null,
    ]);
    ctx.w4rv = id(v.id);
  });

  it('W4-8 Post it -> 201 POSTED, journalEntry JE-2026-000011 (1101 Dr 300 / 1103 Cr 300, customerId = الشفاء); الشفاء 79.76', async () => {
    const res = await api().post(
      `/receipt-vouchers/${ctx.w4rv}/post`,
      undefined,
      ctx.w4token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    expect(res.body.data.journalEntry.code).toBe('JE-2026-000011');
    const [entry] = await entriesOf(api(), 'RV-2026-000001', ctx.w4token);
    expect(entry.code).toBe('JE-2026-000011');
    expect(entryLines(entry)).toEqual(['1101 Dr 300', '1103 Cr 300']);
    expect(entry.lines[1].customerId).toBe(ctx.w3customer);
    expect(await balanceOf(`/customer/${ctx.w3customer}`)).toBe('79.76');
  });

  it('W4-9 Payment voucher: 1,039 to النيل from acc-1101 -> 201 PV-2026-000001 DRAFT', async () => {
    const res = await api().post(
      '/payment-vouchers',
      {
        voucherDate: '2026-11-30',
        branchId: ctx.w2branch,
        cashAccountId: 'acc-1101',
        partyType: 'SUPPLIER',
        supplierId: ctx.w2supplier,
        amount: 1039,
      },
      ctx.w4token,
    );
    expectStatus(res, 201);
    expect([res.body.data.code, res.body.data.status]).toEqual([
      'PV-2026-000001',
      'DRAFT',
    ]);
    ctx.w4pvSupplier = id(res.body.data.id);
  });

  it('W4-10 Post it -> 201 POSTED, journalEntry JE-2026-000012 (2101 Dr 1,039, supplierId = النيل / 1101 Cr 1,039); النيل 0.00', async () => {
    const res = await api().post(
      `/payment-vouchers/${ctx.w4pvSupplier}/post`,
      undefined,
      ctx.w4token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    expect(res.body.data.journalEntry.code).toBe('JE-2026-000012');
    const [entry] = await entriesOf(api(), 'PV-2026-000001', ctx.w4token);
    expect(entryLines(entry)).toEqual(['2101 Dr 1039', '1101 Cr 1039']);
    expect(entry.lines[0].supplierId).toBe(ctx.w2supplier);
    expect(await balanceOf(`/supplier/${ctx.w2supplier}`)).toBe('0.00');
  });

  it('W4-11 Payment voucher: 250 for electricity on acc-5201 مصروفات عامة, notes "كهرباء" -> 201 PV-2026-000002 DRAFT', async () => {
    const res = await api().post(
      '/payment-vouchers',
      {
        voucherDate: '2026-11-30',
        branchId: ctx.w2branch,
        cashAccountId: 'acc-1101',
        partyType: 'ACCOUNT',
        accountId: 'acc-5201',
        amount: 250,
        notes: 'كهرباء',
      },
      ctx.w4token,
    );
    expectStatus(res, 201);
    expect([res.body.data.code, res.body.data.status]).toEqual([
      'PV-2026-000002',
      'DRAFT',
    ]);
    ctx.w4pvExpense = id(res.body.data.id);
  });

  it('W4-12 Post it -> 201 POSTED, journalEntry JE-2026-000013 (5201 Dr 250 / 1101 Cr 250, "سند صرف PV-2026-000002 - كهرباء")', async () => {
    const res = await api().post(
      `/payment-vouchers/${ctx.w4pvExpense}/post`,
      undefined,
      ctx.w4token,
    );
    expectStatus(res, 201);
    expect(res.body.data.status).toBe('POSTED');
    expect(res.body.data.journalEntry.code).toBe('JE-2026-000013');
    const [entry] = await entriesOf(api(), 'PV-2026-000002', ctx.w4token);
    expect(entryLines(entry)).toEqual(['5201 Dr 250', '1101 Cr 250']);
    expect(entry.description).toBe('سند صرف PV-2026-000002 - كهرباء');
  });

  it('W4-13 Credit limit 1,000 on صيدلية الشفاء -> 200, creditLimit "1000"', async () => {
    const res = await api().patch(
      `/customer/${ctx.w3customer}`,
      { creditLimit: 1000 },
      ctx.w4token,
    );
    expectStatus(res, 200);
    expect(res.body.data.creditLimit).toBe('1000');
  });

  it('W4-14 A CREDIT sales invoice: Maadi, 5 cartons x 180, discount 5%, tax 14%, 2026-11-30 -> 201 SI-2026-000003 DRAFT, 900 / 45 / 119.70 / netTotal 974.70, remainingAmount 974.70', async () => {
    const res = await api().post(
      '/sales-invoices',
      {
        invoiceDate: '2026-11-30',
        paymentType: 'CREDIT',
        customerId: ctx.w3customer,
        branchId: ctx.w2branch,
        warehouseId: ctx.w2warehouse,
        discountPercent: 5,
        taxPercent: 14,
        lines: [
          {
            productId: ctx.w2brush,
            itemUnitId: ctx.w2carton,
            quantity: 5,
            unitPrice: 180,
          },
        ],
      },
      ctx.w4token,
    );
    expectStatus(res, 201);
    const inv = res.body.data;
    expect([inv.code, inv.status]).toEqual(['SI-2026-000003', 'DRAFT']);
    expect([
      inv.subTotal,
      inv.discountValue,
      inv.taxValue,
      inv.netTotal,
      inv.remainingAmount,
    ]).toEqual(['900', '45', '119.7', '974.7', '974.7']);
    ctx.w4invoice = id(inv.id);
  });

  it('W4-15 Post it -> 400 CREDIT_LIMIT_EXCEEDED, field customerId ("Credit limit exceeded: balance 79.76 + this invoice 974.70 = 1054.46 > limit 1000.00"); still DRAFT, Maadi still 145, no entry', async () => {
    const res = await api().post(
      `/sales-invoices/${ctx.w4invoice}/post`,
      undefined,
      ctx.w4token,
    );
    expectError(
      res,
      400,
      'CREDIT_LIMIT_EXCEEDED',
      'customerId',
      'Credit limit exceeded: balance 79.76 + this invoice 974.70 = 1054.46 > limit 1000.00',
    );
    const inv = await api().get(
      `/sales-invoices/${ctx.w4invoice}`,
      ctx.w4token,
    );
    expect(inv.body.data.status).toBe('DRAFT');
    expect((await maadiBrush()).quantity).toBe('145');
    expect(await entriesOf(api(), 'SI-2026-000003', ctx.w4token)).toEqual([]);
  });

  it('W4-16 Make it 4 cartons (discount and tax stay) -> 200, 720 / 36 / 95.76 / netTotal 779.76', async () => {
    const res = await api().patch(
      `/sales-invoices/${ctx.w4invoice}`,
      {
        lines: [
          {
            productId: ctx.w2brush,
            itemUnitId: ctx.w2carton,
            quantity: 4,
            unitPrice: 180,
          },
        ],
      },
      ctx.w4token,
    );
    expectStatus(res, 200);
    const inv = res.body.data;
    expect([
      inv.subTotal,
      inv.discountValue,
      inv.taxValue,
      inv.netTotal,
    ]).toEqual(['720', '36', '95.76', '779.76']);
  });

  it('W4-17 Post it (79.76 + 779.76 = 859.52 <= 1000) -> 201 POSTED, totalCost 512.73, grossProfit 171.27; Maadi 97 (SALE -48 at 10.6818); entry JE-2026-000014', async () => {
    const res = await api().post(
      `/sales-invoices/${ctx.w4invoice}/post`,
      undefined,
      ctx.w4token,
    );
    expectStatus(res, 201);
    const inv = res.body.data;
    expect(inv.status).toBe('POSTED');
    expect(inv.totalCost).toBe('512.73');
    expect(inv.grossProfit).toBe('171.27');
    const card = await maadiBrush();
    expect(card.quantity).toBe('97');
    const m = lastMovement(card);
    expect([m.type, m.quantity, m.unitCost]).toEqual([
      'SALE',
      '-48',
      '10.6818',
    ]);
    const entries = await entriesOf(api(), 'SI-2026-000003', ctx.w4token);
    expect(entries.map((e) => e.code)).toEqual(['JE-2026-000014']);
  });

  it('W4-18 Change the opening balance of الشفاء -> 400 BAD_REQUEST, field openingBalance ("openingBalance can\'t change after the customer has posted documents")', async () => {
    const res = await api().patch(
      `/customer/${ctx.w3customer}`,
      { openingBalance: 100 },
      ctx.w4token,
    );
    expectError(
      res,
      400,
      'BAD_REQUEST',
      'openingBalance',
      "openingBalance can't change after the customer has posted documents",
    );
  });

  it('W4-19 Statement of صيدلية الشفاء -> 5 lines, closingBalance "859.52"', async () => {
    const res = await api().get(
      `/customer/${ctx.w3customer}/statement`,
      ctx.w4token,
    );
    expectStatus(res, 200);
    expect(list(res.body.data.lines).map(statementRow)).toEqual([
      ['2026-11-27', 'SI-2026-000001', '974.70', '0.00', '974.70'],
      ['2026-11-27', 'SI-2026-000001', '0.00', '400.00', '574.70'], // paid
      ['2026-11-27', 'SR-2026-000001', '0.00', '194.94', '379.76'],
      ['2026-11-30', 'RV-2026-000001', '0.00', '300.00', '79.76'],
      ['2026-11-30', 'SI-2026-000003', '779.76', '0.00', '859.52'],
    ]);
    expect(res.body.data.closingBalance).toBe('859.52');
  });

  it('W4-20 Statement of النيل (what we owe him) -> 5 lines, closingBalance "0.00"', async () => {
    const res = await api().get(
      `/supplier/${ctx.w2supplier}/statement`,
      ctx.w4token,
    );
    expectStatus(res, 200);
    expect(list(res.body.data.lines).map(statementRow)).toEqual([
      ['2026-11-24', 'PI-2026-000001', '0.00', '1539.00', '1539.00'],
      ['2026-11-24', 'PI-2026-000001', '500.00', '0.00', '1039.00'], // paid
      ['2026-11-25', 'PR-2026-000001', '307.80', '0.00', '731.20'],
      ['2026-11-25', 'PR-2026-000001', '0.00', '307.80', '1039.00'], // its reversal
      ['2026-11-30', 'PV-2026-000001', '1039.00', '0.00', '0.00'],
    ]);
    expect(res.body.data.closingBalance).toBe('0.00');
  });

  it('W4-21 Ledger of the cash box acc-1101 -> 6 lines, closingBalance "8911.00"', async () => {
    const res = await api().get('/accounts/acc-1101/ledger', ctx.w4token);
    expectStatus(res, 200);
    expect(list(res.body.data.lines).map(statementRow)).toEqual([
      ['2026-11-01', 'JE-2026-000010', '10000.00', '0.00', '10000.00'], // capital
      ['2026-11-24', 'PI-2026-000001', '0.00', '500.00', '9500.00'], // paid
      ['2026-11-27', 'SI-2026-000001', '400.00', '0.00', '9900.00'], // paid
      ['2026-11-30', 'RV-2026-000001', '300.00', '0.00', '10200.00'],
      ['2026-11-30', 'PV-2026-000001', '0.00', '1039.00', '9161.00'],
      ['2026-11-30', 'PV-2026-000002', '0.00', '250.00', '8911.00'], // electricity
    ]);
    expect(res.body.data.closingBalance).toBe('8911.00');
  });

  it('W4-22 Trial balance -> 13 accounts, totals balanceDebit "12730.52" = balanceCredit "12730.52", balanced true', async () => {
    const res = await api().get('/accounts/trial-balance', ctx.w4token);
    expectStatus(res, 200);
    const d = res.body.data;
    expect(list(d.accounts)).toHaveLength(13);
    expect(trialRows(d)).toEqual({
      '1101': ['8911.00', '0.00'], // الخزنة الرئيسية
      '1103': ['859.52', '0.00'], // العملاء
      '1104': ['1292.50', '0.00'], // المخزون
      '1105': ['189.00', '0.00'], // ضريبة المشتريات
      '2101': ['0.00', '0.00'], // الموردين
      '2102': ['0.00', '191.52'], // ضريبة المبيعات
      '3101': ['0.00', '10000.00'], // رأس المال
      '3102': ['0.00', '1000.00'], // أرصدة افتتاحية
      '4101': ['0.00', '1539.00'], // المبيعات
      '4102': ['171.00', '0.00'], // مردودات المبيعات
      '5101': ['1025.46', '0.00'], // تكلفة البضاعة المباعة
      '5102': ['32.04', '0.00'], // فروق وتسويات المخزون
      '5201': ['250.00', '0.00'], // مصروفات عامة
    });
    expect(d.totals.balanceDebit).toBe('12730.52');
    expect(d.totals.balanceCredit).toBe('12730.52');
    expect(d.balanced).toBe(true);
  });

  it('W4-23 Item card brush + Maadi -> 10 movements (the 9 of W3-21 + SALE -48 of SI-2026-000003), quantity 97, avgCost 10.6818', async () => {
    const res = await api().get(
      `/stock-movements/item-card?productId=${ctx.w2brush}&warehouseId=${ctx.w2warehouse}`,
      ctx.w4token,
    );
    expectStatus(res, 200);
    const card = res.body.data;
    const movements = list(card.movements);
    expect(movements).toHaveLength(10);
    const m = movements[9];
    expect([m.type, m.quantity, m.sourceCode]).toEqual([
      'SALE',
      '-48',
      'SI-2026-000003',
    ]);
    expect([card.quantity, card.avgCost]).toEqual(['97', '10.6818']);
  });

  it('W4-24 Integrity check -> ok true, the 5 checks ok (DOCUMENTS_HAVE_ENTRIES: 10 documents); INVENTORY_VALUE Maadi ledger 1036.14 vs stock 1036.13 ("0.01" rounding), Nasr City 256.36 = 256.36, total 1292.50 = 1292.50, difference "0.00"', async () => {
    const res = await api().get('/accounts/integrity', ctx.w4token);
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
    expect(checks[2].details.documents).toBe(10);
    const inv = checks[4].details;
    const row = (w: string) =>
      list(inv.warehouses).find(
        (r) => r.warehouseId === (w as unknown as Json),
      );
    const maadi = row(ctx.w2warehouse);
    expect([maadi?.ledger, maadi?.stockValue, maadi?.difference]).toEqual([
      '1036.14',
      '1036.13',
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
    ]).toEqual(['1292.50', '1292.50', '0.00']);
  });
}
