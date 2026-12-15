# CLAUDE.md

ERP backend (drba7r) for a trading / distribution company: purchasing, sales, stock, accounting, reports, the fleet.
Stack: NestJS 11 + Prisma 7 (multi-file schema, `prisma/models/*.prisma`, client in `generated/prisma`) + PostgreSQL 17.
A REST API with JWT auth (roles + 102 fixed permissions), branch scope, an audit log, a journal behind every document.
Runs with Docker for development / the frontend developer, as a Windows service at the client (no hosted server).
Docs for the frontend live in `doc/weekN/*.txt`; `requests.http` + `npm run test:e2e` hold the big tests.

**Before changing a module, read its section in `doc/ARCHITECTURE.md`.**
**Keep this file updated** whenever modules, models, conventions, rules or the run setup change: new modules / rules go in SHORT form into this file (one line) and in DETAIL into `doc/ARCHITECTURE.md`; each finished task's log (what changed, test numbers) goes into `doc/PROJECT_HISTORY.md`. Keep this file under 45,000 characters.

## Environments and branches

- **There is no deployed server** (the old hosted server was removed; never add a hosted URL to the docs). Nothing runs online.
- `main` = what the frontend uses. Work happens on `dev`, **one commit per task**, and `dev` is merged into `main` only after review. **Never push unfinished work to `main`.**
- **Git workflow for every task:**
  - Before starting: `git checkout dev && git pull origin dev`.
  - This machine has **NO GitHub login**: commit on `dev` and **don't try `git push`** (it always fails here). At the end, tell the owner to run `git push origin dev`.
  - After reviewing a task, the owner merges it from the terminal (not on GitHub), so `dev` and `main` always end on the same commit:
    ```bash
    git checkout main && git pull origin main
    git merge dev -m "Merge dev: <task>" && git push origin main
    git checkout dev && git merge --ff-only main && git push origin dev
    ```
    (A merge made on GitHub adds a commit that only `main` has, which blocks the next fast-forward of `dev`.)
- **Tests before a merge (Week 6 Task 2): `npm test` AND `npm run test:e2e` must pass before every merge of `dev` into `main` and before any update goes to a client. Never change an expected number to make a test pass** (a changed number = a bug, or a decision the owner takes and logs).
- The frontend developer runs the backend from `main` with Docker on `http://localhost:3000` (`git pull origin main` → `docker compose up -d --build`; see README "Run the backend locally (for the frontend developer)"). So every change on `main` must work from a fresh `docker compose up -d --build` and from an upgrade of an existing volume (migrations run on start; the admin is seeded only when there are no users).

## Run

Details (backups, env variables, the e2e harness files, every npm script): `doc/ARCHITECTURE.md` §1; the Windows install: §2.

**Docker (recommended):**
```bash
docker compose up -d --build     # API on :3000 (service `api`), Postgres on host :5433 (service `db`)
docker compose logs -f api
docker compose down              # stops; DB data is KEPT (named volume `pgdata`)
docker compose down -v           # also DELETES the database volume
```
On start: `prisma migrate deploy` → `scripts/seed-admin.js` (admin / admin123, only when there are no users) → `node dist/src/scripts/backfill-journal.js` → `node dist/src/main.js`. Any new start-up step goes into the Dockerfile AND `scripts/start.js` (Windows).

**Local dev** (`.env`: `DATABASE_URL` + `JWT_SECRET`, required):
```bash
npm install
npx prisma migrate dev     # apply/create migrations + generate client
npm run start:dev
```
Other: `npm run build`, `npm run lint`, `npm test` (unit tests, no DB), `npm run backfill:journal`, `node scripts/list-permissions.js` (after a build: regenerates `doc/week5/permissions.txt`), `npm run release` (Windows only), `scripts/restore.sh <file.dump>` (restore = by hand, never an endpoint).

**e2e (the big tests W2-0 … W11-4, in memory, ~10 s):**
```bash
docker compose up -d db        # only Postgres (host port 5433)
# .env: DATABASE_URL_TEST=postgresql://erp:erp_password@localhost:5433/drba7r_test?schema=public
npm run test:e2e               # = jest --config ./test/jest-e2e.json --runInBand
```
It DROPS and re-creates the `_test` database every run; the clock is fixed at 2026-12-07 10:00 Cairo; W6-20 (a real backup) runs only with `E2E_BACKUP=1`. A new big-test step = a new `it()` in `test/e2e/steps/weekN.ts`, in `requests.http` order. The first failing step is the real one.

## Rules (one line each; never break them)

