/**
 * Week 5: THE list of permissions (الصلاحيات) and the 6 default roles.
 *
 * - A permission is a fixed string key in code (62 in Week 5, 68 since Week 6 Task 1). A role
 *   (AppRole table) is a set of keys, edited from the roles screen; there are no per-user
 *   exceptions (decision 3).
 * - Never write a permission string by hand outside this file: always `P.X`.
 * - The migration `week5_setup` INSERTs the Week 5 roles, then `week6_permissions` appends the
 *   6 Week 6 keys (only where missing): together they give exactly `DEFAULT_ROLES`;
 *   `permissions.spec.ts` checks that the SQL and this file agree.
 * - `role-superadmin` has `isSuperAdmin: true` and passes every check, so its `permissions` stay [].
 */
export const P = {
  // البيانات الأساسية (11)
  BRANCHES_MANAGE: 'branches.manage',
  WAREHOUSES_MANAGE: 'warehouses.manage',
  PRODUCTS_VIEW: 'products.view',
  PRODUCTS_MANAGE: 'products.manage',
  CUSTOMERS_VIEW: 'customers.view',
  CUSTOMERS_MANAGE: 'customers.manage',
  SUPPLIERS_VIEW: 'suppliers.view',
  SUPPLIERS_MANAGE: 'suppliers.manage',
  EMPLOYEES_VIEW: 'employees.view',
  EMPLOYEES_MANAGE: 'employees.manage',
  CURRENCIES_MANAGE: 'currencies.manage',

  // المخزن (2)
  STOCK_VIEW: 'stock.view',
  STOCK_ADJUST: 'stock.adjust',

  // المشتريات (10)
  PURCHASE_QUOTATIONS_VIEW: 'purchase-quotations.view',
  PURCHASE_QUOTATIONS_CREATE: 'purchase-quotations.create',
  PURCHASE_INVOICES_VIEW: 'purchase-invoices.view',
  PURCHASE_INVOICES_CREATE: 'purchase-invoices.create',
  PURCHASE_INVOICES_POST: 'purchase-invoices.post',
  PURCHASE_INVOICES_CANCEL: 'purchase-invoices.cancel',
  PURCHASE_RETURNS_VIEW: 'purchase-returns.view',
  PURCHASE_RETURNS_CREATE: 'purchase-returns.create',
  PURCHASE_RETURNS_POST: 'purchase-returns.post',
  PURCHASE_RETURNS_CANCEL: 'purchase-returns.cancel',

  // المبيعات (10)
  SALES_QUOTATIONS_VIEW: 'sales-quotations.view',
  SALES_QUOTATIONS_CREATE: 'sales-quotations.create',
  SALES_INVOICES_VIEW: 'sales-invoices.view',
  SALES_INVOICES_CREATE: 'sales-invoices.create',
  SALES_INVOICES_POST: 'sales-invoices.post',
  SALES_INVOICES_CANCEL: 'sales-invoices.cancel',
  SALES_RETURNS_VIEW: 'sales-returns.view',
  SALES_RETURNS_CREATE: 'sales-returns.create',
  SALES_RETURNS_POST: 'sales-returns.post',
  SALES_RETURNS_CANCEL: 'sales-returns.cancel',

  // حركة المخزن (7)
  STOCK_TRANSFERS_VIEW: 'stock-transfers.view',
  STOCK_TRANSFERS_CREATE: 'stock-transfers.create',
  STOCK_TRANSFERS_POST: 'stock-transfers.post',
  STOCK_TRANSFERS_CANCEL: 'stock-transfers.cancel',
  STOCK_COUNTS_VIEW: 'stock-counts.view',
  STOCK_COUNTS_CREATE: 'stock-counts.create',
  STOCK_COUNTS_POST: 'stock-counts.post',

  // الحسابات (15)
  ACCOUNTS_VIEW: 'accounts.view',
  ACCOUNTS_MANAGE: 'accounts.manage',
  JOURNAL_ENTRIES_VIEW: 'journal-entries.view',
  JOURNAL_ENTRIES_CREATE: 'journal-entries.create',
  JOURNAL_ENTRIES_POST: 'journal-entries.post',
  JOURNAL_ENTRIES_CANCEL: 'journal-entries.cancel',
  RECEIPT_VOUCHERS_VIEW: 'receipt-vouchers.view',
  RECEIPT_VOUCHERS_CREATE: 'receipt-vouchers.create',
  RECEIPT_VOUCHERS_POST: 'receipt-vouchers.post',
  RECEIPT_VOUCHERS_CANCEL: 'receipt-vouchers.cancel',
  PAYMENT_VOUCHERS_VIEW: 'payment-vouchers.view',
  PAYMENT_VOUCHERS_CREATE: 'payment-vouchers.create',
  PAYMENT_VOUCHERS_POST: 'payment-vouchers.post',
  PAYMENT_VOUCHERS_CANCEL: 'payment-vouchers.cancel',
  REPORTS_ACCOUNTS: 'reports.accounts',

  // التقارير (5, Week 6 Task 1)
  REPORTS_DAILY: 'reports.daily',
  REPORTS_SALES: 'reports.sales',
  REPORTS_PURCHASES: 'reports.purchases',
  REPORTS_STOCK: 'reports.stock',
  DASHBOARD_VIEW: 'dashboard.view',

  // الإدارة (6)
  USERS_MANAGE: 'users.manage',
  ROLES_MANAGE: 'roles.manage',
  SETTINGS_MANAGE: 'settings.manage',
  AUDIT_VIEW: 'audit.view',
  IMPORT_RUN: 'import.run',
  BACKUP_MANAGE: 'backup.manage', // Week 6 Task 1

  // خاصة (2)
  COST_VIEW: 'cost.view',
  BRANCHES_ALL: 'branches.all',
} as const;

