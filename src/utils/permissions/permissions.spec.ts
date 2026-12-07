import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { DEFAULT_ROLES, P, PERMISSIONS } from './permissions';

// Unit tests for the permission list (no DB).
describe('permissions', () => {
  const keys = Object.values(P) as string[];

  it('has 68 unique keys (62 of Week 5 + 6 of Week 6)', () => {
    expect(keys).toHaveLength(68);
    expect(new Set(keys).size).toBe(68);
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
    expect(PERMISSIONS).toHaveLength(68);
    expect(new Set(PERMISSIONS.map((p) => p.key)).size).toBe(68);
    for (const key of keys) {
      const info = PERMISSIONS.find((p) => p.key === key);
      expect(info).toBeDefined();
      expect(info!.group.trim()).not.toBe('');
      expect(info!.label.trim()).not.toBe('');
      expect(info!.label).toMatch(/[؀-ۿ]/); // Arabic text
    }
  });

  it('has 9 groups in display order with 11 / 2 / 10 / 10 / 7 / 15 / 5 / 6 / 2 keys', () => {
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
      'الإدارة',
      'خاصة',
    ]);
    expect([...counts.values()]).toEqual([11, 2, 10, 10, 7, 15, 5, 6, 2]);
  });

  it('every permission of DEFAULT_ROLES exists in P, without repeats', () => {
    for (const role of DEFAULT_ROLES) {
      expect(new Set(role.permissions).size).toBe(role.permissions.length);
      for (const perm of role.permissions) expect(keys).toContain(perm);
    }
  });

  it('has the 6 default roles with 66 / 38 / 10 / 10 / 7 permissions', () => {
    const count = Object.fromEntries(
      DEFAULT_ROLES.map((r) => [r.id, r.permissions.length]),
    );
    expect(count).toEqual({
      'role-superadmin': 0,
      'role-admin': 66,
      'role-accountant': 38,
      'role-sales': 10,
      'role-storekeeper': 10,
      'role-viewer': 7,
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

  it('week5_setup + week6_permissions give exactly DEFAULT_ROLES', () => {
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

    // week6_permissions: array_append(permissions, '<key>') WHERE id IN (...)
    // AND NOT ('<key>' = ANY(permissions)), applied in order like the database does
    const appends = [
      ...read('_week6_permissions').matchAll(
        /array_append\(permissions, '([^']+)'\)\s+WHERE id IN \(([^)]*)\) AND NOT \('([^']+)' = ANY\(permissions\)\)/g,
      ),
    ];
    expect(appends).toHaveLength(6);
    for (const [, key, ids, sameKey] of appends) {
      expect(sameKey).toBe(key);
      for (const [, id] of ids.matchAll(/'([^']+)'/g)) {
        const row = rows.find((r) => r.id === id)!;
        expect(row).toBeDefined();
        if (!row.permissions.includes(key)) row.permissions.push(key);
      }
    }
    expect(appends.map((m) => m[1]).sort()).toEqual(
      [
        P.REPORTS_DAILY,
        P.REPORTS_SALES,
        P.REPORTS_PURCHASES,
        P.REPORTS_STOCK,
        P.DASHBOARD_VIEW,
        P.BACKUP_MANAGE,
      ].sort(),
    );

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
