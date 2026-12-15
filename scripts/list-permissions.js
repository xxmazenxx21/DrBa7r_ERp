// Writes doc/week5/permissions.txt: EVERY endpoint (method, path, who may call
// it), read from the decorators of the COMPILED controllers, so the table is
// always the code's truth. Run after a build:
//   npm run build && node scripts/list-permissions.js
// (No database needed: the controllers are only loaded, never started.)
require('reflect-metadata');
const fs = require('fs');
const path = require('path');
const { RequestMethod } = require('@nestjs/common');
const { PATH_METADATA, METHOD_METADATA } = require('@nestjs/common/constants');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist', 'src');
const out = path.join(root, 'doc', 'week5', 'permissions.txt');

const { PERMISSIONS_KEY, PERMISSIONS_ANY_KEY, ANY_USER_KEY } = require(
  path.join(dist, 'decorators', 'permissions.decorator.js'),
);
const { IS_PUBLIC_KEY } = require(
  path.join(dist, 'decorators', 'public.decorator.js'),
);
const { DEFAULT_ROLES } = require(
  path.join(dist, 'utils', 'permissions', 'permissions.js'),
);

// The order of the table in "Week 5 Tasks.pdf" (Task 2 c); controllers that are
// not listed (later tasks) come after, by file name.
const ORDER = [
  'app',
  'auth',
  'branch',
  'inventory',
  'categories',
  'item-unit',
  'currency',
  'products',
  'product-image', // Week 8 Task 1 (/products/:id/image)
  'product-units',
  'product-inventory',
  'stock-movements',
  'customer',
  'supplier',
  'employees',
  'users',
  'roles',
  'permissions',
  'purchase-quotations',
  'sales-quotations',
  'purchase-invoices',
  'sales-invoices',
  'purchase-returns',
  'sales-returns',
  'stock-transfers',
  'journal-entries',
  'receipt-vouchers',
  'payment-vouchers',
  'stock-counts',
  'accounts',
  'audit', // Week 5 Task 6
  'settings', // Week 5 Task 7
  'import', // Week 5 Task 9
  'reports', // Week 6
  'dashboard', // Week 6 Task 7
  'system', // Week 6 Task 8 (GET /health, /system/*)
  'vehicles', // Week 7 Task 1
  'vehicle-documents', // Week 7 Task 1
  'vehicle-expenses', // Week 7 Task 2
  'vehicle-days', // Week 7 Task 3
  'cash-transfers', // Week 8 Task 1
  'scrap-notes', // Week 8 Task 2
  'maintenance-orders', // Week 8 Task 3
  'purchase-costs', // Week 10
  'attendance', // Week 11 Prompt 1
  'employee-adjustments', // Week 11 Prompt 1
  'employee-advances', // Week 11 Prompt 1
  'payrolls', // Week 11 Prompt 2
];

function controllerFiles(dir) {
  return fs.readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) return controllerFiles(p);
    return name.endsWith('.controller.js') ? [p] : [];
  });
}

const rank = (file) => {
  const i = ORDER.indexOf(path.basename(file, '.controller.js'));
  return i === -1 ? ORDER.length : i;
};
const files = controllerFiles(dist).sort(
  (a, b) =>
    rank(a) - rank(b) || path.basename(a).localeCompare(path.basename(b)),
);

const joinPath = (...parts) =>
  '/' +
  parts
    .flatMap((p) => (Array.isArray(p) ? p[0] : (p ?? '')).split('/'))
    .filter(Boolean)
    .join('/');

// The 5 default roles that are not the system administrator (it passes everything).
const ROLE_LETTERS = [
  ['A', 'role-admin'],
  ['C', 'role-accountant'],
  ['S', 'role-sales'],
  ['K', 'role-storekeeper'],
  ['V', 'role-viewer'],
].map(([letter, id]) => [
  letter,
  new Set(DEFAULT_ROLES.find((r) => r.id === id).permissions),
]);

function access(handler) {
  const all = Reflect.getMetadata(PERMISSIONS_KEY, handler);
  const any = Reflect.getMetadata(PERMISSIONS_ANY_KEY, handler);
  if (Reflect.getMetadata(IS_PUBLIC_KEY, handler))
    return { text: 'Public', passes: () => true };
  if (Reflect.getMetadata(ANY_USER_KEY, handler))
    return { text: 'AnyUser', passes: () => true };
  if (all)
    return {
      text: all.join(' + '),
      passes: (set) => all.every((k) => set.has(k)),
    };
  if (any)
    return {
      text: 'any of: ' + any.join(' | '),
      passes: (set) => any.some((k) => set.has(k)),
    };
  return {
    text: 'NONE (403 for all but the system admin)',
    passes: () => false,
  };
}

