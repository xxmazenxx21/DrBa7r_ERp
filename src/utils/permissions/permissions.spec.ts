import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { DEFAULT_ROLES, P, PERMISSIONS } from './permissions';

// Unit tests for the permission list (no DB).
describe('permissions', () => {
  const keys = Object.values(P) as string[];

  it('has 102 unique keys (62 of Week 5 + 6 of Week 6 + 11 of Week 7 + 13 of Week 8 + 4 of Week 10 + 6 of Week 11)', () => {
    expect(keys).toHaveLength(102); // 79 before Week 8 Task 1, 92 before Week 10 Task 1, 96 before Week 11 Prompt 1
    expect(new Set(keys).size).toBe(102); // 79 before Week 8 Task 1, 92 before Week 10 Task 1, 96 before Week 11 Prompt 1
  });

  it('has the 6 Week 11 keys in the group الموارد البشرية with their Arabic labels', () => {
    const hr = PERMISSIONS.filter((p) => p.group === 'الموارد البشرية');
    expect(hr.map((p) => [p.key, p.label])).toEqual([
      ['attendance.view', 'عرض الحضور'],
      ['attendance.manage', 'تسجيل الحضور والجزاءات'],
      ['payroll.view', 'عرض الرواتب'],
      ['payroll.create', 'إعداد الرواتب'],
      ['payroll.post', 'صرف الرواتب'],
      ['payroll.cancel', 'إلغاء الرواتب'],
    ]);
  });

  it('has the 4 Week 10 keys in the group المشتريات with their Arabic labels', () => {
    expect(
      PERMISSIONS.filter((p) => p.key.startsWith('purchase-costs.')).map(
        (p) => [p.key, p.group, p.label],
      ),
    ).toEqual([
      ['purchase-costs.view', 'المشتريات', 'عرض مصاريف الشراء'],
      ['purchase-costs.create', 'المشتريات', 'إنشاء مصاريف الشراء'],
      ['purchase-costs.post', 'المشتريات', 'ترحيل مصاريف الشراء'],
      ['purchase-costs.cancel', 'المشتريات', 'إلغاء مصاريف الشراء'],
    ]);
  });

  it('has the 13 Week 8 keys with their group and Arabic label', () => {
    const info = (prefix: string) =>
      PERMISSIONS.filter((p) => p.key.startsWith(prefix)).map((p) => [
        p.key,
        p.group,
        p.label,
      ]);
    expect(info('cash-transfers.')).toEqual([
      ['cash-transfers.view', 'الحسابات', 'عرض تحويلات النقدية'],
      ['cash-transfers.create', 'الحسابات', 'إنشاء تحويلات النقدية'],
      ['cash-transfers.post', 'الحسابات', 'ترحيل تحويلات النقدية'],
      ['cash-transfers.cancel', 'الحسابات', 'إلغاء تحويلات النقدية'],
    ]);
    expect(info('scrap-notes.')).toEqual([
      ['scrap-notes.view', 'المخزن', 'عرض أذون الهالك'],
      ['scrap-notes.create', 'المخزن', 'إنشاء أذون الهالك'],
      ['scrap-notes.post', 'المخزن', 'ترحيل أذون الهالك'],
      ['scrap-notes.cancel', 'المخزن', 'إلغاء أذون الهالك'],
    ]);
    expect(info('maintenance.')).toEqual([
      ['maintenance.view', 'الصيانة', 'عرض أوامر الصيانة'],
      ['maintenance.create', 'الصيانة', 'إنشاء أوامر الصيانة'],
      ['maintenance.deliver', 'الصيانة', 'تسليم أوامر الصيانة'],
      ['maintenance.cancel', 'الصيانة', 'إلغاء أوامر الصيانة'],
    ]);
    expect(info('reports.service')).toEqual([
      ['reports.service', 'التقارير', 'تقارير الهالك والصيانة'],
    ]);
  });

  it('has the 11 Week 7 keys in the group الأسطول with their Arabic labels', () => {
    const fleet = PERMISSIONS.filter((p) => p.group === 'الأسطول');
    expect(fleet.map((p) => [p.key, p.label])).toEqual([
      ['vehicles.view', 'عرض العربيات'],
      ['vehicles.manage', 'إدارة العربيات ومستنداتها'],
      ['vehicle-expenses.view', 'عرض مصروفات العربيات'],
      ['vehicle-expenses.create', 'إنشاء مصروفات العربيات'],
      ['vehicle-expenses.post', 'ترحيل مصروفات العربيات'],
      ['vehicle-expenses.cancel', 'إلغاء مصروفات العربيات'],
      ['vehicle-days.view', 'عرض يوميات العربيات'],
      ['vehicle-days.create', 'إنشاء يوميات العربيات'],
      ['vehicle-days.post', 'قفل يوميات العربيات (الترحيل والتسوية)'],
      ['vehicle-days.cancel', 'إلغاء يوميات العربيات'],
      ['reports.fleet', 'تقارير الأسطول'],
    ]);
  });

  it('has the 6 Week 6 keys with their group and Arabic label', () => {
    const info = (key: string) => {
      const p = PERMISSIONS.find((x) => x.key === key)!;
      return [p.group, p.label];
    };
    expect(info(P.REPORTS_DAILY)).toEqual([
      'التقارير',
      'التقرير اليومي (وأرصدة الفلوس في الـ Dashboard)',
    ]);
    expect(info(P.REPORTS_SALES)).toEqual([
      'التقارير',
      'تقارير المبيعات والأرباح',
    ]);
    expect(info(P.REPORTS_PURCHASES)).toEqual(['التقارير', 'تقارير المشتريات']);
    expect(info(P.REPORTS_STOCK)).toEqual(['التقارير', 'تقارير المخزن']);
    expect(info(P.DASHBOARD_VIEW)).toEqual(['التقارير', 'لوحة المؤشرات']);
    expect(info(P.BACKUP_MANAGE)).toEqual(['الإدارة', 'النسخ الاحتياطي']);
    // an old key keeps its group and label
    expect(info(P.REPORTS_ACCOUNTS)).toEqual([
      'الحسابات',
      'التقارير المحاسبية (كشوف الحساب وميزان المراجعة)',
    ]);
  });

  it('every key has a group and an Arabic label, exactly once in PERMISSIONS', () => {
    expect(PERMISSIONS).toHaveLength(102); // 79 before Week 8 Task 1, 92 before Week 10 Task 1, 96 before Week 11 Prompt 1
    expect(new Set(PERMISSIONS.map((p) => p.key)).size).toBe(102); // 79 before Week 8 Task 1, 92 before Week 10 Task 1, 96 before Week 11 Prompt 1
    for (const key of keys) {
      const info = PERMISSIONS.find((p) => p.key === key);
      expect(info).toBeDefined();
      expect(info!.group.trim()).not.toBe('');
      expect(info!.label.trim()).not.toBe('');
      expect(info!.label).toMatch(/[؀-ۿ]/); // Arabic text
    }
  });

  it('has 12 groups in display order with 11 / 6 / 14 / 10 / 7 / 19 / 6 / 11 / 4 / 6 / 6 / 2 keys (10 groups before Week 8 Task 1, 11 before Week 11 Prompt 1; المشتريات 10 before Week 10 Task 1)', () => {
    const counts = new Map<string, number>();
    for (const p of PERMISSIONS)
      counts.set(p.group, (counts.get(p.group) ?? 0) + 1);
    expect([...counts.keys()]).toEqual([
      'البيانات الأساسية',
      'المخزن',
      'المشتريات',
      'المبيعات',
      'حركة المخزن',
      'الحسابات',
      'التقارير', // Week 6: right after الحسابات
      'الأسطول', // Week 7: right after التقارير
      'الصيانة', // Week 8: right after الأسطول
      'الموارد البشرية', // Week 11: right after الصيانة
      'الإدارة',
      'خاصة',
    ]);
    // 11, 2, 10, 10, 7, 15, 5, 11, 6, 2 before Week 8 Task 1;
    // 11, 6, 10, 10, 7, 19, 6, 11, 4, 6, 2 before Week 10 Task 1;
    // 11, 6, 14, 10, 7, 19, 6, 11, 4, 6, 2 before Week 11 Prompt 1
    expect([...counts.values()]).toEqual([
      11, 6, 14, 10, 7, 19, 6, 11, 4, 6, 6, 2,
    ]);
  });

  it('every permission of DEFAULT_ROLES exists in P, without repeats', () => {
    for (const role of DEFAULT_ROLES) {
      expect(new Set(role.permissions).size).toBe(role.permissions.length);
      for (const perm of role.permissions) expect(keys).toContain(perm);
    }
  });

  it('has the 6 default roles with 100 / 68 / 14 / 15 / 11 permissions (77 / 48 / 11 / 12 / 8 before Week 8 Task 1, 90 / 59 / 14 / 15 / 11 before Week 10 Task 1, 94 / 63 / 14 / 15 / 11 before Week 11 Prompt 1)', () => {
    const count = Object.fromEntries(
      DEFAULT_ROLES.map((r) => [r.id, r.permissions.length]),
    );
    expect(count).toEqual({
      'role-superadmin': 0,
      'role-admin': 100, // 77 before Week 8 Task 1, 90 before Week 10 Task 1, 94 before Week 11 Prompt 1
      'role-accountant': 68, // 48 before Week 8 Task 1, 59 before Week 10 Task 1, 63 before Week 11 Prompt 1
      'role-sales': 14, // 11 before Week 8 Task 1
      'role-storekeeper': 15, // 12 before Week 8 Task 1
      'role-viewer': 11, // 8 before Week 8 Task 1
    });
    expect(new Set(DEFAULT_ROLES.map((r) => r.name)).size).toBe(6);
    expect(
      DEFAULT_ROLES.filter((r) => r.isSuperAdmin).map((r) => r.id),
    ).toEqual(['role-superadmin']);
  });

  it('admin = every key except users.manage and roles.manage', () => {
    const admin = DEFAULT_ROLES.find((r) => r.id === 'role-admin')!;
    expect([...admin.permissions].sort()).toEqual(
      keys.filter((k) => k !== P.USERS_MANAGE && k !== P.ROLES_MANAGE).sort(),
    );
  });

  it('week5_setup + week6_permissions + week7_fleet + week8_service + week10_landed_cost + week11_hr give exactly DEFAULT_ROLES', () => {
    const dir = join(__dirname, '../../../prisma/migrations');
    const read = (suffix: string) => {
      const folder = readdirSync(dir).find((f) => f.endsWith(suffix));
      expect(folder).toBeDefined();
      return readFileSync(join(dir, folder!, 'migration.sql'), 'utf8');
    };

    // week5_setup: the INSERT of the 6 roles
    const rows = [
      ...read('_week5_setup').matchAll(
        /\('(role-[a-z]+)', '([^']*)', (true|false), ARRAY\[([^\]]*)\]::TEXT\[\]/g,
      ),
    ].map((m) => ({
      id: m[1],
      name: m[2],
      isSuperAdmin: m[3] === 'true',
      permissions: [...m[4].matchAll(/'([^']+)'/g)].map((x) => x[1]),
    }));
    expect(rows.map((r) => r.id)).toEqual(DEFAULT_ROLES.map((r) => r.id));

    // week6_permissions, week7_fleet, week8_service, week10_landed_cost then week11_hr: array_append(permissions, '<key>')
    // WHERE id IN (...) AND NOT ('<key>' = ANY(permissions)), applied in order
    // like the database does
    const appendsOf = (suffix: string) => [
      ...read(suffix).matchAll(
        /array_append\(permissions, '([^']+)'\)\s+WHERE id IN \(([^)]*)\) AND NOT \('([^']+)' = ANY\(permissions\)\)/g,
      ),
    ];
    const week6 = appendsOf('_week6_permissions');
    const week7 = appendsOf('_week7_fleet');
    const week8 = appendsOf('_week8_service');
    const week10 = appendsOf('_week10_landed_cost');
    const week11 = appendsOf('_week11_hr');
    expect(week6).toHaveLength(6);
    expect(week7).toHaveLength(11);
    expect(week8).toHaveLength(13);
    expect(week10).toHaveLength(4);
    expect(week11).toHaveLength(6);
    const appends = [...week6, ...week7, ...week8, ...week10, ...week11];
    for (const [, key, ids, sameKey] of appends) {
      expect(sameKey).toBe(key);
      for (const [, id] of ids.matchAll(/'([^']+)'/g)) {
        const row = rows.find((r) => r.id === id)!;
        expect(row).toBeDefined();
        if (!row.permissions.includes(key)) row.permissions.push(key);
      }
    }
    expect(week6.map((m) => m[1]).sort()).toEqual(
      [
        P.REPORTS_DAILY,
        P.REPORTS_SALES,
        P.REPORTS_PURCHASES,
        P.REPORTS_STOCK,
        P.DASHBOARD_VIEW,
        P.BACKUP_MANAGE,
      ].sort(),
    );
    expect(week7.map((m) => m[1])).toEqual([
      P.VEHICLES_VIEW,
      P.VEHICLES_MANAGE,
      P.VEHICLE_EXPENSES_VIEW,
      P.VEHICLE_EXPENSES_CREATE,
      P.VEHICLE_EXPENSES_POST,
      P.VEHICLE_EXPENSES_CANCEL,
      P.VEHICLE_DAYS_VIEW,
      P.VEHICLE_DAYS_CREATE,
      P.VEHICLE_DAYS_POST,
      P.VEHICLE_DAYS_CANCEL,
      P.REPORTS_FLEET,
    ]);
    expect(week8.map((m) => m[1])).toEqual([
      P.CASH_TRANSFERS_VIEW,
      P.CASH_TRANSFERS_CREATE,
      P.CASH_TRANSFERS_POST,
      P.CASH_TRANSFERS_CANCEL,
      P.SCRAP_NOTES_VIEW,
      P.SCRAP_NOTES_CREATE,
      P.SCRAP_NOTES_POST,
      P.SCRAP_NOTES_CANCEL,
      P.MAINTENANCE_VIEW,
      P.MAINTENANCE_CREATE,
      P.MAINTENANCE_DELIVER,
      P.MAINTENANCE_CANCEL,
      P.REPORTS_SERVICE,
    ]);
    expect(week10.map((m) => [m[1], m[2]])).toEqual(
      [
        P.PURCHASE_COSTS_VIEW,
        P.PURCHASE_COSTS_CREATE,
        P.PURCHASE_COSTS_POST,
        P.PURCHASE_COSTS_CANCEL,
      ].map((key) => [key, "'role-admin', 'role-accountant'"]),
    );

    const both = "'role-admin', 'role-accountant'";
    expect(week11.map((m) => [m[1], m[2]])).toEqual([
      [P.ATTENDANCE_VIEW, both],
      [P.ATTENDANCE_MANAGE, "'role-admin'"],
      [P.PAYROLL_VIEW, both],
      [P.PAYROLL_CREATE, both],
      [P.PAYROLL_POST, both],
      [P.PAYROLL_CANCEL, both],
    ]);

    // role-admin is built from PERMISSIONS (display order), so it is compared
    // as a set; the other roles store exactly the order of DEFAULT_ROLES
    for (const role of DEFAULT_ROLES) {
      const row = rows.find((r) => r.id === role.id)!;
      expect({ ...row, permissions: [...row.permissions].sort() }).toEqual({
        id: role.id,
        name: role.name,
        isSuperAdmin: role.isSuperAdmin,
        permissions: [...role.permissions].sort(),
      });
      if (role.id !== 'role-admin')
        expect(row.permissions).toEqual(role.permissions);
    }
  });
});