**The ONLY writers / the ONE place:**
- `StockService` (`src/stock`) is the ONLY code that writes `ProductInventory` / `StockMovement` (`stockIn` / `stockOut` / `adjust`, always with the caller's `tx`).
- Only `StockService.addCost` / `removeCost` (Week 10) change an average without a quantity (a movement of quantity 0, the value in `totalCost`); the landed-cost rules are the pure `src/purchase-costs/landed-cost.ts` (`allocate`, `onHandShare`, `splitCost`).
- `JournalService` (`src/journal/journal.service.ts`) is the ONLY code that writes `JournalEntry` / `JournalLine` (`record`, `recordDocument`, `reverseDocument`, the manual-entry drafts); every method takes the caller's `tx`.
- `AuditService.log(tx, …)` (`src/audit`) is the ONLY code that writes `AuditLog`: ONE line per write, inside the operation's tx; never an update / delete of that table.
- `COST_FIELDS` + `CostFieldsInterceptor` (`src/utils/permissions/cost-fields.interceptor.ts`) is the ONLY place that hides cost keys; a new cost key goes into `COST_FIELDS`; never reuse a cost name for a non-cost value.
- `NumberingService.next(tx, type, documentDate)` is the ONLY code that touches `DocumentSequence`; same `tx` as the document; pass the document date (year in UTC).
- `src/utils/permissions/branch-scope.ts` (`scopeBranch`, `branchWhere`, `warehouseWhere`, `assertBranchInScope`, `assertWarehouseInScope`) is the ONLY branch-scope logic; reports use `reportBranch()` (`src/reports/report-query.ts`).
- `src/journal/balances.ts` is the ONE definition of a balance / counted line (`countedLine()`, SQL aggregates only).
- `AccountsService.lockedTransaction()` for every write that adds / removes accounts or changes `isCash` / a branch cash box.
- `src/utils/permissions/permissions.ts` (`P.X`) is the ONLY place a permission string is written.
- `SystemAccount` / `SYSTEM_ACCOUNT_IDS` (`src/utils/accounting/system-accounts.ts`): never hard-code an `acc-…` id.
- `lockVehicle()` (`src/vehicles/vehicle-lock.ts`, FOR NO KEY UPDATE): the ONLY vehicle lock, always BEFORE any numbering / entry; a vehicle day opens / closes / cancels and a VX posts / cancels only with it. A day's expected money = `custodyBalance()` of `balances.ts`.
- The payee of a document (exactly ONE of `cashAccountId` / `supplierId`: VX, LC) = `src/utils/document/payee.ts` (`assertOnePayee`, `assertPayeeExists`, `mergePayee`); never a copy of those checks.
- `JournalService.documentCashAccountId(tx, branchId, warehouseId)`: the ONE function for the cash account of a sales invoice / return (a van's warehouse → its custody).
- `src/utils/clock.ts` (`now()`, `cairoDate()`, `todayDate()`): the ONLY source of "today" for a business date.
- `ProductImage.data` (the image bytes) is read ONLY in `ProductImageService.find()` (`src/products`); product answers use `imageSelect` + `withImage()`: never the bytes in an answer, the audit log or the logs.
- `assertMonthOpen(tx, employeeId, date, field)` (`src/payroll/month-lock.ts`): the ONE month-lock check (a POSTED payroll of his branch and month → 400); every write of attendance / adjustments calls it, after `lockEmployees()` (`src/employees/employee-scope.ts`, also `employeeInScope()`).
- `calcLine()` (`src/payroll/payroll-calc.ts`, PURE): the ONLY code that computes a payroll line; `advancesDeducted()` (`src/employee-advances/advance-deducted.ts`): the ONE sum of an advance's installments (POSTED payrolls only).
- A salary (`SALARY_OMIT`, `hideSalary()` in `src/employees/salary-fields.ts`) is in NO employee answer except `/employees/:id/salary`, and `***` in the audit log without `payroll.view` (so is the money of a Payroll / EmployeeAdvance: `PAYROLL_MONEY`).
- An import uses the services' `createWith` / `openWith`, never its own copy of a rule.
- **Tax per line (Week 9):** reports split a document's tax / base by its line rate groups (`spreadTax` in `trade-grouping.ts`, `vat-report.ts`), one rate = the old numbers; only `calcDocumentTotals` (`src/utils/document/document-tax.ts`) computes a document's totals; every line keeps its own `taxPercent` (a snapshot), the header's = the common rate or null; ONE rate = exactly the old numbers (all 6 documents since Task 3; `calcTotals` is only the property test's reference); `withTaxes` gives the `taxes` of an answer (never stored); a PATCH with lines falls back on the STORED header rate (`patchHeaderRate`).

**Week 2 (the 4 rules):** 1. Stock is always counted in the primary unit (`getUnitFactor`). 2. Only `StockService` writes stock. 3. The server computes every total (`document-totals.ts`); the client sends quantities, prices, percents only. 4. A posted document is never edited or deleted, only cancelled (an opposite movement).

**Week 3 rule 5:** the cost of a sale comes from `stockOut()` (the average when the goods leave) and is saved on the line; anything that comes back (invoice cancel, sales return, transfer cancel) comes back at the SAME cost it left with.

**Week 4 (the 7 rules):**
1. Only `JournalService` writes `JournalEntry` and `JournalLine`.
2. Every entry: ≥ 2 lines, every line debit OR credit (> 0), total debit = total credit; else 400 `UNBALANCED_ENTRY` and nothing is saved.
3. The automatic entry is made INSIDE the transaction of the post / cancel, after the stock movements.
4. A POSTED entry is never edited or deleted; cancel = a reversing entry (same date) and the original becomes CANCELLED.
5. Balance = sum of the lines whose entry is not DRAFT and not deleted; no stored balance.
6. Amounts in the base currency: `m2(amount × exchangeRate)` (2 dp, half-up); any rounding cent → a line on 5102.
7. Inventory value in an entry = the `totalCost` of the document's stock movements; the only exception is a manual adjustment that changes the cost (entry = new value − old value).
- Plus: an entry is built from the numbers ALREADY STORED in the document and its movements; never recompute a total or a cost a new way. Any unbalanced entry is a bug.

**Week 5 (the 7 rules):**
1. Every handler has EXACTLY one of `@Permissions(...)` (all required), `@PermissionsAny(...)` (one is enough), `@AnyUser()` or `@Public()`, on the METHOD; without one → 403 for anyone but the system administrator, and `route-permissions.spec.ts` fails.
2. The system administrator passes the permissions and the branch scope. The protection is in the backend, not in hiding buttons.
3. Every request reads the user and its role from the DB; the token has `sub` and `username` only; nobody gets a permission (or a user id) from the token or the body.
4. Only `AuditService` writes `AuditLog`, inside the operation's tx; never an update or a delete on that table.
5. The cost keys are removed in ONE place (`CostFieldsInterceptor`) for whoever lacks `cost.view`; no service removes them itself.
6. The import uses the same service functions (with a tx); no rule written twice.
7. Never rename a `code` or change an old message text; any change of an old behavior = a PART 0 entry + a line in `CHANGES_TO_PREVIOUS_WEEKS.txt`.

**Week 6 (the 7 rules):**
1. Reports only read: no create / update / delete, no `AuditService.log`, no new table for the reports.
2. Every endpoint has its permission (`P.X`); branch-scoped reports go through `reportBranch()` only; the accounting reports have no scope.
3. A counted document = POSTED only, on its own document date; a counted line = `countedLine()` of `balances.ts`, no other definition anywhere.
4. Money in the base currency with the journal's `m2(x × rate)` (a return at its invoice's rate); before tax unless the key has `WithTax`; rounding on the last line.
5. Cost keys only by their names (`totalCost`, `grossProfit`, `grossMargin`, `avgCost`, `stockValue`, all in `COST_FIELDS`); never one of them for a non-cost number.
6. "Today" only from the clock (`src/utils/clock.ts` → `cairoDate` / `todayDate`); no `new Date()` for a business date, no `CURRENT_DATE` / `now()` in the reports' SQL.
7. The old numbers don't change; `npm run test:e2e` green after every task; never edit an expected number to make it pass.