const sections = [];
const counts = { Permissions: 0, PermissionsAny: 0, AnyUser: 0, Public: 0 };
let total = 0;

for (const file of files) {
  const exported = require(file);
  for (const cls of Object.values(exported)) {
    if (typeof cls !== 'function') continue;
    const base = Reflect.getMetadata(PATH_METADATA, cls);
    if (base === undefined) continue;
    const rows = [];
    for (const key of Object.getOwnPropertyNames(cls.prototype)) {
      if (key === 'constructor') continue;
      const handler = cls.prototype[key];
      if (typeof handler !== 'function') continue;
      const method = Reflect.getMetadata(METHOD_METADATA, handler);
      const sub = Reflect.getMetadata(PATH_METADATA, handler);
      if (method === undefined || sub === undefined) continue;
      const a = access(handler);
      if (Reflect.getMetadata(IS_PUBLIC_KEY, handler)) counts.Public++;
      else if (Reflect.getMetadata(ANY_USER_KEY, handler)) counts.AnyUser++;
      else if (Reflect.getMetadata(PERMISSIONS_KEY, handler))
        counts.Permissions++;
      else if (Reflect.getMetadata(PERMISSIONS_ANY_KEY, handler))
        counts.PermissionsAny++;
      const who = ROLE_LETTERS.map(([letter, set]) =>
        a.passes(set) ? letter : '.',
      ).join(' ');
      rows.push([RequestMethod[method], joinPath(base, sub), a.text, who]);
      total++;
    }
    sections.push({ name: cls.name, file: path.relative(dist, file), rows });
  }
}

const w0 = Math.max(
  ...sections.flatMap((s) => s.rows.map((r) => r[0].length)),
  'Method'.length,
);
const w1 = Math.max(...sections.flatMap((s) => s.rows.map((r) => r[1].length)));
const w2 = Math.max(
  ...sections.flatMap((s) => s.rows.map((r) => r[2].length)),
  'Access'.length,
);
const line = (r) =>
  `  ${r[0].padEnd(w0)}  ${r[1].padEnd(w1)}  ${r[2].padEnd(w2)}  ${r[3]}`.trimEnd();

const text = [
  'ERP API - Week 5: who may call every endpoint (permissions.txt)',
  '================================================================',
  '',
  'GENERATED from the code by `node scripts/list-permissions.js` (after',
  '`npm run build`): the decorators on every controller method. Do not edit by',
  'hand; run the script again after a change.',
  '',
  'Access column (exactly ONE per handler, Week 5 rule 1):',
  '  a.b + c.d          @Permissions(...): the role needs ALL the keys listed',
  '  any of: a.b | c.d  @PermissionsAny(...): the role needs AT LEAST ONE of them',
  '  AnyUser            @AnyUser(): any logged-in user (dropdowns, GET /auth/me)',
  '  Public             @Public(): no token at all (the two logins + GET /health)',
  'The system administrator (role-superadmin, isSuperAdmin) passes EVERY row.',
  'No / bad / expired token, or a deleted user -> 401 UNAUTHORIZED.',
  'Refused -> 403 { "statusCode": 403, "message": "You do not have permission to do this",',
  '                 "error": "Forbidden", "code": "FORBIDDEN", "field": null }',
  '',
  'Last column = which DEFAULT role passes (a role edited later on the roles screen',
  'may differ): A = role-admin (مدير), C = role-accountant (محاسب),',
  'S = role-sales (بياع), K = role-storekeeper (أمين مخزن), V = role-viewer (عرض فقط).',
  '',
  `Endpoints: ${total} (@Permissions ${counts.Permissions}, @PermissionsAny ${counts.PermissionsAny}, @AnyUser ${counts.AnyUser}, @Public ${counts.Public})`,
  '',
  ...sections.flatMap((s) => [
    `${s.name}   (src/${s.file.replace(/\.js$/, '.ts')})`,
    line(['Method', 'Path', 'Access', 'A C S K V']),
    ...s.rows.map(line),
    '',
  ]),
].join('\n');

fs.writeFileSync(out, text);
console.log(`wrote ${path.relative(root, out)}: ${total} endpoints`, counts);
