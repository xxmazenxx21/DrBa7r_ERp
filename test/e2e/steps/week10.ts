/**
 * requests.http "WEEK 10 - THE BIG TEST" (W10-0 ...), step by step, right
 * after Week 9 (W9-11) on the same data: مصاريف الشراء (landed cost, LC).
 * Shipping, customs, clearance ... paid for a POSTED purchase invoice are
 * spread over its STOCK lines; the share of the goods still in the warehouse
 * raises their average cost (1104), the share of the goods already gone goes
 * to 5101 (doc/week10/00-overview.txt, doc/week10/landed-cost.txt).
 * "Today" is the fixed clock 2026-12-07 (test/e2e/env.ts).
 * Tokens: w10token (admin, مدير النظام).
 * The story: the invoice PI-2026-000002 of W9-7 (ctx.w9pi2: paste 12 x 20,
 * electric brush 2 x 380, Maadi), the products w7paste معجون and
 * w8electric فرشة كهربائية, the cash box acc-1101.
 * The steps are added task by task (Task 1: W10-0; Task 2: W10-1, W10-2;
 * Task 3: W10-3 ... W10-8; Task 4: W10-9 ... W10-11, the end).
 */
import { expectStatus, id, list, text, type Json } from '../app';
import { api, ctx } from '../context';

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
}
