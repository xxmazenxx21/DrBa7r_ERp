import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { DEFAULT_ROLES, P, PERMISSIONS } from './permissions';

// Unit tests for the permission list (no DB).
describe('permissions', () => {
  const keys = Object.values(P) as string[];

  it('has 62 unique keys', () => {
    expect(keys).toHaveLength(62);
    expect(new Set(keys).size).toBe(62);
  });

  it('every key has a group and an Arabic label, exactly once in PERMISSIONS', () => {
    expect(PERMISSIONS).toHaveLength(62);
    expect(new Set(PERMISSIONS.map((p) => p.key)).size).toBe(62);
    for (const key of keys) {
      const info = PERMISSIONS.find((p) => p.key === key);
      expect(info).toBeDefined();
      expect(info!.group.trim()).not.toBe('');
      expect(info!.label.trim()).not.toBe('');
      expect(info!.label).toMatch(/[؀-ۿ]/); // Arabic text
    }
  });

  it('has 8 groups with 11 / 2 / 10 / 10 / 7 / 15 / 5 / 2 keys', () => {
    const counts = new Map<string, number>();
    for (const p of PERMISSIONS)
      counts.set(p.group, (counts.get(p.group) ?? 0) + 1);
    expect([...counts.values()]).toEqual([11, 2, 10, 10, 7, 15, 5, 2]);
  });

  it('every permission of DEFAULT_ROLES exists in P, without repeats', () => {
    for (const role of DEFAULT_ROLES) {
      expect(new Set(role.permissions).size).toBe(role.permissions.length);
      for (const perm of role.permissions) expect(keys).toContain(perm);
    }
  });

  it('has the 6 default roles with 60 / 33 / 9 / 8 / 6 permissions', () => {
    const count = Object.fromEntries(
      DEFAULT_ROLES.map((r) => [r.id, r.permissions.length]),
    );
    expect(count).toEqual({
      'role-superadmin': 0,
      'role-admin': 60,
      'role-accountant': 33,
      'role-sales': 9,
      'role-storekeeper': 8,
      'role-viewer': 6,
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

  it('the week5_setup migration INSERTs exactly DEFAULT_ROLES', () => {
    const dir = join(__dirname, '../../../prisma/migrations');
    const folder = readdirSync(dir).find((f) => f.endsWith('_week5_setup'));
    expect(folder).toBeDefined();
    const sql = readFileSync(join(dir, folder!, 'migration.sql'), 'utf8');
    const rows = [
      ...sql.matchAll(
        /\('(role-[a-z]+)', '([^']*)', (true|false), ARRAY\[([^\]]*)\]::TEXT\[\]/g,
      ),
    ].map((m) => ({
      id: m[1],
      name: m[2],
      isSuperAdmin: m[3] === 'true',
      permissions: [...m[4].matchAll(/'([^']+)'/g)].map((x) => x[1]),
    }));
    expect(rows).toEqual(
      DEFAULT_ROLES.map((r) => ({
        id: r.id,
        name: r.name,
        isSuperAdmin: r.isSuperAdmin,
        permissions: r.permissions,
      })),
    );
  });
});
