# DrBa7r ERP: Backend API

ERP backend built with **NestJS 11**, **Prisma 7** and **PostgreSQL**. It covers branches, warehouses, products, product units, stock (item card), currencies, customers, suppliers, employees and users, with JWT login.

> **There is no deployed server.** Everyone runs the backend on their own machine with Docker and uses **http://localhost:3000**.
> The `main` branch is always the version the frontend uses. New work happens on `dev` and is merged into `main` after review.

---

## Run the backend locally (for the frontend developer)

### 0. Install Docker (once)

- **Windows / Mac:** install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and open it. It must be running whenever you use the backend.
- **Linux:** install Docker Engine plus the Compose plugin.

Check that it works:

```bash
docker --version
docker compose version
```

### 1. First time

```bash
git clone https://github.com/xxmazenxx21/DrBa7r_ERp.git
cd DrBa7r_ERp
git checkout main
docker compose up -d --build
```

The first run takes a few minutes (it downloads images and installs packages). This one command:

1. starts the **PostgreSQL** database (service `db`)
2. builds and starts the API (service `api`)
3. creates or updates all database tables (migrations run automatically on every start)
4. creates the first admin user, **only if the database has no users yet**
5. writes the missing journal entries of old documents (the retroactive backfill; once done it creates nothing)
6. serves the API on **http://localhost:3000**

Check that it's running:

```bash
docker compose ps            # "db" and "api" should be running ("db" also healthy)
docker compose logs -f api   # wait for "Nest application successfully started" (Ctrl+C to exit the logs)
```

### 2. After each backend update

When the backend developer says `main` was updated:

```bash
cd DrBa7r_ERp
git checkout main
git pull origin main
docker compose up -d --build
```