**Week 7 (the 7 rules):**
1. A vehicle = a warehouse + a custody account, made with it inside `AccountsService.lockedTransaction()`. The custody is never deleted, never stops being cash, never gets a child; the van's warehouse is never deleted from `/inventory`.
2. The money of VX and VD goes ONLY through `JournalService.recordDocument / reverseDocument`, in the same tx, built from the numbers stored in the document.
3. `vehicleId` on expense lines only; `employeeId` on 1107 only, and required there.
4. The cash account of a sales invoice and its return = `documentCashAccountId(tx, branchId, warehouseId)`: a van's warehouse → its custody, else the branch cash box; ONE function, used by posting, the backfill and the integrity check.
5. Branch scope on vehicles, expenses, days and the fleet reports (`reportBranch` / `branch-scope.ts`).
6. Reports only read; fleet money from the entries, km / litres from the documents; expenses are `totalExpenses`, never `totalCost`.
7. The old numbers don't change: `npm run test:e2e` green after every task; the only old numbers that change: the permission counts (Task 1) + the default-chart counts (owner decision, see Week 7 progress).

**Week 8 (the 7 rules):**
1. The image's bytes live in `ProductImage` only: never in a product answer, the audit log or the logs.
2. The money of CT, SW, MO goes only through `JournalService`, the stock only through `StockService`, both in the same tx.
3. `damagedWarehouseId()` (`src/inventory/damaged-warehouse.ts`) is the only place that finds / makes the damaged warehouse; `assertNotDamaged()` (same file) is the ONE "not a damaged warehouse" guard (invoices, quotations, opening stock).
4. The sales return's warehouse (SOUND = the invoice's, DAMAGED = the damaged one) decides everything (entry + cash box); how its entry is built doesn't change.
5. The warranty is worked out by the server (`src/maintenance-orders/warranty.ts`), never sent by the client.
6. Branch scope on CT, SW, MO and the reports.
7. `npm run test:e2e` green after every task; the only old numbers that change: the counts (permissions 79 → 92, default chart 32 → 35).

## Conventions (short; the full text: `doc/ARCHITECTURE.md` §3 - §6)

- **Response:** every success is exactly `{ message, data }` via `ok(message, data)`; the ONE exception is `GET /health` (bare `{ status, version, database }`). Lists of Week 2+ are paginated (`PaginationQueryDto`, `{ items, meta }`); Week 1 lists are plain arrays.
- **Errors:** every error body is `{ statusCode, message, error, code, field }`. Codes (`src/utils/errors/error-codes.ts`): `ALREADY_EXISTS | DOES_NOT_EXIST | BELONGS_TO_DELETED | NOT_FOUND | VALIDATION_FAILED | UNAUTHORIZED | FORBIDDEN | BAD_REQUEST | INTERNAL_ERROR | INVALID_STATUS | INSUFFICIENT_STOCK | QUANTITY_EXCEEDED | UNBALANCED_ENTRY | CREDIT_LIMIT_EXCEEDED | BACKUP_FAILED`; the last six always via `errorBody(...)`. **Never rename a code, never change an old message text.**
- **Exceptions:** always Nest HTTP exceptions (`NotFoundException`, `BadRequestException`…), wrapped in `errorBody(...)` to choose code / field; never a plain `Error` (= 500).
- **DTO validation:** global whitelist + forbidNonWhitelisted (unknown body / query field → 400). Every DTO field has a class-validator decorator; `@IsOptional()` for nullable columns, `@IsOptionalNotNull()` for NOT NULL ones; numbers `@Type(() => Number) @IsNumber()` + `@MaxDecimalPlaces(4 | 2)`; update DTOs = `PartialType(CreateXDto, { skipNullProperties: false })`; boolean query params `ToBoolean`. Never pass a raw DTO to Prisma (build `data` field by field).
- **Codes:** business `code` always server-generated with `generateUniqueCode(model, prefix)` (never `generateCode` alone, never from the DTO); document numbers from `NumberingService` by document date. Exception: `Currency.code` (client, ISO).
- **Ids:** an id in the BODY → `assertExists` → 400 DOES_NOT_EXIST (missing or soft-deleted); an id in the URL path / `?branchId=` → 404 NOT_FOUND. Week 6 reports: query ids → 404; `branchId` / `warehouseId` active only, past filters (`userId`, `customerId`, `supplierId`, `productId`, `categoryId`) accept a soft-deleted id (`assertHistoryId`).
- **Soft delete everywhere** (`deletedAt`); reads filter `deletedAt: null`; never `delete()` / `deleteMany()` except the lines of a still-editable document and `ProductImage` (Week 8). Unique columns still count deleted rows: `assertNotUsedByDeleted` (409 BELONGS_TO_DELETED); barcodes via `assertBarcodeFree` across Product AND ProductUnit.
- **Decimals:** money `Decimal(18,2)`, prices / quantities / costs `Decimal(18,4)`; returned as strings (a Decimal column drops trailing zeros, `money()` answers have 2 decimals).
- **Permissions:** exactly ONE decorator per handler, on the method, with `P.X` keys (Week 5 rule 1); `@CurrentUser()` for the user, never a user id from the body.
- **Branch scope:** every list / get / write of a branch document uses `branch-scope.ts` (another branch → the same 404; creating there → 403 field `branchId`); services take `user: AuthUser`.
- **Audit:** every write ends with ONE `this.audit.log(tx, {...})` inside its transaction (no transaction → open one).
- **Transactions:** never `Promise.all` on a `tx` (one pg connection; await one after the other); `Promise.all` on `this.prisma` is fine. Status changes = ONE conditional `updateMany` (count 0 → 404 vs 409 INVALID_STATUS). Warehouse locks in id order with `FOR NO KEY UPDATE`.
- **Dates:** "today" for a business date only from `src/utils/clock.ts` (`cairoDate`, `todayDate`, `now()`); timestamps stay real time.
- **Users:** never return `password` (`safeUserSelect`); passwords only through `hashPassword`.
- **Static GET routes** (`@Get('x')`) before `@Get(':id')` in each controller.
- **Migrations:** `npx prisma migrate dev --name <name>`, committed; enum values only ADDED; a rename is a hand-written `RENAME`; new default-role keys = an append in a NEW data migration + the key at the END of the role's list in `DEFAULT_ROLES`.
- **Docs:** every endpoint / DTO / response change updates its `doc/weekN/*.txt` in the same commit, describing the REAL behavior; `requests.http` keeps the big tests and the samples.