export type PermissionKey = (typeof P)[keyof typeof P];

export interface PermissionInfo {
  key: PermissionKey;
  group: string; // المجموعة (Arabic, shown as a heading on the roles screen)
  label: string; // الاسم بالعربي
}

const G = {
  MASTER: 'البيانات الأساسية',
  STOCK: 'المخزن',
  PURCHASES: 'المشتريات',
  SALES: 'المبيعات',
  STOCK_MOVES: 'حركة المخزن',
  ACCOUNTS: 'الحسابات',
  REPORTS: 'التقارير', // Week 6 Task 1
  ADMIN: 'الإدارة',
  SPECIAL: 'خاصة',
} as const;

/** The 68 permissions, in display order (GET /permissions groups them in this order). */
export const PERMISSIONS: PermissionInfo[] = [
  { key: P.BRANCHES_MANAGE, group: G.MASTER, label: 'إدارة الفروع' },
  { key: P.WAREHOUSES_MANAGE, group: G.MASTER, label: 'إدارة المخازن' },
  { key: P.PRODUCTS_VIEW, group: G.MASTER, label: 'عرض الأصناف' },
  { key: P.PRODUCTS_MANAGE, group: G.MASTER, label: 'إدارة الأصناف' },
  { key: P.CUSTOMERS_VIEW, group: G.MASTER, label: 'عرض العملاء' },
  { key: P.CUSTOMERS_MANAGE, group: G.MASTER, label: 'إدارة العملاء' },
  { key: P.SUPPLIERS_VIEW, group: G.MASTER, label: 'عرض الموردين' },
  { key: P.SUPPLIERS_MANAGE, group: G.MASTER, label: 'إدارة الموردين' },
  { key: P.EMPLOYEES_VIEW, group: G.MASTER, label: 'عرض الموظفين' },
  { key: P.EMPLOYEES_MANAGE, group: G.MASTER, label: 'إدارة الموظفين' },
  { key: P.CURRENCIES_MANAGE, group: G.MASTER, label: 'إدارة العملات' },

  { key: P.STOCK_VIEW, group: G.STOCK, label: 'عرض أرصدة المخزن وكارت الصنف' },
  { key: P.STOCK_ADJUST, group: G.STOCK, label: 'تعديل رصيد المخزن يدويًا' },

  {
    key: P.PURCHASE_QUOTATIONS_VIEW,
    group: G.PURCHASES,
    label: 'عرض عروض أسعار الشراء',
  },
  {
    key: P.PURCHASE_QUOTATIONS_CREATE,
    group: G.PURCHASES,
    label: 'إنشاء عروض أسعار الشراء',
  },
  {
    key: P.PURCHASE_INVOICES_VIEW,
    group: G.PURCHASES,
    label: 'عرض فواتير الشراء',
  },
  {
    key: P.PURCHASE_INVOICES_CREATE,
    group: G.PURCHASES,
    label: 'إنشاء فواتير الشراء',
  },
  {
    key: P.PURCHASE_INVOICES_POST,
    group: G.PURCHASES,
    label: 'ترحيل فواتير الشراء',
  },
  {
    key: P.PURCHASE_INVOICES_CANCEL,
    group: G.PURCHASES,
    label: 'إلغاء فواتير الشراء',
  },
  {
    key: P.PURCHASE_RETURNS_VIEW,
    group: G.PURCHASES,
    label: 'عرض مرتجعات الشراء',
  },
  {
    key: P.PURCHASE_RETURNS_CREATE,
    group: G.PURCHASES,
    label: 'إنشاء مرتجعات الشراء',
  },
  {
    key: P.PURCHASE_RETURNS_POST,
    group: G.PURCHASES,
    label: 'ترحيل مرتجعات الشراء',
  },
  {
    key: P.PURCHASE_RETURNS_CANCEL,
    group: G.PURCHASES,
    label: 'إلغاء مرتجعات الشراء',
  },

  {
    key: P.SALES_QUOTATIONS_VIEW,
    group: G.SALES,
    label: 'عرض عروض أسعار البيع',
  },
  {
    key: P.SALES_QUOTATIONS_CREATE,
    group: G.SALES,
    label: 'إنشاء عروض أسعار البيع',
  },
  { key: P.SALES_INVOICES_VIEW, group: G.SALES, label: 'عرض فواتير البيع' },
  { key: P.SALES_INVOICES_CREATE, group: G.SALES, label: 'إنشاء فواتير البيع' },
  { key: P.SALES_INVOICES_POST, group: G.SALES, label: 'ترحيل فواتير البيع' },
  { key: P.SALES_INVOICES_CANCEL, group: G.SALES, label: 'إلغاء فواتير البيع' },
  { key: P.SALES_RETURNS_VIEW, group: G.SALES, label: 'عرض مرتجعات البيع' },
  { key: P.SALES_RETURNS_CREATE, group: G.SALES, label: 'إنشاء مرتجعات البيع' },
  { key: P.SALES_RETURNS_POST, group: G.SALES, label: 'ترحيل مرتجعات البيع' },
  { key: P.SALES_RETURNS_CANCEL, group: G.SALES, label: 'إلغاء مرتجعات البيع' },

  {
    key: P.STOCK_TRANSFERS_VIEW,
    group: G.STOCK_MOVES,
    label: 'عرض التحويلات بين المخازن',
  },
  {
    key: P.STOCK_TRANSFERS_CREATE,
    group: G.STOCK_MOVES,
    label: 'إنشاء التحويلات بين المخازن',
  },
  {
    key: P.STOCK_TRANSFERS_POST,
    group: G.STOCK_MOVES,
    label: 'ترحيل التحويلات بين المخازن',
  },
  {
    key: P.STOCK_TRANSFERS_CANCEL,
    group: G.STOCK_MOVES,
    label: 'إلغاء التحويلات بين المخازن',
  },
  { key: P.STOCK_COUNTS_VIEW, group: G.STOCK_MOVES, label: 'عرض الجرد' },
  { key: P.STOCK_COUNTS_CREATE, group: G.STOCK_MOVES, label: 'إنشاء الجرد' },
  { key: P.STOCK_COUNTS_POST, group: G.STOCK_MOVES, label: 'ترحيل الجرد' },

  { key: P.ACCOUNTS_VIEW, group: G.ACCOUNTS, label: 'عرض دليل الحسابات' },
  { key: P.ACCOUNTS_MANAGE, group: G.ACCOUNTS, label: 'إدارة دليل الحسابات' },
  {
    key: P.JOURNAL_ENTRIES_VIEW,
    group: G.ACCOUNTS,
    label: 'عرض القيود اليومية',
  },
  {
    key: P.JOURNAL_ENTRIES_CREATE,
    group: G.ACCOUNTS,
    label: 'إنشاء القيود اليومية',
  },
  {
    key: P.JOURNAL_ENTRIES_POST,
    group: G.ACCOUNTS,
    label: 'ترحيل القيود اليومية',
  },
  {
    key: P.JOURNAL_ENTRIES_CANCEL,
    group: G.ACCOUNTS,
    label: 'إلغاء القيود اليومية',
  },
  { key: P.RECEIPT_VOUCHERS_VIEW, group: G.ACCOUNTS, label: 'عرض سندات القبض' },
  {
    key: P.RECEIPT_VOUCHERS_CREATE,
    group: G.ACCOUNTS,
    label: 'إنشاء سندات القبض',
  },
  {
    key: P.RECEIPT_VOUCHERS_POST,
    group: G.ACCOUNTS,
    label: 'ترحيل سندات القبض',
  },
  {
    key: P.RECEIPT_VOUCHERS_CANCEL,
    group: G.ACCOUNTS,
    label: 'إلغاء سندات القبض',
  },
  { key: P.PAYMENT_VOUCHERS_VIEW, group: G.ACCOUNTS, label: 'عرض سندات الصرف' },
  {
    key: P.PAYMENT_VOUCHERS_CREATE,
    group: G.ACCOUNTS,
    label: 'إنشاء سندات الصرف',
  },
  {
    key: P.PAYMENT_VOUCHERS_POST,
    group: G.ACCOUNTS,
    label: 'ترحيل سندات الصرف',
  },
  {
    key: P.PAYMENT_VOUCHERS_CANCEL,
    group: G.ACCOUNTS,
    label: 'إلغاء سندات الصرف',
  },
  {
    key: P.REPORTS_ACCOUNTS,
    group: G.ACCOUNTS,
    label: 'التقارير المحاسبية (كشوف الحساب وميزان المراجعة)',
  },

  // Week 6 Task 1: the report permissions (reports.accounts stays in G.ACCOUNTS)
  {
    key: P.REPORTS_DAILY,
    group: G.REPORTS,
    label: 'التقرير اليومي (وأرصدة الفلوس في الـ Dashboard)',
  },
  { key: P.REPORTS_SALES, group: G.REPORTS, label: 'تقارير المبيعات والأرباح' },
  { key: P.REPORTS_PURCHASES, group: G.REPORTS, label: 'تقارير المشتريات' },
  { key: P.REPORTS_STOCK, group: G.REPORTS, label: 'تقارير المخزن' },
  { key: P.DASHBOARD_VIEW, group: G.REPORTS, label: 'لوحة المؤشرات' },

  { key: P.USERS_MANAGE, group: G.ADMIN, label: 'إدارة المستخدمين' },
  { key: P.ROLES_MANAGE, group: G.ADMIN, label: 'إدارة الأدوار والصلاحيات' },
  { key: P.SETTINGS_MANAGE, group: G.ADMIN, label: 'إدارة إعدادات الشركة' },
  { key: P.AUDIT_VIEW, group: G.ADMIN, label: 'عرض سجل العمليات' },
  { key: P.IMPORT_RUN, group: G.ADMIN, label: 'الاستيراد من Excel' },
  { key: P.BACKUP_MANAGE, group: G.ADMIN, label: 'النسخ الاحتياطي' },

  { key: P.COST_VIEW, group: G.SPECIAL, label: 'عرض التكلفة والربح' },
  {
    key: P.BRANCHES_ALL,
    group: G.SPECIAL,
    label: 'كل الفروع (من غيرها: فرعه بس)',
  },
];

