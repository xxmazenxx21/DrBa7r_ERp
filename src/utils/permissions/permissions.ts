/**
 * Week 5: THE list of permissions (الصلاحيات) and the 6 default roles.
 *
 * - A permission is a fixed string key in code (62 in Week 5, 68 since Week 6 Task 1, 79 since
 *   Week 7 Task 1, 92 since Week 8 Task 1, 96 since Week 10 Task 1, 102 since Week 11 Prompt 1). A role
 *   (AppRole table) is a set of keys, edited from the roles screen; there are no per-user
 *   exceptions (decision 3).
 * - Never write a permission string by hand outside this file: always `P.X`.
 * - The migration `week5_setup` INSERTs the Week 5 roles, then `week6_permissions` appends the
 *   6 Week 6 keys, `week7_fleet` the 11 Week 7 keys, `week8_service` the 13 Week 8 keys,
 *   `week10_landed_cost` the 4 Week 10 keys and `week11_hr` the 6 Week 11 keys (only where missing): together they give exactly
 *   `DEFAULT_ROLES`;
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

  // المخزن (6: 2 + the 4 of Week 8 Task 1)
  STOCK_VIEW: 'stock.view',
  STOCK_ADJUST: 'stock.adjust',
  SCRAP_NOTES_VIEW: 'scrap-notes.view',
  SCRAP_NOTES_CREATE: 'scrap-notes.create',
  SCRAP_NOTES_POST: 'scrap-notes.post',
  SCRAP_NOTES_CANCEL: 'scrap-notes.cancel',

  // المشتريات (14: 10 + the 4 of Week 10 Task 1)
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
  PURCHASE_COSTS_VIEW: 'purchase-costs.view',
  PURCHASE_COSTS_CREATE: 'purchase-costs.create',
  PURCHASE_COSTS_POST: 'purchase-costs.post',
  PURCHASE_COSTS_CANCEL: 'purchase-costs.cancel',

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

  // الحسابات (19: 15 + the 4 of Week 8 Task 1)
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
  CASH_TRANSFERS_VIEW: 'cash-transfers.view',
  CASH_TRANSFERS_CREATE: 'cash-transfers.create',
  CASH_TRANSFERS_POST: 'cash-transfers.post',
  CASH_TRANSFERS_CANCEL: 'cash-transfers.cancel',

  // التقارير (6: 5 of Week 6 Task 1 + reports.service of Week 8 Task 1)
  REPORTS_DAILY: 'reports.daily',
  REPORTS_SALES: 'reports.sales',
  REPORTS_PURCHASES: 'reports.purchases',
  REPORTS_STOCK: 'reports.stock',
  DASHBOARD_VIEW: 'dashboard.view',
  REPORTS_SERVICE: 'reports.service',

  // الأسطول (11, Week 7 Task 1)
  VEHICLES_VIEW: 'vehicles.view',
  VEHICLES_MANAGE: 'vehicles.manage',
  VEHICLE_EXPENSES_VIEW: 'vehicle-expenses.view',
  VEHICLE_EXPENSES_CREATE: 'vehicle-expenses.create',
  VEHICLE_EXPENSES_POST: 'vehicle-expenses.post',
  VEHICLE_EXPENSES_CANCEL: 'vehicle-expenses.cancel',
  VEHICLE_DAYS_VIEW: 'vehicle-days.view',
  VEHICLE_DAYS_CREATE: 'vehicle-days.create',
  VEHICLE_DAYS_POST: 'vehicle-days.post',
  VEHICLE_DAYS_CANCEL: 'vehicle-days.cancel',
  REPORTS_FLEET: 'reports.fleet',

  // الصيانة (4, Week 8 Task 1)
  MAINTENANCE_VIEW: 'maintenance.view',
  MAINTENANCE_CREATE: 'maintenance.create',
  MAINTENANCE_DELIVER: 'maintenance.deliver',
  MAINTENANCE_CANCEL: 'maintenance.cancel',

  // الموارد البشرية (6, Week 11 Prompt 1). The advances are under the payroll keys.
  ATTENDANCE_VIEW: 'attendance.view',
  ATTENDANCE_MANAGE: 'attendance.manage',
  PAYROLL_VIEW: 'payroll.view',
  PAYROLL_CREATE: 'payroll.create',
  PAYROLL_POST: 'payroll.post',
  PAYROLL_CANCEL: 'payroll.cancel',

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
  FLEET: 'الأسطول', // Week 7 Task 1
  MAINTENANCE: 'الصيانة', // Week 8 Task 1
  HR: 'الموارد البشرية', // Week 11 Prompt 1
  ADMIN: 'الإدارة',
  SPECIAL: 'خاصة',
} as const;

/** The 102 permissions, in display order (GET /permissions groups them in this order). */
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
  // Week 8 Task 1: the scrap notes (إذن الهالك)
  { key: P.SCRAP_NOTES_VIEW, group: G.STOCK, label: 'عرض أذون الهالك' },
  { key: P.SCRAP_NOTES_CREATE, group: G.STOCK, label: 'إنشاء أذون الهالك' },
  { key: P.SCRAP_NOTES_POST, group: G.STOCK, label: 'ترحيل أذون الهالك' },
  { key: P.SCRAP_NOTES_CANCEL, group: G.STOCK, label: 'إلغاء أذون الهالك' },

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
  // Week 10 Task 1: the purchase costs (مصاريف الشراء, landed cost)
  {
    key: P.PURCHASE_COSTS_VIEW,
    group: G.PURCHASES,
    label: 'عرض مصاريف الشراء',
  },
  {
    key: P.PURCHASE_COSTS_CREATE,
    group: G.PURCHASES,
    label: 'إنشاء مصاريف الشراء',
  },
  {
    key: P.PURCHASE_COSTS_POST,
    group: G.PURCHASES,
    label: 'ترحيل مصاريف الشراء',
  },
  {
    key: P.PURCHASE_COSTS_CANCEL,
    group: G.PURCHASES,
    label: 'إلغاء مصاريف الشراء',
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
  // Week 8 Task 1: the cash transfers (تحويل النقدية)
  {
    key: P.CASH_TRANSFERS_VIEW,
    group: G.ACCOUNTS,
    label: 'عرض تحويلات النقدية',
  },
  {
    key: P.CASH_TRANSFERS_CREATE,
    group: G.ACCOUNTS,
    label: 'إنشاء تحويلات النقدية',
  },
  {
    key: P.CASH_TRANSFERS_POST,
    group: G.ACCOUNTS,
    label: 'ترحيل تحويلات النقدية',
  },
  {
    key: P.CASH_TRANSFERS_CANCEL,
    group: G.ACCOUNTS,
    label: 'إلغاء تحويلات النقدية',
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
  // Week 8 Task 1
  {
    key: P.REPORTS_SERVICE,
    group: G.REPORTS,
    label: 'تقارير الهالك والصيانة',
  },
  // Week 7 Task 1: the fleet (الأسطول), right after the reports
  { key: P.VEHICLES_VIEW, group: G.FLEET, label: 'عرض العربيات' },
  {
    key: P.VEHICLES_MANAGE,
    group: G.FLEET,
    label: 'إدارة العربيات ومستنداتها',
  },
  {
    key: P.VEHICLE_EXPENSES_VIEW,
    group: G.FLEET,
    label: 'عرض مصروفات العربيات',
  },
  {
    key: P.VEHICLE_EXPENSES_CREATE,
    group: G.FLEET,
    label: 'إنشاء مصروفات العربيات',
  },
  {
    key: P.VEHICLE_EXPENSES_POST,
    group: G.FLEET,
    label: 'ترحيل مصروفات العربيات',
  },
  {
    key: P.VEHICLE_EXPENSES_CANCEL,
    group: G.FLEET,
    label: 'إلغاء مصروفات العربيات',
  },
  { key: P.VEHICLE_DAYS_VIEW, group: G.FLEET, label: 'عرض يوميات العربيات' },
  {
    key: P.VEHICLE_DAYS_CREATE,
    group: G.FLEET,
    label: 'إنشاء يوميات العربيات',
  },
  {
    key: P.VEHICLE_DAYS_POST,
    group: G.FLEET,
    label: 'قفل يوميات العربيات (الترحيل والتسوية)',
  },
  {
    key: P.VEHICLE_DAYS_CANCEL,
    group: G.FLEET,
    label: 'إلغاء يوميات العربيات',
  },
  { key: P.REPORTS_FLEET, group: G.FLEET, label: 'تقارير الأسطول' },
  // Week 8 Task 1: the maintenance orders (أوامر الصيانة), right after the fleet
  { key: P.MAINTENANCE_VIEW, group: G.MAINTENANCE, label: 'عرض أوامر الصيانة' },
  {
    key: P.MAINTENANCE_CREATE,
    group: G.MAINTENANCE,
    label: 'إنشاء أوامر الصيانة',
  },
  {
    key: P.MAINTENANCE_DELIVER,
    group: G.MAINTENANCE,
    label: 'تسليم أوامر الصيانة',
  },
  {
    key: P.MAINTENANCE_CANCEL,
    group: G.MAINTENANCE,
    label: 'إلغاء أوامر الصيانة',
  },
  // Week 11 Prompt 1: HR (attendance, adjustments, salary data, advances, payroll), right after الصيانة
  { key: P.ATTENDANCE_VIEW, group: G.HR, label: 'عرض الحضور' },
  {
    key: P.ATTENDANCE_MANAGE,
    group: G.HR,
    label: 'تسجيل الحضور والجزاءات',
  },
  { key: P.PAYROLL_VIEW, group: G.HR, label: 'عرض الرواتب' },
  { key: P.PAYROLL_CREATE, group: G.HR, label: 'إعداد الرواتب' },
  { key: P.PAYROLL_POST, group: G.HR, label: 'صرف الرواتب' },
  { key: P.PAYROLL_CANCEL, group: G.HR, label: 'إلغاء الرواتب' },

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
 * keys; `week6_permissions` appends the Week 6 keys, `week7_fleet` the Week 7 keys,
 * `week8_service` the Week 8 keys, `week10_landed_cost` the Week 10 keys and `week11_hr` the
 * Week 11 keys (each at the END of its list below, in the order of those migrations, so a new database stores exactly these
 * arrays).
 */
export const DEFAULT_ROLES: DefaultRole[] = [
  // مدير النظام: passes everything, so no list (decision 4)
  {
    id: 'role-superadmin',
    name: 'مدير النظام',
    isSuperAdmin: true,
    permissions: [],
  },

  // مدير: every key except users.manage and roles.manage (Week 5: 60 of 62, Week 6: 66 of 68, Week 7: 77 of 79, Week 8: 90 of 92,
  // Week 10: 94 of 96, Week 11: 100 of 102)
  {
    id: 'role-admin',
    name: 'مدير',
    isSuperAdmin: false,
    permissions: PERMISSIONS.map((p) => p.key).filter(
      (k) => k !== P.USERS_MANAGE && k !== P.ROLES_MANAGE,
    ),
  },

  // محاسب: 7 + 8 + 2 + 12 + 4 = 33 (Week 5) + 5 report keys (Week 6) + 10 fleet keys (Week 7) = 48
  // + 11 (Week 8) = 59 + the 4 purchase-costs keys (Week 10) = 63
  // + attendance.view + the 4 payroll keys (Week 11) = 68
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
      // Week 7 Task 1 (every fleet key but vehicles.manage)
      P.VEHICLES_VIEW,
      P.VEHICLE_EXPENSES_VIEW,
      P.VEHICLE_EXPENSES_CREATE,
      P.VEHICLE_EXPENSES_POST,
      P.VEHICLE_EXPENSES_CANCEL,
      P.VEHICLE_DAYS_VIEW,
      P.VEHICLE_DAYS_CREATE,
      P.VEHICLE_DAYS_POST,
      P.VEHICLE_DAYS_CANCEL,
      P.REPORTS_FLEET,
      // Week 8 Task 1
      P.CASH_TRANSFERS_VIEW,
      P.CASH_TRANSFERS_CREATE,
      P.CASH_TRANSFERS_POST,
      P.CASH_TRANSFERS_CANCEL,
      P.SCRAP_NOTES_VIEW,
      P.SCRAP_NOTES_POST,
      P.SCRAP_NOTES_CANCEL,
      P.MAINTENANCE_VIEW,
      P.MAINTENANCE_DELIVER,
      P.MAINTENANCE_CANCEL,
      P.REPORTS_SERVICE,
      // Week 10 Task 1
      P.PURCHASE_COSTS_VIEW,
      P.PURCHASE_COSTS_CREATE,
      P.PURCHASE_COSTS_POST,
      P.PURCHASE_COSTS_CANCEL,
      // Week 11 Prompt 1 (every HR key but attendance.manage)
      P.ATTENDANCE_VIEW,
      P.PAYROLL_VIEW,
      P.PAYROLL_CREATE,
      P.PAYROLL_POST,
      P.PAYROLL_CANCEL,
    ],
  },

  // بياع: 9 (Week 5) + dashboard.view (Week 6) + vehicles.view (Week 7) = 11
  // + maintenance.view / create / deliver (Week 8) = 14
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
      P.VEHICLES_VIEW, // Week 7 Task 1
      // Week 8 Task 1
      P.MAINTENANCE_VIEW,
      P.MAINTENANCE_CREATE,
      P.MAINTENANCE_DELIVER,
    ],
  },

  // أمين مخزن: 8 (Week 5) + reports.stock + dashboard.view (Week 6) + vehicles.view +
  // vehicle-days.view (Week 7) = 12 + scrap-notes.view / create + maintenance.view (Week 8) = 15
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
      // Week 7 Task 1
      P.VEHICLES_VIEW,
      P.VEHICLE_DAYS_VIEW,
      // Week 8 Task 1
      P.SCRAP_NOTES_VIEW,
      P.SCRAP_NOTES_CREATE,
      P.MAINTENANCE_VIEW,
    ],
  },

  // عرض فقط: 6 (Week 5) + dashboard.view (Week 6) + vehicles.view (Week 7) = 8
  // + cash-transfers.view + scrap-notes.view + maintenance.view (Week 8) = 11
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
      P.VEHICLES_VIEW, // Week 7 Task 1
      // Week 8 Task 1
      P.CASH_TRANSFERS_VIEW,
      P.SCRAP_NOTES_VIEW,
      P.MAINTENANCE_VIEW,
    ],
  },
];