## Modules (one line each; details: `doc/ARCHITECTURE.md` §3.5.N)

Permission groups (`src/utils/permissions/permissions.ts`): البيانات الأساسية · المخزن · المشتريات · المبيعات · حركة المخزن · الحسابات · التقارير · الأسطول · الصيانة · الموارد البشرية · الإدارة · خاصة (102 keys, 12 groups). Dropdown GETs (branch, inventory, categories, item-unit, currency, settings) are `@AnyUser()`. Who may call what: `doc/week5/permissions.txt` (275 endpoints).

| § | Module | Route prefix | Permissions (group) |
|---|---|---|---|
| 3.5.1 | `branch` | `/branch` | `branches.manage` (البيانات الأساسية) |
| 3.5.2 | `inventory` (warehouses) | `/inventory` | `warehouses.manage` (البيانات الأساسية) |
| 3.5.3 | `categories` | `/categories` | `products.manage` (البيانات الأساسية) |
| 3.5.4 | `item-unit` | `/item-unit` | `products.manage` (البيانات الأساسية) |
| 3.5.5 | `products` | `/products` (+ `/:id/image`, Week 8; `PATCH /tax-percent`, Week 9) | `products.view / manage` (البيانات الأساسية) |
| 3.5.6 | `product-inventory` | `/product-inventory` | `stock.view / stock.adjust` (المخزن) |
| 3.5.7 | `customer` | `/customer` | `customers.view / manage` (البيانات الأساسية) |
| 3.5.8 | `supplier` | `/supplier` | `suppliers.view / manage` (البيانات الأساسية) |
| 3.5.9 | `employees` | `/employees` | `employees.view / manage` (البيانات الأساسية); `/:id/statement` = `reports.accounts` or `reports.fleet`; `/:id/salary` (Week 11) = `payroll.view / create` |
| 3.5.10 | `users` | `/users` | `users.manage` (الإدارة) |
| 3.5.11 | `auth` | `/auth` | public login, `@AnyUser` me / password |
| 3.5.12 | `roles` | `/roles`, `/permissions` | `roles.manage` (الإدارة) |
| 3.5.13 | `currency` | `/currency` | `currencies.manage` (البيانات الأساسية) |
| 3.5.14 | `product-units` | `/products/:id/units`, `/product-units` | `products.view / manage` (البيانات الأساسية) |
| 3.5.15 | `stock` | `/stock-movements` | `stock.view` (المخزن) |
| 3.5.16 | `purchase-quotations` | `/purchase-quotations` | `purchase-quotations.*` (المشتريات) |
| 3.5.17 | `purchase-invoices` | `/purchase-invoices` | `purchase-invoices.*` (المشتريات) |
| 3.5.18 | `purchase-returns` | `/purchase-returns` | `purchase-returns.*` (المشتريات) |
| 3.5.19 | `sales-quotations` | `/sales-quotations` | `sales-quotations.*` (المبيعات) |
| 3.5.20 | `sales-invoices` | `/sales-invoices` | `sales-invoices.*` (المبيعات) |
| 3.5.21 | `sales-returns` | `/sales-returns` | `sales-returns.*` (المبيعات) |
| 3.5.22 | `stock-transfers` | `/stock-transfers` | `stock-transfers.*` (حركة المخزن) |
| 3.5.23 | `stock-counts` | `/stock-counts` | `stock-counts.*` (حركة المخزن) |
| 3.5.24 | `accounts` | `/accounts` | `accounts.view / manage`, `reports.accounts` (الحسابات) |
| 3.5.25 | `journal` | `/journal-entries` | `journal-entries.*` (الحسابات) |
| 3.5.26 | `vouchers` | `/receipt-vouchers`, `/payment-vouchers` | `receipt-vouchers.*`, `payment-vouchers.*` (الحسابات) |
| 3.5.27 | `audit` | `/audit-logs` | `audit.view` (الإدارة) |
| 3.5.28 | `settings` | `/settings` | `@AnyUser` GET, `settings.manage` (الإدارة) |
| 3.5.29 | `import` | `/import` | `import.run` (الإدارة) |
| 3.5.30 | `reports` | `/reports` | `reports.daily / sales / purchases / stock` (التقارير), `reports.accounts` (الحسابات), `reports.fleet` (الأسطول: `fleet-costs / fleet-alerts / fleet-drivers`), `reports.service` (التقارير: `scrap-rate / maintenance`) |
| 3.5.31 | `dashboard` | `/dashboard` | `dashboard.view` (التقارير) |
| 3.5.32 | `system` | `/health` (public), `/system` | `backup.manage` (الإدارة) |
| 3.5.33 | `vehicles` | `/vehicles`, `/vehicle-documents` | `vehicles.view / manage` (الأسطول) |
| 3.5.34 | `numbering` | (no routes) | `NumberingService.next()` |
| 3.5.36 | `vehicle-expenses` | `/vehicle-expenses` | `vehicle-expenses.*` (الأسطول) |
| 3.5.37 | `vehicle-days` | `/vehicle-days` | `vehicle-days.*` (الأسطول) |
| 3.5.38 | `cash-transfers` | `/cash-transfers` | `cash-transfers.*` (الحسابات) |
| 3.5.39 | `scrap-notes` | `/scrap-notes` | `scrap-notes.*` (المخزن) |
| 3.5.40 | `maintenance-orders` | `/maintenance-orders` | `maintenance.*` (الصيانة) |
| 3.5.41 | `purchase-costs` | `/purchase-costs` (+ `/summary`) | `purchase-costs.*` (المشتريات) |
| 3.5.42 | `attendance` | `/attendance` (+ `/summary`) | `attendance.view / manage` (الموارد البشرية) |
| 3.5.43 | `employee-adjustments` | `/employee-adjustments` | `attendance.view / manage` (الموارد البشرية) |
| 3.5.44 | `employee-advances` | `/employee-advances` | `payroll.*` (الموارد البشرية) |
| 3.5.45 | `payroll` | `/payrolls` (+ `/:id/recalculate / post / cancel`) | `payroll.*` (الموارد البشرية) |

