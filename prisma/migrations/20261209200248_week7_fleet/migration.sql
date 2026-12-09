-- Week 7 Task 1: the fleet (الأسطول). ALL the schema of the week at once (ADD only: new enums,
-- enum values, tables and nullable columns; nothing is dropped or re-created), then two data parts:
--   1. the 7 fleet system accounts (fixed ids acc-1106 ... acc-5206);
--   2. the 11 fleet permission keys appended to the default roles (only where missing).

-- CreateEnum
CREATE TYPE "VehicleStatus" AS ENUM ('ACTIVE', 'MAINTENANCE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "VehicleDocumentType" AS ENUM ('VEHICLE_LICENSE', 'INSURANCE', 'INSPECTION', 'OTHER');

-- CreateEnum
CREATE TYPE "VehicleExpenseType" AS ENUM ('FUEL', 'MAINTENANCE', 'LICENSE_INSURANCE', 'TOLLS', 'FINES', 'OTHER');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentType" ADD VALUE 'VX';
ALTER TYPE "DocumentType" ADD VALUE 'VD';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "JournalSource" ADD VALUE 'VX';
ALTER TYPE "JournalSource" ADD VALUE 'VD';

-- AlterEnum
ALTER TYPE "VoucherPartyType" ADD VALUE 'EMPLOYEE';

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "drivingLicenseExpiry" DATE,
ADD COLUMN     "drivingLicenseNumber" VARCHAR(30);

-- AlterTable
ALTER TABLE "JournalLine" ADD COLUMN     "employeeId" TEXT,
ADD COLUMN     "vehicleId" TEXT;

-- AlterTable
ALTER TABLE "Voucher" ADD COLUMN     "employeeId" TEXT;

-- CreateTable
CREATE TABLE "Vehicle" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "plateNumber" VARCHAR(30) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "brand" VARCHAR(50),
    "model" VARCHAR(50),
    "year" INTEGER,
    "capacityKg" DECIMAL(18,2),
    "branchId" TEXT NOT NULL,
    "driverId" TEXT,
    "status" "VehicleStatus" NOT NULL DEFAULT 'ACTIVE',
    "currentOdometer" INTEGER NOT NULL DEFAULT 0,
    "purchaseDate" DATE,
    "purchasePrice" DECIMAL(18,2),
    "warehouseId" TEXT NOT NULL,
    "custodyAccountId" TEXT NOT NULL,
    "notes" VARCHAR(500),
    "createdBy" TEXT NOT NULL,
    "createdDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifiedBy" TEXT,
    "modifiedDate" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleDocument" (
    "id" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "type" "VehicleDocumentType" NOT NULL,
    "number" VARCHAR(50),
    "issueDate" DATE,
    "expiryDate" DATE NOT NULL,
    "notes" VARCHAR(250),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "VehicleDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleDay" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "dayDate" DATE NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "vehicleId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "odometerStart" INTEGER,
    "odometerEnd" INTEGER,
    "handedAmount" DECIMAL(18,2),
    "cashAccountId" TEXT,
    "goodsShortageAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "expectedAmount" DECIMAL(18,2),
    "cashShortage" DECIMAL(18,2),
    "notes" VARCHAR(500),
    "journalEntryId" TEXT,
    "postedDate" TIMESTAMP(3),
    "postedBy" TEXT,
    "cancelledDate" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifiedBy" TEXT,
    "modifiedDate" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "VehicleDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleDayDelivery" (
    "id" TEXT NOT NULL,
    "vehicleDayId" TEXT NOT NULL,
    "salesInvoiceId" TEXT NOT NULL,
    "delivered" BOOLEAN NOT NULL DEFAULT true,
    "notes" VARCHAR(250),

    CONSTRAINT "VehicleDayDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VehicleExpense" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "expenseDate" DATE NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "vehicleId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "driverId" TEXT,
    "type" "VehicleExpenseType" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "liters" DECIMAL(18,2),
    "odometer" INTEGER,
    "nextServiceKm" INTEGER,
    "nextServiceDate" DATE,
    "cashAccountId" TEXT,
    "supplierId" TEXT,
    "reference" VARCHAR(100),
    "notes" VARCHAR(500),
    "journalEntryId" TEXT,
    "postedDate" TIMESTAMP(3),
    "postedBy" TEXT,
    "cancelledDate" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifiedBy" TEXT,
    "modifiedDate" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "VehicleExpense_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_code_key" ON "Vehicle"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_plateNumber_key" ON "Vehicle"("plateNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_warehouseId_key" ON "Vehicle"("warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_custodyAccountId_key" ON "Vehicle"("custodyAccountId");

-- CreateIndex
CREATE INDEX "Vehicle_branchId_idx" ON "Vehicle"("branchId");

-- CreateIndex
CREATE INDEX "Vehicle_driverId_idx" ON "Vehicle"("driverId");

-- CreateIndex
CREATE INDEX "VehicleDocument_vehicleId_idx" ON "VehicleDocument"("vehicleId");

-- CreateIndex
CREATE INDEX "VehicleDocument_expiryDate_idx" ON "VehicleDocument"("expiryDate");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleDay_code_key" ON "VehicleDay"("code");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleDay_journalEntryId_key" ON "VehicleDay"("journalEntryId");

-- CreateIndex
CREATE INDEX "VehicleDay_vehicleId_dayDate_idx" ON "VehicleDay"("vehicleId", "dayDate");

-- CreateIndex
CREATE INDEX "VehicleDayDelivery_salesInvoiceId_idx" ON "VehicleDayDelivery"("salesInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleDayDelivery_vehicleDayId_salesInvoiceId_key" ON "VehicleDayDelivery"("vehicleDayId", "salesInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleExpense_code_key" ON "VehicleExpense"("code");

-- CreateIndex
CREATE UNIQUE INDEX "VehicleExpense_journalEntryId_key" ON "VehicleExpense"("journalEntryId");

-- CreateIndex
CREATE INDEX "VehicleExpense_vehicleId_expenseDate_idx" ON "VehicleExpense"("vehicleId", "expenseDate");

-- CreateIndex
CREATE INDEX "VehicleExpense_expenseDate_idx" ON "VehicleExpense"("expenseDate");

-- CreateIndex
CREATE INDEX "JournalLine_employeeId_idx" ON "JournalLine"("employeeId");

-- CreateIndex
CREATE INDEX "JournalLine_vehicleId_idx" ON "JournalLine"("vehicleId");

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Inventory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_custodyAccountId_fkey" FOREIGN KEY ("custodyAccountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_modifiedBy_fkey" FOREIGN KEY ("modifiedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleDocument" ADD CONSTRAINT "VehicleDocument_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleDay" ADD CONSTRAINT "VehicleDay_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleDay" ADD CONSTRAINT "VehicleDay_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleDay" ADD CONSTRAINT "VehicleDay_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleDay" ADD CONSTRAINT "VehicleDay_cashAccountId_fkey" FOREIGN KEY ("cashAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleDay" ADD CONSTRAINT "VehicleDay_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleDay" ADD CONSTRAINT "VehicleDay_postedBy_fkey" FOREIGN KEY ("postedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleDay" ADD CONSTRAINT "VehicleDay_cancelledBy_fkey" FOREIGN KEY ("cancelledBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleDay" ADD CONSTRAINT "VehicleDay_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleDay" ADD CONSTRAINT "VehicleDay_modifiedBy_fkey" FOREIGN KEY ("modifiedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleDayDelivery" ADD CONSTRAINT "VehicleDayDelivery_vehicleDayId_fkey" FOREIGN KEY ("vehicleDayId") REFERENCES "VehicleDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleDayDelivery" ADD CONSTRAINT "VehicleDayDelivery_salesInvoiceId_fkey" FOREIGN KEY ("salesInvoiceId") REFERENCES "SalesInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleExpense" ADD CONSTRAINT "VehicleExpense_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleExpense" ADD CONSTRAINT "VehicleExpense_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleExpense" ADD CONSTRAINT "VehicleExpense_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleExpense" ADD CONSTRAINT "VehicleExpense_cashAccountId_fkey" FOREIGN KEY ("cashAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleExpense" ADD CONSTRAINT "VehicleExpense_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleExpense" ADD CONSTRAINT "VehicleExpense_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleExpense" ADD CONSTRAINT "VehicleExpense_postedBy_fkey" FOREIGN KEY ("postedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleExpense" ADD CONSTRAINT "VehicleExpense_cancelledBy_fkey" FOREIGN KEY ("cancelledBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleExpense" ADD CONSTRAINT "VehicleExpense_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VehicleExpense" ADD CONSTRAINT "VehicleExpense_modifiedBy_fkey" FOREIGN KEY ("modifiedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------------
-- 1. The 7 fleet system accounts (Week 7 decision 3), with FIXED ids, one INSERT each, in this
--    order. The CODE is like AccountsService.nextCode(): the parent code + the next 2-digit
--    number after the highest code of ANY child of that parent (deleted children count, so a
--    code is never reused). On the default chart that gives 1106, 1107, 5202 ... 5206; on a
--    database where the accountant already added 1106 under 11 it gives 1107 / 1108 instead, so
--    it never clashes. ON CONFLICT (id) DO NOTHING: a second run changes nothing.
--    acc-1106 is a GROUP (isGroup true): one custody leaf per vehicle goes under it, made only by
--    AccountsService.createVehicleCustody() (POST /vehicles); it is a system account, so
--    POST /accounts can't add under it.

INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isCash", "systemKey", "createdAt", "updatedAt")
SELECT 'acc-1106',
       p."code" || lpad((COALESCE(MAX(substring(c."code" FROM length(p."code") + 1)::int), 0) + 1)::text, 2, '0'),
       'عهد العربيات', 'ASSET', p."id", true, false, 'VEHICLE_CUSTODY', now(), now()
  FROM "Account" p
  LEFT JOIN "Account" c ON c."parentId" = p."id"
 WHERE p."id" = 'acc-11'
 GROUP BY p."id", p."code"
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isCash", "systemKey", "createdAt", "updatedAt")
SELECT 'acc-1107',
       p."code" || lpad((COALESCE(MAX(substring(c."code" FROM length(p."code") + 1)::int), 0) + 1)::text, 2, '0'),
       'سلف وعهد الموظفين', 'ASSET', p."id", false, false, 'EMPLOYEE_RECEIVABLES', now(), now()
  FROM "Account" p
  LEFT JOIN "Account" c ON c."parentId" = p."id"
 WHERE p."id" = 'acc-11'
 GROUP BY p."id", p."code"
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isCash", "systemKey", "createdAt", "updatedAt")
SELECT 'acc-5202',
       p."code" || lpad((COALESCE(MAX(substring(c."code" FROM length(p."code") + 1)::int), 0) + 1)::text, 2, '0'),
       'وقود العربيات', 'EXPENSE', p."id", false, false, 'FLEET_FUEL', now(), now()
  FROM "Account" p
  LEFT JOIN "Account" c ON c."parentId" = p."id"
 WHERE p."id" = 'acc-52'
 GROUP BY p."id", p."code"
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isCash", "systemKey", "createdAt", "updatedAt")
SELECT 'acc-5203',
       p."code" || lpad((COALESCE(MAX(substring(c."code" FROM length(p."code") + 1)::int), 0) + 1)::text, 2, '0'),
       'صيانة العربيات', 'EXPENSE', p."id", false, false, 'FLEET_MAINTENANCE', now(), now()
  FROM "Account" p
  LEFT JOIN "Account" c ON c."parentId" = p."id"
 WHERE p."id" = 'acc-52'
 GROUP BY p."id", p."code"
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isCash", "systemKey", "createdAt", "updatedAt")
SELECT 'acc-5204',
       p."code" || lpad((COALESCE(MAX(substring(c."code" FROM length(p."code") + 1)::int), 0) + 1)::text, 2, '0'),
       'رخص وتأمين العربيات', 'EXPENSE', p."id", false, false, 'FLEET_LICENSES', now(), now()
  FROM "Account" p
  LEFT JOIN "Account" c ON c."parentId" = p."id"
 WHERE p."id" = 'acc-52'
 GROUP BY p."id", p."code"
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isCash", "systemKey", "createdAt", "updatedAt")
SELECT 'acc-5205',
       p."code" || lpad((COALESCE(MAX(substring(c."code" FROM length(p."code") + 1)::int), 0) + 1)::text, 2, '0'),
       'مصروفات عربيات أخرى', 'EXPENSE', p."id", false, false, 'FLEET_OTHER', now(), now()
  FROM "Account" p
  LEFT JOIN "Account" c ON c."parentId" = p."id"
 WHERE p."id" = 'acc-52'
 GROUP BY p."id", p."code"
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isCash", "systemKey", "createdAt", "updatedAt")
SELECT 'acc-5206',
       p."code" || lpad((COALESCE(MAX(substring(c."code" FROM length(p."code") + 1)::int), 0) + 1)::text, 2, '0'),
       'فروق العهد', 'EXPENSE', p."id", false, false, 'CUSTODY_VARIANCE', now(), now()
  FROM "Account" p
  LEFT JOIN "Account" c ON c."parentId" = p."id"
 WHERE p."id" = 'acc-52'
 GROUP BY p."id", p."code"
ON CONFLICT ("id") DO NOTHING;

-- ---------------------------------------------------------------------------------------------
-- 2. The 11 fleet permission keys on the default roles (like week6_permissions). For each key,
--    the roles of the task's table get it appended at the END of their list, ONLY when they don't
--    have it yet. Nothing is removed or re-ordered: a role edited on the roles screen keeps its
--    edit. role-superadmin is not touched (isSuperAdmin passes everything).
--    After this a new database has exactly DEFAULT_ROLES (src/utils/permissions/permissions.ts):
--      role-admin 66 -> 77, role-accountant 38 -> 48, role-sales 10 -> 11,
--      role-storekeeper 10 -> 12, role-viewer 7 -> 8.
--    permissions.spec.ts parses these statements (one per key, in this order).

UPDATE "AppRole" SET permissions = array_append(permissions, 'vehicles.view')
 WHERE id IN ('role-admin', 'role-accountant', 'role-sales', 'role-storekeeper', 'role-viewer') AND NOT ('vehicles.view' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'vehicles.manage')
 WHERE id IN ('role-admin') AND NOT ('vehicles.manage' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'vehicle-expenses.view')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('vehicle-expenses.view' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'vehicle-expenses.create')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('vehicle-expenses.create' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'vehicle-expenses.post')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('vehicle-expenses.post' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'vehicle-expenses.cancel')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('vehicle-expenses.cancel' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'vehicle-days.view')
 WHERE id IN ('role-admin', 'role-accountant', 'role-storekeeper') AND NOT ('vehicle-days.view' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'vehicle-days.create')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('vehicle-days.create' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'vehicle-days.post')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('vehicle-days.post' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'vehicle-days.cancel')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('vehicle-days.cancel' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'reports.fleet')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('reports.fleet' = ANY(permissions));