- `--build` is required: it rebuilds the API with the new code.
- New database migrations are applied automatically when the API starts. **Your existing data is kept.**
- The admin user is created only if there are no users at all, so your current users and passwords don't change.
- Then read the newest `doc/FRONTEND_*` file (see [API documentation](#api-documentation-for-the-frontend)).

### 3. Log in

| Base URL                | username | password   | role                                        |
|-------------------------|----------|------------|---------------------------------------------|
| `http://localhost:3000` | `admin`  | `admin123` | `role-superadmin` (مدير النظام: every permission) |

```bash
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"admin123"}'
```

The response looks like `{ "message": "Logged in successfully", "data": { "access_token": "...", "user": { "id", "username", "branchId", "role": { "id", "name", "isSuperAdmin" }, "permissions": [...] } } }`. Send `data.access_token` on every other request:

```
Authorization: Bearer <access_token>
```

> Since Week 5 **every endpoint needs a permission** of the user's role (the table: [`doc/week5/permissions.txt`](doc/week5/permissions.txt)). The `admin` user (role `role-superadmin`) passes all of them; another user gets `403 Forbidden` where its role lacks the permission. The token lasts **12 hours** (`JWT_EXPIRES_IN`); after that, or when the user is deleted, every request answers `401` and you log in again. `GET /auth/me` returns the logged-in user.

There is **no signup** any more (`POST /auth/signup` was removed in Week 5). Create more users with `POST /users` as `admin` (see [`doc/week1/users.txt`](doc/week1/users.txt)).

### 4. See the logs

```bash
docker compose logs -f api   # the API (errors, migrations, startup)
docker compose logs -f db    # the database
```

### 5. Stop

```bash
docker compose down
```

This stops and removes the containers. **Your data is kept** (it lives in the Docker volume `pgdata`). Start again with `docker compose up -d`.

### 6. Reset the database to empty

> ⚠️ **This deletes ALL your local data** (every product, stock, user…). It can't be undone.

```bash
docker compose down -v
docker compose up -d --build
```

`-v` deletes the database volume. On the next start the tables are created again (migrations) and the `admin` / `admin123` user is created again.

### 7. Backups and restore

The API takes a backup of the database **by itself** every day (1 minute after it starts, then every hour if today's backup is missing) into **`./backups`** of the project folder: `drba7r-YYYY-MM-DD-HHmm.dump` (Cairo time; ignored by git). It keeps the last 30 days + the first backup of each of the last 12 months. The admin sees them in the backup screen (`GET /system/status`, `GET / POST /system/backups`, permission `backup.manage`); `GET /health` (no token) says whether the API and its database answer. Details: [`doc/week6/system.txt`](doc/week6/system.txt).

To put a backup back (it **replaces the whole database**; it asks you to type `YES` and first saves the current database as `backups/safety-before-restore-….dump`):

```bash
scripts/restore.sh backups/drba7r-2026-12-08-0300.dump
```

Then open `GET /accounts/integrity` as the admin: it must say `"ok": true`.

### Everyday commands

| What                                  | Command                                                            |
|---------------------------------------|--------------------------------------------------------------------|
| Start                                 | `docker compose up -d`                                             |
| Update to the latest `main`           | `git pull origin main` then `docker compose up -d --build`         |
| See API logs                          | `docker compose logs -f api`                                       |
| Restart only the API                  | `docker compose restart api`                                       |
| Stop (keeps data)                     | `docker compose down`                                              |
| **Delete everything, including data** | `docker compose down -v`                                           |

---

## Configuration (optional)

Everything works with the defaults. To change them, create a `.env` file next to `docker-compose.yml`. Copy `.env.example` as a starting point:

```bash
cp .env.example .env
```

| Variable            | Default                   | Meaning                           |
|---------------------|---------------------------|-----------------------------------|
| `API_PORT`          | `3000`                    | Port of the API on your machine   |
| `DB_PORT`           | `5433`                    | Port of Postgres on your machine  |
| `POSTGRES_USER`     | `erp`                     | Database user                     |
| `POSTGRES_PASSWORD` | `erp_password`            | Database password                 |
| `POSTGRES_DB`       | `erp`                     | Database name                     |
| `JWT_SECRET`        | `change_me_in_production` | Secret used to sign login tokens. **Required**: without it (or empty) the API refuses to start. Use a long random value outside your machine. |
| `JWT_EXPIRES_IN`    | `12h`                     | How long a login token lasts (`12h`, `30m`, `7d`, or a number of seconds) |
| `ADMIN_USERNAME`    | `admin`                   | First admin's username            |
| `ADMIN_PASSWORD`    | `admin123`                | First admin's password            |

Then run `docker compose up -d --build` again. If you change `API_PORT`, the base URL changes too (e.g. `http://localhost:3001`).

> `ADMIN_USERNAME` / `ADMIN_PASSWORD` only apply when the database has **no users yet**. To use them on an existing database, reset it (step 6). That deletes all data.

### Connect to the database (optional)

You can use pgAdmin, DBeaver, TablePlus or another database tool:

```
Host: localhost   Port: 5433   User: erp   Password: erp_password   Database: erp
```

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `port is already allocated` | Another app is using port 3000 or 5433. Set `API_PORT=3001` or `DB_PORT=5434` in `.env`, then run `docker compose up -d`. |
| `Cannot connect to the Docker daemon` | Docker Desktop isn't running. Open it and try again. |
| API keeps restarting | Run `docker compose logs api` to see the error. |
| A new endpoint returns 404 after `git pull` | You forgot `--build`. Run `docker compose up -d --build`. |
| Login returns 401 | Check the username and password. If you changed `ADMIN_*` after the first run, see the note in Configuration. |
| A request returns 403 `FORBIDDEN` | Your user's role lacks that endpoint's permission (see [`doc/week5/permissions.txt`](doc/week5/permissions.txt)). Log in as `admin`, or give the role the permission. |
| Every request suddenly returns 401 | The token expired (12 hours by default) or the user was deleted. Log in again. |
| API refuses to start: `JWT_SECRET is missing or empty` | Set `JWT_SECRET` in `.env` (local runs) or in the environment. Docker Compose has a default. |
| Want a completely fresh start | Step 6: `docker compose down -v`, then `docker compose up -d --build`. |
| `GET /accounts/integrity` fails on an old local database | Entries written before the "cancel entries take inventory from the cancel movements" fix (Week 4) are not corrected. If `GET /accounts/integrity` fails on an old local database, reset it with `docker compose down -v` (then `docker compose up -d --build`). |

---

## Install on a client's Windows laptop

The client never installs Node or Docker: they get **one zip** and an admin runs one command; the system then runs as the Windows service `DrBa7r` that starts with Windows (Docker stays for development). The full guide, in Egyptian Arabic, for the person who installs: [`doc/INSTALL_AR.md`](doc/INSTALL_AR.md).

1. Build the frontend (its repo): `VITE_API_URL=http://localhost:3000 npm run build` → `dist/`.
2. Build the zip **on Windows x64** (bcrypt and the Prisma engines are per OS): `npm run release -- -FrontendDir <frontend>\dist` → `release\drba7r-<version>-win-x64.zip` (app, portable Node 22, WinSW, `installer\*.ps1`, the frontend, `VERSION`).
3. On the laptop, PowerShell **as Administrator**, from the extracted zip, with the PostgreSQL 17 installer from EDB:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\installer\install.ps1 -PostgresInstaller C:\DrBa7r-setup\postgresql-17.6-1-windows-x64.exe -AdminUsername owner -BackupCopyDir "D:\DrBa7r-backups"
   ```
   It installs everything into `C:\DrBa7r` (`config\.env` readable by Administrators only, read back with the app's own reader `scripts/check-env.js` before the service is created), opens `http://localhost:8080`, and refuses to run again on an installed machine. If it fails after writing `config\.env`, don't run it again: finish by hand with `doc/INSTALL_AR.md` §9.
4. Afterwards: `C:\DrBa7r\installer\backup-now.ps1`, `restore.ps1 -File <dump>`, `uninstall.ps1` (removes the service only). Logs: `C:\DrBa7r\logs`.

The service runs `scripts/start.js`: it loads the env file and does what the Dockerfile's CMD does (migrations → admin seed → journal backfill → API), plus the frontend's static build on `WEB_PORT` when `FRONTEND_DIR` is set.

---

## API documentation (for the frontend)

> **Frontend, read in this order:**
> 000000. Week 11 (الموارد البشرية والرواتب: salary data, attendance, bonuses / penalties, advances, the payroll; all 3 prompts done, waiting for the review):
>    [`doc/FRONTEND_WEEK11_READ_FIRST.txt`](doc/FRONTEND_WEEK11_READ_FIRST.txt): what is new / changed in Week 11 (PART 0 = changes to screens you already built; its top says the reading order)
>    [`doc/week11/00-overview.txt`](doc/week11/00-overview.txt): the Week 11 plan: why, the 14 decisions, the formula, the worked example, the story
>    ([`doc/week11/CHANGES_TO_PREVIOUS_WEEKS.txt`](doc/week11/CHANGES_TO_PREVIOUS_WEEKS.txt): every change Week 11 makes to Week 1–10 modules and docs)
>    [`doc/week11/week11flow.txt`](doc/week11/week11flow.txt): the whole Week 11 flow in one file (a payroll primer, W11-0 … W11-11 step by step with the real answers, every entry and refusal, the build order): read it after PART 0
>    [`doc/week11/hr.txt`](doc/week11/hr.txt): the salary data, the attendance, the bonuses / penalties, the advances: every request, answer and error
>    [`doc/week11/payroll.txt`](doc/week11/payroll.txt): the payroll: the formula with the example, every request, answer and error, the attendance summary
> 00000. Week 10 (مصاريف الشراء, landed cost: shipping, customs, clearance … spread over a purchase invoice's stock lines; all 5 tasks done, waiting for the review):
>    [`doc/FRONTEND_WEEK10_READ_FIRST.txt`](doc/FRONTEND_WEEK10_READ_FIRST.txt): what is new / changed in Week 10 (PART 0 = changes to screens you already built; its top says the reading order)
>    [`doc/week10/00-overview.txt`](doc/week10/00-overview.txt): the Week 10 plan: why, the 12 decisions, the worked example, the story, the tasks
>    ([`doc/week10/CHANGES_TO_PREVIOUS_WEEKS.txt`](doc/week10/CHANGES_TO_PREVIOUS_WEEKS.txt): every change Week 10 makes to Week 1–9 modules and docs, task by task)
>    [`doc/week10/week10flow.txt`](doc/week10/week10flow.txt): the whole Week 10 flow in one file (a landed-cost primer, W10-0 … W10-11 step by step with the real answers, every entry and refusal, the build order): read it after PART 0
>    [`doc/week10/landed-cost.txt`](doc/week10/landed-cost.txt): how the amount is spread over the lines, the part still in the warehouse, what happens to the average
>    [`doc/week10/purchase-costs.txt`](doc/week10/purchase-costs.txt): `/purchase-costs` (مصاريف الشراء LC) and its summary report: every request, answer and error
> 0000. Week 9 (the tax per product and per document line; Week 9 is done):
>    [`doc/FRONTEND_WEEK9_READ_FIRST.txt`](doc/FRONTEND_WEEK9_READ_FIRST.txt): what is new / changed in Week 9 (PART 0 = changes to screens you already built; its top says the reading order)
>    [`doc/week9/00-overview.txt`](doc/week9/00-overview.txt): the Week 9 plan: why, the 12 decisions, the worked example, the story, the tasks
>    ([`doc/week9/CHANGES_TO_PREVIOUS_WEEKS.txt`](doc/week9/CHANGES_TO_PREVIOUS_WEEKS.txt): every change Week 9 makes to Week 1–8 modules and docs, task by task)
>    [`doc/week9/week9flow.txt`](doc/week9/week9flow.txt): the whole Week 9 flow in one file (a tax-per-line primer, W9-0 … W9-11 step by step with the real answers, every entry and refusal, the build order): read it after PART 0
>    [`doc/week9/tax-per-line.txt`](doc/week9/tax-per-line.txt): how a line's rate is chosen and how the totals are computed, with the examples; the product's rate and the bulk edit: [`doc/week1/products.txt`](doc/week1/products.txt)
> 000. Week 8 (after-sales service: the product image, cash transfers; then damaged goods + scrap, maintenance + warranty):
>    [`doc/FRONTEND_WEEK8_READ_FIRST.txt`](doc/FRONTEND_WEEK8_READ_FIRST.txt): what is new / changed in Week 8 (Week 8 is done; PART 0 = changes to screens you already built; its top says the reading order)
>    [`doc/week8/00-overview.txt`](doc/week8/00-overview.txt): the Week 8 plan: the story, the 18 decisions, the 7 rules, modules by task, the 3 new accounts, the 13 new permissions (92 in all) and the default roles
>    ([`doc/week8/CHANGES_TO_PREVIOUS_WEEKS.txt`](doc/week8/CHANGES_TO_PREVIOUS_WEEKS.txt): every change Week 8 makes to Week 1–7 modules and docs, task by task)
>    [`doc/week8/week8flow.txt`](doc/week8/week8flow.txt): the whole Week 8 flow in one file (an after-sales primer, W8-0 … W8-23 step by step with the real answers, every entry and refusal, the build order): read it after PART 0
>    Module docs: [`doc/week8/product-image.txt`](doc/week8/product-image.txt) (the product image + the warranty months), [`doc/week8/cash-transfers.txt`](doc/week8/cash-transfers.txt) (the cash transfers between cash boxes and banks), [`doc/week8/scrap-notes.txt`](doc/week8/scrap-notes.txt) (the damaged-goods warehouse, damaged returns, the scrap notes), [`doc/week8/maintenance-orders.txt`](doc/week8/maintenance-orders.txt) (the maintenance orders + the warranty), [`doc/week8/service-reports.txt`](doc/week8/service-reports.txt) (the scrap rate and the maintenance reports)
> 00. Week 7 (the fleet: vehicles, their expenses and days, the fleet reports):
>    [`doc/FRONTEND_WEEK7_READ_FIRST.txt`](doc/FRONTEND_WEEK7_READ_FIRST.txt): what is new / changed in Week 7 (PART 0 = changes to screens you already built)
>    [`doc/week7/00-overview.txt`](doc/week7/00-overview.txt): the Week 7 plan: the 20 decisions, the 7 rules, modules by task, the 7 new accounts, the 11 new permissions (79 in all at the time) and the default roles
>    ([`doc/week7/CHANGES_TO_PREVIOUS_WEEKS.txt`](doc/week7/CHANGES_TO_PREVIOUS_WEEKS.txt): every change Week 7 makes to Week 1–6 modules and docs, task by task)
>    [`doc/week7/week7flow.txt`](doc/week7/week7flow.txt): the whole Week 7 flow in one file (a fleet primer, W7-0 … W7-30 step by step with the real answers, every screen and endpoint, the settlement entry, the build order): read it after PART 0
>    Module docs: [`doc/week7/vehicles.txt`](doc/week7/vehicles.txt) (the vehicles and their documents), [`doc/week7/vehicle-expenses.txt`](doc/week7/vehicle-expenses.txt) (the vehicle expenses), [`doc/week7/vehicle-days.txt`](doc/week7/vehicle-days.txt) (the vehicle days and the settlement with the driver), [`doc/week7/fleet-reports.txt`](doc/week7/fleet-reports.txt) (the fleet reports and the employee statement)
> 0. Week 6 (reports, dashboard, delivery; Tasks 10 - 11 postponed until the fleet is done):
>    [`doc/FRONTEND_WEEK6_READ_FIRST.txt`](doc/FRONTEND_WEEK6_READ_FIRST.txt): what is new / changed in Week 6 (updated with every Week 6 task; PART 0 = changes to screens you already built)
>    [`doc/week6/00-overview.txt`](doc/week6/00-overview.txt): the Week 6 plan: the 20 decisions, the 7 rules, modules by task, the 6 new permissions (68 in all) and the default roles, the shared report rules
>    ([`doc/week6/CHANGES_TO_PREVIOUS_WEEKS.txt`](doc/week6/CHANGES_TO_PREVIOUS_WEEKS.txt): every change Week 6 makes to Week 1–5 modules and docs, task by task)
>    [`doc/week6/week6flow.txt`](doc/week6/week6flow.txt): the whole Week 6 flow so far (a reports primer, W6-0 … W6-20 step by step with the real answers, the backup; the install itself is in [`doc/INSTALL_AR.md`](doc/INSTALL_AR.md); the update is added with Tasks 10 - 11): read it after PART 0
>    Module docs: [`doc/week6/reports.txt`](doc/week6/reports.txt) (the shared report rules, daily, sales, purchases, stock value / reorder / expiry), [`doc/week6/accounting-reports.txt`](doc/week6/accounting-reports.txt) (income statement, balance sheet, VAT, aging), [`doc/week6/dashboard.txt`](doc/week6/dashboard.txt) (the Dashboard blocks and their permissions), [`doc/week6/system.txt`](doc/week6/system.txt) (backups, system status, `/health`, restore)
> 1. [`doc/FRONTEND_WEEK5_READ_FIRST.txt`](doc/FRONTEND_WEEK5_READ_FIRST.txt): what is new / changed in Week 5 (permissions, audit log, settings, import; updated with every Week 5 task)
> 2. [`doc/week5/week5flow.txt`](doc/week5/week5flow.txt): the whole Week 5 flow (a primer on permissions, roles, branch scope, hidden cost, the audit log, settings, barcode, import; the big test step by step with the real answers) in one file
> 3. [`doc/week5/00-overview.txt`](doc/week5/00-overview.txt): the Week 5 plan: decisions, rules, modules by task, the 62 permissions with their Arabic labels and the default roles (Week 6 added 6 keys: 68)
>    ([`doc/week5/CHANGES_TO_PREVIOUS_WEEKS.txt`](doc/week5/CHANGES_TO_PREVIOUS_WEEKS.txt): every change Week 5 makes to Week 1–4 modules and docs, task by task)
>    ([`doc/week5/permissions.txt`](doc/week5/permissions.txt): the permission of EVERY endpoint, generated from the code with `node scripts/list-permissions.js` after `npm run build`)
> 4. [`doc/FRONTEND_WEEK4_READ_FIRST.txt`](doc/FRONTEND_WEEK4_READ_FIRST.txt): what is new / changed in Week 4 (accounting)
> 5. [`doc/week4/week4flow.txt`](doc/week4/week4flow.txt): the whole Week 4 flow (an accounting primer, the chart of accounts, journal entries, vouchers, statements, trial balance, credit limit) in one file
> 6. [`doc/week4/00-overview.txt`](doc/week4/00-overview.txt): the Week 4 story, decisions, rules, modules, the exact lines of every automatic entry and the default chart of accounts
>    ([`doc/week4/CHANGES_TO_PREVIOUS_WEEKS.txt`](doc/week4/CHANGES_TO_PREVIOUS_WEEKS.txt): every change Week 4 makes to Week 1–3 modules and docs, task by task)
> 7. [`doc/FRONTEND_WEEK3_READ_FIRST.txt`](doc/FRONTEND_WEEK3_READ_FIRST.txt): what is new / changed in Week 3
> 8. [`doc/week3/00-overview.txt`](doc/week3/00-overview.txt): the Week 3 story, decisions, rules and modules
> 9. [`doc/week3/week3flow.txt`](doc/week3/week3flow.txt): the whole Week 3 flow (sales, returns, transfers, stock counts) in one file
> 10. [`doc/week2/week2flow.txt`](doc/week2/week2flow.txt): the whole Week 2 flow (purchasing, stock, item card) in one file

The docs are in [`doc/`](doc/), organized by week, with one `.txt` file per module. Start with
[`doc/week1/00-overview.txt`](doc/week1/00-overview.txt) (login, general rules, errors, every Week 1 module),
[`doc/week2/00-overview.txt`](doc/week2/00-overview.txt) (pagination, new error codes, Week 2 modules),
[`doc/week3/00-overview.txt`](doc/week3/00-overview.txt) (Week 3),
[`doc/week4/00-overview.txt`](doc/week4/00-overview.txt) (Week 4, accounting),
[`doc/week5/00-overview.txt`](doc/week5/00-overview.txt) (Week 5, permissions / audit log / settings / import),
[`doc/week6/00-overview.txt`](doc/week6/00-overview.txt) (Week 6, reports / dashboard / delivery),
[`doc/week7/00-overview.txt`](doc/week7/00-overview.txt) (Week 7, the fleet),
[`doc/week8/00-overview.txt`](doc/week8/00-overview.txt) (Week 8, after-sales service),
[`doc/week9/00-overview.txt`](doc/week9/00-overview.txt) (Week 9, the tax per product and per line),
[`doc/week10/00-overview.txt`](doc/week10/00-overview.txt) (Week 10, the landed cost), and
[`doc/week11/00-overview.txt`](doc/week11/00-overview.txt) (Week 11, HR and payroll).

Every error response has a stable `code` (e.g. `ALREADY_EXISTS`, `NOT_FOUND`) and a `field`. The frontend translates errors with these, not with the English `message`.

`requests.http` has ready-to-run sample requests (VS Code REST Client / JetBrains HTTP client). Its section **"WEEK 2 - THE BIG TEST"** runs the whole purchasing flow in 16 requests on an empty database (step 6 above), from a quotation to the item card (Maadi ends at 218 brushes @ 10.6818). Right after it, **"WEEK 3 - THE BIG TEST"** (W3-0 ... W3-22) continues on the same data with the sales flow, a return, a transfer and a stock count (Maadi ends at 145, Nasr City at 24), and **"WEEK 4 - THE BIG TEST"** (W4-0 ... W4-24) adds the accounting: a capital entry, vouchers, the credit limit, statements and the trial balance (الشفاء 859.52, النيل 0.00, cash 8,911.00, trial balance 12,730.52 = 12,730.52, Maadi 97, integrity ok), and **"WEEK 5 - THE BIG TEST"** (W5-0 ... W5-24) adds the permissions: the company settings, an accountant and a salesman of one branch who doesn't see the cost and is refused where his role stops, the audit log, the barcode scanner and an import from Excel (الشفاء 859.52, cash 9,300.88, trial balance 15,050.40 = 15,050.40, Maadi 73, integrity ok), **"WEEK 6 - THE BIG TEST"** (W6-0 ... W6-20b) reads it all back (the reports, the Dashboard, the backup), **"WEEK 7 - THE BIG TEST"** (W7-0 ... W7-30) runs one day of a van: its custody, expenses, load, sale, count and the settlement with its driver (custody 0.00, cash 9,071.56, trial balance 16,309.80 = 16,309.80, Maadi 48, integrity ok), and **"WEEK 8 - THE BIG TEST"** (W8-0 ... W8-23) adds the after-sales service: the product image, a bank and two cash transfers, a warranty repair, a paid repair, a damaged return and two scrap notes, the two service reports (بنك مصر 4,495.00, cash 4,742.56, trial balance 19,871.80 = 19,871.80, Maadi 46, integrity ok), and **"WEEK 9 - THE BIG TEST"** (W9-0 ... W9-11) gives every product and every document line its own tax rate: a quotation with 14% and exempt lines converted and posted, a return, an old screen with one rate, a purchase, the reports (SI-8 1,106.56, الأمل 413.25, PI-2 1,033.60, trial balance 22,002.65 = 22,002.65, Maadi 34, integrity ok), and **"WEEK 10 - THE BIG TEST"** (W10-0 ... W10-11) adds the landed cost (مصاريف الشراء) on PI-2: a shipping bill posted before a sale and cancelled later, customs + clearance posted after it (250.00 = 92.50 on the stock + 157.50 on the goods sold), the landed cost of a piece on the invoice, the summary report (cash 4,492.56, trial balance 24,414.11 = 24,414.11, Maadi paste 30 @ 25, electric brush 1 @ 437.5, integrity ok), and **"WEEK 11 - THE BIG TEST"** (W11-0 ... W11-11) adds HR and payroll: two employees with their salaries, an advance of 1,500, the attendance exceptions and a bonus, the payroll of November drafted, recalculated, paid (4,431.87 = insurance 250 + installment 500 + net 3,681.87), the locked month, its cancel and the second payroll (أحمد owes 1,000.00, بنك مصر 813.13, cash 2,992.56, trial balance 24,664.11 = 24,664.11, integrity ok). Then the "MORE EXAMPLES" sections (Weeks 2 - 11), after ALL the big tests (W11-11), show lists, filters, errors and cancels (each undoes what it changes, so the big tests' numbers stay the same). The import requests upload the files of `test/fixtures/week5/` (multipart).

---

## Run without Docker (backend developers)

Requirements: Node.js 22+ and a running PostgreSQL.

```bash
npm install
# create .env with:
#   DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/DBNAME?schema=public
#   JWT_SECRET=some_secret      (required: the API and the backfill refuse to start without it)
#   JWT_EXPIRES_IN=12h          (optional, default 12h)
npx prisma migrate dev    # create tables + generate Prisma client
npm run start:dev         # http://localhost:3000, auto-reload
```

Running without Docker doesn't create the admin user automatically. Run `node scripts/seed-admin.js` once, after the migrations.

Tests: `npm test` (unit tests, no database) and `npm run test:e2e` (the big tests of `requests.http`, W2-0 … W8-23, with one command, ~6 s; W6-20, a real backup, only with `E2E_BACKUP=1` on a machine whose `pg_dump` is version 17, else it is skipped). The e2e needs a TEST database: `docker compose up -d db` and `DATABASE_URL_TEST=postgresql://erp:erp_password@localhost:5433/drba7r_test?schema=public` in `.env` (see `.env.example`); every run deletes and re-creates that database (its name must end with `_test`) and uses a fixed clock (2026-12-07). Both must pass before every merge into `main` and before any update goes to a client.

Backups without Docker: `BACKUP_DIR` (default `./backups`), `BACKUP_COPY_DIR`, `BACKUP_KEEP_DAYS`, `BACKUP_KEEP_MONTHS`, `PG_BIN_DIR` (pg_dump / pg_restore **17**, else from the PATH) and `BACKUP_AUTO` in `.env` (see `.env.example`).

Retroactive journal entries (Week 4 Task 6): `npm run build && npm run backfill:journal` writes the entries that old documents, stock movements and opening balances are missing (Docker runs it on every start; running it again creates nothing). Details: `doc/week4/00-overview.txt` "The retroactive entries (backfill)".