Special keys (خاصة): `cost.view` (sees the cost keys), `branches.all` (no branch scope). The system administrator (`role-superadmin`, `isSuperAdmin`) passes everything.

## Frontend change files + Changes to previous weeks (full text: `doc/ARCHITECTURE.md` §5.14, §7, §8)

- Every task that changes something the frontend sees updates the current FRONTEND file in the same commit: now `doc/FRONTEND_WEEK11_READ_FIRST.txt` (bump its "Last update" line; the Week 3 - 10 files stay as they are, don't add to them; the Week 1 / 2 ones were deleted on purpose, don't recreate them).
- Every change of OLD behavior (an endpoint / rule / response of an earlier week) = ONE entry `0.N` in PART 0 of that file (screen, request, BEFORE / AFTER with the exact body, what the frontend must do, a suggested Arabic message).
- Every change to something of an EARLIER week (docs of older weeks, README, CLAUDE.md, an old module, model, enum, test) = an entry in `doc/week11/CHANGES_TO_PREVIOUS_WEEKS.txt` (section "Task N", or "Task N: none"; bump its "Last update"); it does not replace PART 0.
- A new week starts a new FRONTEND file + a new `doc/weekN/CHANGES_TO_PREVIOUS_WEEKS.txt`, linked from `README.md` and `doc/weekN/00-overview.txt`.

## Current status

**Weeks 1 - 5:** finished and merged into `main` (logs: `doc/PROJECT_HISTORY.md`). The four big tests end at: brush 218 @ 10.6818 (W2-16), Maadi 145 / Nasr City 24 (W3), trial balance 12,730.52 (W4-22), 15,050.40 = 15,050.40 and Maadi 73 (W5-23), integrity ok (W5-24).

