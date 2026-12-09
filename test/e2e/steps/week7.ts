/**
 * requests.http "WEEK 7 - THE BIG TEST" (W7-0 ...), step by step, right
 * after Week 6 on the same data: the fleet (الأسطول). "Today" is the fixed
 * clock 2026-12-07 (test/e2e/env.ts), the day of the story.
 * Tokens: w7token (admin, مدير النظام), ctx.w6sara (sara, بياع, Nasr City:
 * vehicles.view since Week 7 Task 1, no vehicles.manage).
 * The steps are added task by task (Task 1: W7-0 ... W7-4).
 */
import { expectError, expectStatus, id, Json, list } from '../app';
import { api, ctx } from '../context';

const PLATE = 'ن ص ر 1234';

export function week7(): void {
  it('W7-0 Login as admin -> 201, data.access_token (@w7token), user.role.isSuperAdmin true, 79 permissions', async () => {
    const res = await api().post('/auth/login', {
      username: 'admin',
      password: 'admin123',
    });
    expectStatus(res, 201);
    const user = res.body.data.user;
    expect(user.role.isSuperAdmin).toBe(true);
    expect(list(user.permissions)).toHaveLength(79);
    ctx.w7token = id(res.body.data.access_token);
  });

  it('W7-1 The driver سعيد محمود (سائق) in Maadi, licence DL-778899 until 2026-12-31 -> 201, code EMP-..., drivingLicenseExpiry 2026-12-31 (@w7driver)', async () => {
    const res = await api().post(
      `/employees/branch/${ctx.w2branch}`,
      {
        fullName: 'سعيد محمود',
        jobTitle: 'سائق',
        drivingLicenseNumber: 'DL-778899',
        drivingLicenseExpiry: '2026-12-31',
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    const d = res.body.data;
    expect(d.code).toMatch(/^EMP-\d{6}$/);
    expect([d.fullName, d.branchId, d.drivingLicenseNumber]).toEqual([
      'سعيد محمود',
      ctx.w2branch,
      'DL-778899',
    ]);
    expect(d.drivingLicenseExpiry).toBe('2026-12-31T00:00:00.000Z');
    ctx.w7driver = id(d.id);
  });

  it(`W7-2 The van "${PLATE}" (ربع نقل, Hyundai 2022, 1500 kg, Maadi, driver سعيد, odometer 50000) -> 201, VEH-..., ACTIVE; warehouse "عربية ${PLATE}" in Maadi; custody 110601 "عهدة عربية ${PLATE}" under acc-1106, isCash, in GET /accounts/cash (@w7vehicle)`, async () => {
    const res = await api().post(
      '/vehicles',
      {
        plateNumber: PLATE,
        name: 'ربع نقل',
        brand: 'Hyundai',
        year: 2022,
        capacityKg: 1500,
        branchId: ctx.w2branch,
        driverId: ctx.w7driver,
        currentOdometer: 50000,
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    const v = res.body.data;
    expect(v.code).toMatch(/^VEH-\d{6}$/);
    expect([
      v.plateNumber,
      v.name,
      v.status,
      v.currentOdometer,
      v.capacityKg,
      v.branchId,
      v.driverId,
    ]).toEqual([
      PLATE,
      'ربع نقل',
      'ACTIVE',
      50000,
      '1500',
      ctx.w2branch,
      ctx.w7driver,
    ]);
    expect([v.warehouse.name, v.warehouse.branchId]).toEqual([
      `عربية ${PLATE}`,
      ctx.w2branch,
    ]);
    expect([v.custodyAccount.code, v.custodyAccount.name]).toEqual([
      '110601',
      `عهدة عربية ${PLATE}`,
    ]);
    ctx.w7vehicle = id(v.id);
    ctx.w7warehouse = id(v.warehouseId);
    ctx.w7custody = id(v.custodyAccountId);

    // read-only checks: the custody account and the cash list
    const acc = await api().get(`/accounts/${ctx.w7custody}`, ctx.w7token);
    expectStatus(acc, 200);
    expect([
      acc.body.data.parentId,
      acc.body.data.isCash,
      acc.body.data.isGroup,
      acc.body.data.type,
    ]).toEqual(['acc-1106', true, false, 'ASSET']);
    const cash = await api().get('/accounts/cash', ctx.w7token);
    expectStatus(cash, 200);
    expect(list(cash.body.data).map((a) => a.code)).toContain(
      '110601' as unknown as Json,
    );
  });

  it('W7-3a Its licence (VEHICLE_LICENSE RT-55120, expires 2027-06-30) -> 201', async () => {
    const res = await api().post(
      `/vehicles/${ctx.w7vehicle}/documents`,
      {
        type: 'VEHICLE_LICENSE',
        number: 'RT-55120',
        expiryDate: '2027-06-30',
      },
      ctx.w7token,
    );
    expectStatus(res, 201);
    expect([res.body.data.type, res.body.data.expiryDate]).toEqual([
      'VEHICLE_LICENSE',
      '2027-06-30T00:00:00.000Z',
    ]);
  });

  it('W7-3b Its insurance (INSURANCE INS-9031, expires 2026-12-20) -> 201; GET /vehicles/:id -> 2 documents (the insurance first), custodyBalance "0.00", stock []', async () => {
    const res = await api().post(
      `/vehicles/${ctx.w7vehicle}/documents`,
      { type: 'INSURANCE', number: 'INS-9031', expiryDate: '2026-12-20' },
      ctx.w7token,
    );
    expectStatus(res, 201);

    const one = await api().get(`/vehicles/${ctx.w7vehicle}`, ctx.w7token);
    expectStatus(one, 200);
    const v = one.body.data;
    expect(
      list(v.documents).map((d) => [d.type, d.number, d.expiryDate]),
    ).toEqual([
      ['INSURANCE', 'INS-9031', '2026-12-20T00:00:00.000Z'],
      ['VEHICLE_LICENSE', 'RT-55120', '2027-06-30T00:00:00.000Z'],
    ]);
    expect(v.custodyBalance).toBe('0.00');
    expect(list(v.stock)).toEqual([]);
    expect(v.driver.fullName).toBe('سعيد محمود');
  });

  it('W7-4 sara (بياع, Nasr City): GET /vehicles -> 200 []; GET /vehicles/:id -> 404; POST /vehicles -> 403 FORBIDDEN', async () => {
    const all = await api().get('/vehicles', ctx.w6sara);
    expectStatus(all, 200);
    expect(list(all.body.data)).toEqual([]);

    const one = await api().get(`/vehicles/${ctx.w7vehicle}`, ctx.w6sara);
    expectError(one, 404, 'NOT_FOUND');

    const create = await api().post(
      '/vehicles',
      { plateNumber: 'س ا ر 1', name: 'test', branchId: ctx.w3nasrBranch },
      ctx.w6sara,
    );
    expectError(create, 403, 'FORBIDDEN');
  });
}