export interface DefaultRole {
  id: string;
  name: string;
  isSuperAdmin: boolean;
  permissions: PermissionKey[];
}

/**
 * The 6 default roles (fixed ids). The migration `week5_setup` INSERTs them with their Week 5
 * keys; `week6_permissions` appends the Week 6 keys (each at the END of its list below, in the
 * order of that migration, so a new database stores exactly these arrays).
 */
export const DEFAULT_ROLES: DefaultRole[] = [
  // مدير النظام: passes everything, so no list (decision 4)
  {
    id: 'role-superadmin',
    name: 'مدير النظام',
    isSuperAdmin: true,
    permissions: [],
  },

  // مدير: every key except users.manage and roles.manage (Week 5: 60 of 62, Week 6: 66 of 68)
  {
    id: 'role-admin',
    name: 'مدير',
    isSuperAdmin: false,
    permissions: PERMISSIONS.map((p) => p.key).filter(
      (k) => k !== P.USERS_MANAGE && k !== P.ROLES_MANAGE,
    ),
  },

  // محاسب: 7 + 8 + 2 + 12 + 4 = 33 (Week 5) + 5 report keys (Week 6) = 38
  {
    id: 'role-accountant',
    name: 'محاسب',
    isSuperAdmin: false,
    permissions: [
      P.PRODUCTS_VIEW,
      P.CUSTOMERS_VIEW,
      P.CUSTOMERS_MANAGE,
      P.SUPPLIERS_VIEW,
      P.SUPPLIERS_MANAGE,
      P.EMPLOYEES_VIEW,
      P.STOCK_VIEW,
      // the .view of the 8 documents (PQ PI PR SQ SI SR ST SC)
      P.PURCHASE_QUOTATIONS_VIEW,
      P.PURCHASE_INVOICES_VIEW,
      P.PURCHASE_RETURNS_VIEW,
      P.SALES_QUOTATIONS_VIEW,
      P.SALES_INVOICES_VIEW,
      P.SALES_RETURNS_VIEW,
      P.STOCK_TRANSFERS_VIEW,
      P.STOCK_COUNTS_VIEW,
      P.ACCOUNTS_VIEW,
      P.ACCOUNTS_MANAGE,
      P.JOURNAL_ENTRIES_VIEW,
      P.JOURNAL_ENTRIES_CREATE,
      P.JOURNAL_ENTRIES_POST,
      P.JOURNAL_ENTRIES_CANCEL,
      P.RECEIPT_VOUCHERS_VIEW,
      P.RECEIPT_VOUCHERS_CREATE,
      P.RECEIPT_VOUCHERS_POST,
      P.RECEIPT_VOUCHERS_CANCEL,
      P.PAYMENT_VOUCHERS_VIEW,
      P.PAYMENT_VOUCHERS_CREATE,
      P.PAYMENT_VOUCHERS_POST,
      P.PAYMENT_VOUCHERS_CANCEL,
      P.REPORTS_ACCOUNTS,
      P.COST_VIEW,
      P.AUDIT_VIEW,
      P.BRANCHES_ALL,
      // Week 6 Task 1
      P.REPORTS_DAILY,
      P.REPORTS_SALES,
      P.REPORTS_PURCHASES,
      P.REPORTS_STOCK,
      P.DASHBOARD_VIEW,
    ],
  },

  // بياع: 9 (Week 5) + dashboard.view (Week 6) = 10
  {
    id: 'role-sales',
    name: 'بياع',
    isSuperAdmin: false,
    permissions: [
      P.PRODUCTS_VIEW,
      P.STOCK_VIEW,
      P.CUSTOMERS_VIEW,
      P.CUSTOMERS_MANAGE,
      P.SALES_QUOTATIONS_VIEW,
      P.SALES_QUOTATIONS_CREATE,
      P.SALES_INVOICES_VIEW,
      P.SALES_INVOICES_CREATE,
      P.SALES_INVOICES_POST,
      P.DASHBOARD_VIEW, // Week 6 Task 1
    ],
  },

  // أمين مخزن: 8 (Week 5) + reports.stock + dashboard.view (Week 6) = 10
  {
    id: 'role-storekeeper',
    name: 'أمين مخزن',
    isSuperAdmin: false,
    permissions: [
      P.PRODUCTS_VIEW,
      P.STOCK_VIEW,
      P.STOCK_TRANSFERS_VIEW,
      P.STOCK_TRANSFERS_CREATE,
      P.STOCK_TRANSFERS_POST,
      P.STOCK_COUNTS_VIEW,
      P.STOCK_COUNTS_CREATE,
      P.STOCK_COUNTS_POST,
      // Week 6 Task 1
      P.REPORTS_STOCK,
      P.DASHBOARD_VIEW,
    ],
  },

  // عرض فقط: 6 (Week 5) + dashboard.view (Week 6) = 7
  {
    id: 'role-viewer',
    name: 'عرض فقط',
    isSuperAdmin: false,
    permissions: [
      P.PRODUCTS_VIEW,
      P.STOCK_VIEW,
      P.CUSTOMERS_VIEW,
      P.SUPPLIERS_VIEW,
      P.PURCHASE_INVOICES_VIEW,
      P.SALES_INVOICES_VIEW,
      P.DASHBOARD_VIEW, // Week 6 Task 1
    ],
  },
];