**Week 6 (reports, dashboard, delivery; `doc/week6/Week_6_Tasks.pdf`):** Tasks 1 - 9 done on `dev` (setup, e2e, daily, sales / purchases, stock, financial statements + VAT, aging + Dashboard, backup + `/health`, Windows install). **Task 9 fix** (first real install, after Week 7 Task 5): `install.ps1` wrote `.env` inside its comment line (in PowerShell the comma binds tighter than `+`: every array element built with an operator goes in `( )`); now `install.ps1` checks `.env` with `scripts/check-env.js` (bundled node.exe + the app's dotenv, key names only) before creating the service; a failure after `.env` → finish by hand, `doc/INSTALL_AR.md` §9 (ARCHITECTURE §2, week6 CHANGES "Task 9 fix"). **Tasks 10 (update with one command) and 11 (docs + the big test) were postponed for the fleet: they start when the owner asks, after Week 7 is merged; until then don't touch the installer.** The 20 decisions and 7 rules of Week 6: `doc/week6/00-overview.txt` (and `doc/PROJECT_HISTORY.md`).
## Week 11 progress

- The task list is `doc/week11/Week_11_Tasks.pdf` (3 prompts: الموارد البشرية والرواتب, HR and payroll; Prompts 1 and 2 = two parts, one commit each). **Done on `dev`: Prompt 1** (setup, salary data, attendance, adjustments; advances) **and Prompt 2** (the payroll: calculation, draft, recalculate; post, cancel, month lock). **Next: the owner's review, then Prompt 3 (docs, week11flow, the big test).** **Week 6 Tasks 10 and 11 stay postponed; don't touch the installer.**
- The idea: attendance = the EXCEPTIONS only (no row = present); bonuses / penalties per month; advances EA (1107) taken back in installments; the payroll PY of a branch + month, posting = paying: 5208 Dr / 2103 + 1107 (per employee) + cash Cr. The whole schema is in ONE migration `week11_hr`.
- Counts: 102 permissions (roles 100 / 68 / 14 / 15 / 11), 37 default accounts (acc-2103 SOCIAL_INSURANCE_PAYABLE, acc-5208 SALARIES; 25 system keys), 275 endpoints. A month is its 1st in the DB and "2026-11" in the API (`src/utils/document/month.ts`).
- A payroll DRAFT never changes by itself (`/recalculate`); the post computes again and refuses any difference (`sameLines`); its number takes the MONTH's year. An advance's `deducted` / `remaining` and the month lock are never stored: both read the POSTED payrolls.
- **Owner decisions in Prompt 2:** an employee's branch can't change (PATCH `branchId` → 400; moving employees is postponed, so no branch-change rule); `GET /audit-logs` shows the salary values of an Employee as `***` without `payroll.view`.
- Story end: EA-1 1,500 · PY-1 cancelled · PY-2 4,431.87 = 250 + 500 + net 3,681.87 · أحمد owes 1,000 · بنك مصر 813.13 · cash 2,992.56 · trial balance 24,664.11 · JE-2026-000049.
- Docs: the 14 decisions, the formula + the story `doc/week11/00-overview.txt`; the API `hr.txt`, `payroll.txt`; `doc/FRONTEND_WEEK11_READ_FIRST.txt` (PART 0 0.1 - 0.8, PARTS 1 - 4).
- Tests: e2e 238 + 1 skipped (W11-0 … W11-11), `npm test` 342. The MORE EXAMPLES comments of `requests.http` are the numbers right after W10-11 (without Week 11) until Prompt 3.

## Week 10 progress

- The task list is `doc/week10/Week_10_Tasks.pdf` (5 tasks: مصاريف الشراء, landed cost). **All 5 tasks done** on `dev`. **Next: the owner's review, then merge `dev` into `main`.** **Week 6 Tasks 10 and 11 stay postponed; don't touch the installer.**
- The idea: ONE new document LC (`PurchaseCost`, module `purchase-costs` §3.5.41, 8 endpoints) on ONE posted purchase invoice; its amount is spread over the invoice's STOCK lines (`allocate`: VALUE = stockUnitCost × baseQuantity, QUANTITY = baseQuantity, spreadByWeight in line-id order) and SAVED on every save. Post: the part still in the warehouse (`onHandShare` = product of balanceAfter / balanceBefore over the movements out after the line's PURCHASE movement) raises the average (`StockService.addCost`, 1104), the rest → 5101 (`buildPurchaseCostEntry`). Cancel: what is still there comes off (`removeCost`), the reversal's rest → 5102.
- Old modules: a purchase invoice with a POSTED LC can't be cancelled (400 field status); supplier delete / opening lock count non-DRAFT LCs; ONE purchase invoice's answers have `landedCost`, `lines[].landedCost / landedUnitCost` (computed when read, POSTED only, `withLandedCost`); integrity counts LC. VAT / sales reports, item card: no code.
- **Owner decision:** `?supplierId` of `GET /purchase-costs/summary` = the purchase INVOICE's supplier; of the list = the payee.
- Old numbers changed in the week: ONLY the permission counts (92 → 96; roles 94 / 63 / 14 / 15 / 11) and the COST_FIELDS spec list. 250 endpoints, 35 accounts, one migration `week10_landed_cost`.
- Docs: the 12 decisions + the story `doc/week10/00-overview.txt`; the rules `landed-cost.txt`; the API `purchase-costs.txt`; the story with real answers `week10flow.txt`; `doc/FRONTEND_WEEK10_READ_FIRST.txt` (PART 0 0.1 - 0.8, PARTS 1 - 5). Story end: LC-2 250 = 92.50 + 157.50 · Maadi معجون 30 @ 25, كهربائية 1 @ 437.5, فرشة 34 · الأمل 2,762.25 · cash 4,492.56 · trial balance 24,414.11 · JE-2026-000045.
- Tests at the end: e2e 226 + 1 skipped (W10-0 … W10-11), `npm test` 304. `requests.http`: "WEEK 10 - THE BIG TEST" = the e2e; the MORE EXAMPLES (Weeks 2 - 10) run after W10-11 (comments = that run). Task logs: `doc/PROJECT_HISTORY.md` "Week 10 progress".

## Week 9 progress

- The task list is `doc/week9/Week_9_Tasks.pdf` (5 tasks: the tax per product and per document line, الضريبة لكل صنف). **All 5 tasks done** on `dev`. **Week 6 Tasks 10 and 11 stay postponed; don't touch the installer.**
- The idea: the rate lives on `Product.taxPercent` and on every document LINE (`line.taxPercent`, a snapshot); the header's rate = the common rate or null; the totals = `calcDocumentTotals` (net spread over the rates ascending, the last takes the rest); `taxes` in every one-document answer (never stored); reports split by the line rate groups (`spreadTax`, `vat-report.ts`: `exemptAmount`, `exemptSales` / `exemptPurchases`, `byRate`). **No old number changed, not even a count** (permissions 92, accounts 35, 242 endpoints). Owner's PATCH rule (corrects the PDF, all 6 documents): with lines → line → header sent now → the STORED header (if not null, `patchHeaderRate`) → product; without lines → the stored line rates (a header rate sent: every line takes it). A linked return line = its invoice line's rate.
- Docs: the 12 decisions + the story `doc/week9/00-overview.txt`; the rules + examples `doc/week9/tax-per-line.txt`; the story with real answers `doc/week9/week9flow.txt`; `doc/FRONTEND_WEEK9_READ_FIRST.txt` (PART 0 0.1 - 0.15 + checklist, PARTS 1 - 5). Story end: SI-8 1,106.56 · SR-3 693.31 · الأمل 413.25 · PI-2 1,033.60 · trial balance 22,002.65 · Maadi فرشة 34, معجون 40 @ 23.5, كهربائية 4 @ 390.
- Tests at the end: e2e 214 + 1 skipped (W9-0 … W9-11), `npm test` 242. `requests.http`: "WEEK 9 - THE BIG TEST" = the e2e; its MORE EXAMPLES: see Week 10. Task logs: `doc/PROJECT_HISTORY.md` "Week 9 progress".

## Week 8 progress

