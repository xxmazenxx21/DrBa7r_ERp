/**
 * The system accounts of the default chart (دليل الحسابات الافتراضي).
 *
 * The migration `week4_accounts` inserts them with FIXED ids and a unique
 * `Account.systemKey`. The automatic journal entries (Week 4) always find their
 * accounts through these constants, never through a hard-coded 'acc-1101':
 *
 *   SYSTEM_ACCOUNT_IDS[SystemAccount.CASH]  // 'acc-1101'
 *
 * System accounts are never deleted. The other 12 default accounts (the 11
 * group accounts and the bank 1102) have no systemKey.
 *
 * Week 7 Task 1 (migration `week7_fleet`): 7 more system accounts for the
 * fleet (الأسطول), 20 in all. Their ids are fixed; their CODES are the next
 * free code under the parent on each database (1106 / 1107 / 5202 … 5206 on
 * the default chart), because the accountant may have added a child there.
 *
 * Week 8 Task 1 (migration `week8_service`): 3 more (the scrap, the warranty,
 * the bank charges), 23 in all; the same rule for their codes (5103 / 5104 /
 * 5207 on the default chart).
 *
 * Week 11 Prompt 1 (migration `week11_hr`): 2 more (the social insurance we
 * owe, the salaries), 25 in all; the same rule for their codes (2103 / 5208
 * on the default chart).
 */
export const SystemAccount = {
  CASH: 'CASH', // 1101 الخزنة الرئيسية (also the cash box of a branch without cashAccountId)
  CUSTOMERS: 'CUSTOMERS', // 1103 العملاء (one account + customerId on the line)
  INVENTORY: 'INVENTORY', // 1104 المخزون (one account + warehouseId on the line)
  VAT_INPUT: 'VAT_INPUT', // 1105 ضريبة المشتريات (مدخلات)
  SUPPLIERS: 'SUPPLIERS', // 2101 الموردين (one account + supplierId on the line)
  VAT_OUTPUT: 'VAT_OUTPUT', // 2102 ضريبة المبيعات (مخرجات)
  CAPITAL: 'CAPITAL', // 3101 رأس المال
  OPENING_BALANCE: 'OPENING_BALANCE', // 3102 أرصدة افتتاحية
  SALES: 'SALES', // 4101 المبيعات (recorded after the discount)
  SALES_RETURNS: 'SALES_RETURNS', // 4102 مردودات المبيعات
  COGS: 'COGS', // 5101 تكلفة البضاعة المباعة
  INVENTORY_VARIANCE: 'INVENTORY_VARIANCE', // 5102 فروق وتسويات المخزون (also rounding cents)
  GENERAL_EXPENSES: 'GENERAL_EXPENSES', // 5201 مصروفات عامة
  // Week 7 Task 1: the fleet
  VEHICLE_CUSTODY: 'VEHICLE_CUSTODY', // 1106 عهد العربيات (a GROUP: one custody leaf per vehicle under it)
  EMPLOYEE_RECEIVABLES: 'EMPLOYEE_RECEIVABLES', // 1107 سلف وعهد الموظفين (+ employeeId on the line)
  FLEET_FUEL: 'FLEET_FUEL', // 5202 وقود العربيات
  FLEET_MAINTENANCE: 'FLEET_MAINTENANCE', // 5203 صيانة العربيات
  FLEET_LICENSES: 'FLEET_LICENSES', // 5204 رخص وتأمين العربيات
  FLEET_OTHER: 'FLEET_OTHER', // 5205 مصروفات عربيات أخرى
  CUSTODY_VARIANCE: 'CUSTODY_VARIANCE', // 5206 فروق العهد
  // Week 8 Task 1: after-sales service
  SCRAP_EXPENSE: 'SCRAP_EXPENSE', // 5103 الهالك والتالف
  WARRANTY_EXPENSE: 'WARRANTY_EXPENSE', // 5104 مصروفات الضمان
  BANK_CHARGES: 'BANK_CHARGES', // 5207 مصروفات بنكية (the fee of a cash transfer)
  // Week 11 Prompt 1: the payroll
  SOCIAL_INSURANCE_PAYABLE: 'SOCIAL_INSURANCE_PAYABLE', // 2103 التأمينات الاجتماعية المستحقة
  SALARIES: 'SALARIES', // 5208 الرواتب والأجور
} as const;
export type SystemAccount = (typeof SystemAccount)[keyof typeof SystemAccount];

/** systemKey -> the fixed id the migration gave the account. */
export const SYSTEM_ACCOUNT_IDS: Readonly<Record<SystemAccount, string>> = {
  CASH: 'acc-1101',
  CUSTOMERS: 'acc-1103',
  INVENTORY: 'acc-1104',
  VAT_INPUT: 'acc-1105',
  SUPPLIERS: 'acc-2101',
  VAT_OUTPUT: 'acc-2102',
  CAPITAL: 'acc-3101',
  OPENING_BALANCE: 'acc-3102',
  SALES: 'acc-4101',
  SALES_RETURNS: 'acc-4102',
  COGS: 'acc-5101',
  INVENTORY_VARIANCE: 'acc-5102',
  GENERAL_EXPENSES: 'acc-5201',
  VEHICLE_CUSTODY: 'acc-1106',
  EMPLOYEE_RECEIVABLES: 'acc-1107',
  FLEET_FUEL: 'acc-5202',
  FLEET_MAINTENANCE: 'acc-5203',
  FLEET_LICENSES: 'acc-5204',
  FLEET_OTHER: 'acc-5205',
  CUSTODY_VARIANCE: 'acc-5206',
  SCRAP_EXPENSE: 'acc-5103',
  WARRANTY_EXPENSE: 'acc-5104',
  BANK_CHARGES: 'acc-5207',
  SOCIAL_INSURANCE_PAYABLE: 'acc-2103',
  SALARIES: 'acc-5208',
};

/**
 * The fixed id of the GROUP 51 تكلفة المبيعات of the default chart (a group,
 * so it has no systemKey). Week 6 Task 6: the income statement's costOfSales
 * = every leaf under it, at any depth (an account the client adds there
 * shows up by itself); every other EXPENSE leaf = operatingExpenses.
 */
export const COST_OF_SALES_GROUP_ID = 'acc-51';