- The task list is `doc/week8/Week_8_Tasks.pdf` (5 tasks: after-sales service; all done). **ONE task per request**: read section 0, section 1 and that task only. If something is unclear or conflicts with the code, STOP and ask. Tasks 2 and 3 are the most dangerous (the owner reviews each before the next). **Week 6 Tasks 10 and 11 stay postponed: the owner decides when; don't touch the installer.**
- The idea: nothing is a separate system. A damaged-goods warehouse = a normal `Inventory` (`isDamaged`), a bank = a cash account under acc-1102, an out-of-warranty repair = a normal sales invoice. New documents: CT (cash transfer), SW (scrap note), MO (maintenance order). The 18 decisions, the story and the accounts: `doc/week8/00-overview.txt`.
- Tasks: 1 setup (the whole schema in ONE migration `week8_service`, 3 accounts, 13 permissions) + product image + `cash-transfers` (W8-0 … W8-4); 2 damaged goods: damaged warehouse, `SalesReturn.condition`, `scrap-notes` (no steps of its own); 3 `maintenance-orders` (W8-5 … W8-18); 4 scrap rate + maintenance reports (W8-19 … W8-23); 5 docs + `week8flow.txt` + the big test. Tasks 2 - 4 have NO migration. 28 new endpoints (213 → 241). Story end: بنك مصر 4,495.00 · cash 4,742.56 · النور 1,050.40 · scrap 421.36 · warranty 400.00 · trial balance 19,871.80.
- **Done**: all 5 tasks + the fix after Task 4. 241 endpoints at the end of Week 8, 92 permissions, 35 default accounts; e2e 202 + 1 skipped; story end as above (W8-23: the inventory difference Maadi 0.02, total 0.01). Owner decisions: NO customerId on the 5104 line (customerId on 1103 only); the reports' past ids = `assertHistoryId`; `?supplierId` of the scrap rate = only that supplier's scrapped products; another branch's invoice can't be linked to an order (403); the scrap rate = STOCK products only; `DELETE /inventory/:id` refused while the warehouse has stock (400 field id). The corrections to the PDF: `doc/week8/00-overview.txt`; the story: `doc/week8/week8flow.txt`. Merged into `main`. Log: `doc/PROJECT_HISTORY.md` "Week 8 progress".
- Accounts by id, never by code: acc-5103 الهالك والتالف (SCRAP_EXPENSE), acc-5104 مصروفات الضمان (WARRANTY_EXPENSE), acc-5207 مصروفات بنكية (BANK_CHARGES).

## Week 7 progress

(Finished; the current week is Week 11, above.)

- The task list is `doc/week7/Week_7_Tasks.pdf` (5 tasks: the fleet, الأسطول = العربيات). Do **ONE task per request**: read section 0, section 1 and that task only (in Arabic; each task ends with the exact prompt). If something is unclear or conflicts with the code, ask before guessing. Tasks 2 (the new entry links + `JournalService.assertLines` + the sales-invoice cash box: touches every entry) and 3 (the vehicle day + the settlement with the driver) are the most important: the owner reviews them line by line. **Week 6 Tasks 10 (update) and 11 (docs + big test) come after Week 7 is reviewed and merged: until then don't do them, don't touch the installer.**
- **The most important idea:** the fleet is NOT a separate system. A vehicle = an `Inventory` (its warehouse) + an `Account` (its custody, a cash leaf under 1106). Loading = a stock transfer, selling = a sales invoice from the van's warehouse, collecting = a receipt voucher on the custody, the count = a stock count. New: the vehicles register (Task 1), the vehicle expense VX (Task 2), the vehicle day VD (Task 3), the reports (Task 4). Stock and entries only through `StockService` / `JournalService`.
- Tasks: 1 setup (ALL the week's schema in ONE migration `week7_fleet` + the 7 accounts + the 11 permissions) + `vehicles` (W7-0 … W7-4), 2 the new entry links (employeeId on 1107, vehicleId on expense lines, the van's custody as the cash box of its sales invoices / returns: `documentCashAccountId`) + `vehicle-expenses` (W7-5 … W7-9), 3 `vehicle-days` (W7-10 … W7-21), 4 fleet reports + the employee statement (W7-22 … W7-30), 5 docs + `week7flow.txt` + the whole big test. Tasks 2 - 4 have NO migration. 28 new endpoints (185 + 28 = 213). Story end: custody 0.00 · سعيد 0.00 · workshop 450.00 · النور 309.40 · الشفاء 559.52 · cash 9,071.56 · trial balance 16,309.80 = 16,309.80 · Maadi brush 48 · van cost 1,490.00 · 12.50 L/100 km.
- **Small edits after the Week 7 frontend test** (custody of a day hides same-day cancelled pairs, `balance` on `GET /employees`, use the account ids): `doc/week7/SMALL_EDITS_AFTER_WEEK7.txt`.
- **Done**: all 5 tasks, merged into `main`.
- **How to run the e2e:** `docker compose up -d db`, `DATABASE_URL_TEST` in `.env` (see "Run"), `npm run test:e2e` → 238 steps green + 1 skipped since Week 11 Prompt 2 (231 after Prompt 1, 226 after Week 10 Task 4, 223 after Task 3, 217 after Task 2, 215 after Task 1, 214 at the end of Week 9, 202 at the end of Week 8, 169 at the end of Week 7; W6-20, the real backup: only with `E2E_BACKUP=1`). By hand: `requests.http`, "WEEK 2 - THE BIG TEST" … "WEEK 11 - THE BIG TEST" in order on an EMPTY database, then every MORE EXAMPLES (Weeks 2 - 10) to the end of the file (they run after W10-11 and undo themselves; their comments are the numbers of that run).
  - Task 1 setup + vehicles (migration `week7_fleet`: the whole schema of the week, the 7 accounts → 32 default accounts / 20 system keys, the 11 permissions → 79 in 10 groups, roles 77 / 48 / 11 / 12 / 8; module `vehicles` (9 endpoints, 194 in all); the old-module protections of the van's warehouse / custody / driver; e2e W7-0 … W7-4). Full log: `doc/PROJECT_HISTORY.md` "Week 7 progress".
  - Task 2 the journal's new links (employeeId on 1107, vehicleId on expense lines, `documentCashAccountId`), vouchers' party EMPLOYEE, `employeeBalance`, module `vehicle-expenses` (VX, 7 endpoints, 201 in all); e2e W7-5a … W7-9: custody 500.00, workshop 450.00, cash 8,150.88, trial balance 15,500.40, last entry JE-2026-000021.
  - Task 3 module `vehicle-days` (VD, 8 endpoints, 209 in all): open / summary / deliveries / close = the settlement entry (`buildVehicleDayEntry`) / cancel; `custodyBalance()` in `balances.ts`; e2e W7-10 … W7-21: JE-2026-000028 = 920.68, custody 0.00, سعيد 20.68 on 1107, cash 9,050.88, trial balance 16,309.80. No cost key in a day's summary, ever.
  - Task 4 fleet reports (`FleetReportsService`: `/reports/fleet-costs / fleet-alerts / fleet-drivers`; the PURE `fleet-costs.ts` = km + "fill to fill") + `/employees/:id/statement` + `balance` on `/employees/:id` (4 endpoints, 213 in all); `salesTrade` has a warehouse filter; e2e W7-22 … W7-30: 1,490.00 / km 240 / 12.50 / 6.21, 3 alerts, سعيد 0.00, trial balance 16,309.80 (169 e2e steps + 1 skipped).
  - Task 5 docs only: `doc/week7/week7flow.txt`, `requests.http` "WEEK 7 - MORE EXAMPLES" (ex7*) + the comments of every older MORE EXAMPLES rewritten for a run after W7-30, every Week 7 doc checked against the code.
- **Owner decision during Task 1 (rule 7):** besides the permission counts, an old test that counts the DEFAULT CHART itself (number of accounts, of system keys, of children of acc-11 / acc-52) changes the same way (W4-1 25 → 32, comment "25 before Week 7 Task 1"; logged in CHANGES). Any other old number that changes (a balance, a trial-balance total or line, a stock number, a document code, an entry number) = stop and ask.
- **The 20 decisions of Week 7** (taken by the owner; don't change them without asking): `doc/week7/00-overview.txt`; its 7 rules: "Rules" above.

## Postponed — do NOT implement unless asked

This is the only list of known gaps / planned work. Don't add these notes anywhere else.

**Before delivery / production**
- Review the suggested Arabic messages in `doc/**` with a native speaker.

**Products and stock**
- ASSEMBLY item type (تجميعي): not supported, waiting for the client's decision.

**Later weeks (planned, not bugs)**
- Not in Week 3 (decided): sales returns without an invoice; two-step transfers (in transit); cancelling a stock count; price levels per customer.
- Not in Week 7 (decided, don't open them): GPS; a driver mobile app; depreciation of vehicles; spare parts from the company's stock to a vehicle; vehicle rent contracts; input VAT on vehicle expenses; a fleet part in the Dashboard; a custody per driver instead of per vehicle; linking the sales invoice itself to a vehicle; more than 99 vehicles (2-digit custody code under 1106).
- Not in Week 8 (decided, don't open them): the broken unit into stock on a replacement; SMS; serial numbers in stock; technician commission; supplier warranty claims; a workshop for anyone; cheques; bank reconciliation; more than one image per product; thumbnails.
- Not in Week 9 (decided, don't open them): a price that includes the tax; more than one tax on a line (table tax); a fully exempt customer (use 0% lines); the ETA tax type / code per line.
- Not in Week 10 (decided, don't open them): a tax on the cost lines; costs in a foreign currency; one cost document on several invoices; allocation by weight / volume; the share of goods moved to another warehouse before the costs (→ 5101); estimated costs before the real bill.
- Not in Week 11 (decided, don't open them): moving an employee to another branch; the company's insurance share / insurance as a percentage; income tax; a fingerprint device or clock-in / out times; leave balances, end of service; accruing salaries and paying later; taking a shortage from the salary automatically.
- Week 6 Tasks 10 (update with one command) and 11 (docs + the whole big test): postponed; the owner decides when.

**Design decisions (not bugs, keep them)**
- Ids in the URL path / query (`?branchId=`) return 404 NOT_FOUND for missing or deleted rows; ids in the body return 400 DOES_NOT_EXIST. The Week 6 reports and the Dashboard follow it too (owner decision in Week 6 Task 1), except that their past filters (`userId`, `customerId`, `supplierId`, `productId`, `categoryId`) accept a deleted id (Task 4 fix, see Week 6 progress).
- `NumberingService.next()` takes the year in UTC: always pass the document date (a `@db.Date`), never `new Date()`.


## Where to read more

- `doc/ARCHITECTURE.md`: every module's routes, rules, messages, helpers, formulas; the long Architecture / Conventions / Database text; Run details, the Windows install, the e2e harness (table of contents at the top).
- `doc/PROJECT_HISTORY.md`: the task-by-task logs of Weeks 2 - 11 (what each task changed, the test numbers, commit notes) and the original decisions / rules of Weeks 2 - 6.
- `doc/weekN/00-overview.txt`: the decisions, rules, modules and story of each week (`doc/week7/00-overview.txt` = the fleet, `doc/week8/00-overview.txt` = after-sales service, `doc/week9/00-overview.txt` = the tax per line, `doc/week10/00-overview.txt` = the landed cost, `doc/week11/00-overview.txt` = HR and payroll).
- `doc/weekN/*.txt`: the module docs for the frontend (exact requests, answers, errors); `doc/weekN/weekNflow.txt`: each finished week's big test step by step (`doc/week10/week10flow.txt` = the landed cost, the newest).
- `doc/FRONTEND_WEEK11_READ_FIRST.txt`: what changed for the frontend this week (PART 0 first); `doc/week11/CHANGES_TO_PREVIOUS_WEEKS.txt`: every change to an earlier week.
- `doc/week5/permissions.txt`: the permission of every endpoint (generated); `doc/INSTALL_AR.md`: the client install guide; `README.md`: how to run.
- Task lists (Arabic; one task per request): `doc/week2/Week 2 Tasks.pdf`, `doc/week3/Week 3 Tasks.pdf`, `doc/week6/Week_6_Tasks.pdf`, `doc/week7/Week_7_Tasks.pdf`, `doc/week8/Week_8_Tasks.pdf`, `doc/week9/Week_9_Tasks.pdf`, `doc/week10/Week_10_Tasks.pdf`, `doc/week11/Week_11_Tasks.pdf` in the repo; the Week 4 / Week 5 PDFs (`doc/week4/Week 4 Tasks.pdf`, `doc/week5/Week 5 Tasks.pdf`) are not committed.
