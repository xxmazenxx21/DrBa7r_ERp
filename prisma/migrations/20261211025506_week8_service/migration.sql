-- Week 8 Task 1: after-sales service (الصيانة والضمان), scrap (الهالك), cash transfers (تحويل النقدية)
-- and the product image (صورة الصنف). ALL the schema of the week at once (ADD only: new enums,
-- enum values, tables and columns; nothing is dropped or re-created), then three hand-written parts:
--   1. the partial unique index: at most ONE active damaged-goods warehouse per branch;
--   2. the 3 system accounts (fixed ids acc-5103, acc-5104, acc-5207);
--   3. the 13 permission keys appended to the default roles (only where missing).

-- CreateEnum
CREATE TYPE "MaintenanceStatus" AS ENUM ('RECEIVED', 'IN_REPAIR', 'READY', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MaintenanceResult" AS ENUM ('REPAIRED', 'REPLACED', 'SCRAPPED', 'RETURNED_TO_SUPPLIER', 'NO_FAULT');

-- CreateEnum
CREATE TYPE "ReturnCondition" AS ENUM ('SOUND', 'DAMAGED');

-- CreateEnum
CREATE TYPE "ScrapReason" AS ENUM ('BROKEN', 'EXPIRED', 'DEFECT', 'LOST', 'OTHER');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentType" ADD VALUE 'CT';
ALTER TYPE "DocumentType" ADD VALUE 'SW';
ALTER TYPE "DocumentType" ADD VALUE 'MO';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "JournalSource" ADD VALUE 'CT';
ALTER TYPE "JournalSource" ADD VALUE 'SW';
ALTER TYPE "JournalSource" ADD VALUE 'MO';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StockMovementType" ADD VALUE 'SCRAP';
ALTER TYPE "StockMovementType" ADD VALUE 'SCRAP_CANCEL';
ALTER TYPE "StockMovementType" ADD VALUE 'MAINTENANCE';
ALTER TYPE "StockMovementType" ADD VALUE 'MAINTENANCE_CANCEL';

-- AlterTable
ALTER TABLE "Inventory" ADD COLUMN     "isDamaged" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "warrantyMonths" INTEGER;

-- AlterTable
ALTER TABLE "SalesReturn" ADD COLUMN     "condition" "ReturnCondition" NOT NULL DEFAULT 'SOUND';

-- CreateTable
CREATE TABLE "CashTransfer" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "transferDate" DATE NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "branchId" TEXT NOT NULL,
    "fromAccountId" TEXT NOT NULL,
    "toAccountId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "feeAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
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

    CONSTRAINT "CashTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaintenanceOrder" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" "MaintenanceStatus" NOT NULL DEFAULT 'RECEIVED',
    "result" "MaintenanceResult",
    "branchId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "serialNumber" VARCHAR(100),
    "salesInvoiceId" TEXT,
    "underWarranty" BOOLEAN NOT NULL DEFAULT false,
    "warrantyUntil" DATE,
    "receivedDate" DATE NOT NULL,
    "expectedDate" DATE,
    "deliveredDate" DATE,
    "complaint" VARCHAR(500) NOT NULL,
    "diagnosis" VARCHAR(500),
    "technicianId" TEXT,
    "chargeInvoiceId" TEXT,
    "notes" VARCHAR(500),
    "journalEntryId" TEXT,
    "deliveredBy" TEXT,
    "cancelledDate" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifiedBy" TEXT,
    "modifiedDate" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "MaintenanceOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaintenancePart" (
    "id" TEXT NOT NULL,
    "maintenanceOrderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "itemUnitId" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "baseQuantity" DECIMAL(18,4) NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "unitCost" DECIMAL(18,4),
    "totalCost" DECIMAL(18,2),

    CONSTRAINT "MaintenancePart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductImage" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "mimeType" VARCHAR(20) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT NOT NULL,

    CONSTRAINT "ProductImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScrapNote" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "scrapDate" DATE NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "branchId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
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

    CONSTRAINT "ScrapNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScrapNoteLine" (
    "id" TEXT NOT NULL,
    "scrapNoteId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "itemUnitId" TEXT NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "baseQuantity" DECIMAL(18,4) NOT NULL,
    "reason" "ScrapReason" NOT NULL,
    "supplierId" TEXT,
    "unitCost" DECIMAL(18,4),
    "totalCost" DECIMAL(18,2),
    "notes" VARCHAR(250),

    CONSTRAINT "ScrapNoteLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CashTransfer_code_key" ON "CashTransfer"("code");

-- CreateIndex
CREATE UNIQUE INDEX "CashTransfer_journalEntryId_key" ON "CashTransfer"("journalEntryId");

-- CreateIndex
CREATE INDEX "CashTransfer_transferDate_idx" ON "CashTransfer"("transferDate");

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceOrder_code_key" ON "MaintenanceOrder"("code");

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceOrder_chargeInvoiceId_key" ON "MaintenanceOrder"("chargeInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceOrder_journalEntryId_key" ON "MaintenanceOrder"("journalEntryId");

-- CreateIndex
CREATE INDEX "MaintenanceOrder_customerId_idx" ON "MaintenanceOrder"("customerId");

-- CreateIndex
CREATE INDEX "MaintenanceOrder_productId_idx" ON "MaintenanceOrder"("productId");

-- CreateIndex
CREATE INDEX "MaintenanceOrder_status_idx" ON "MaintenanceOrder"("status");

-- CreateIndex
CREATE INDEX "MaintenancePart_maintenanceOrderId_idx" ON "MaintenancePart"("maintenanceOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductImage_productId_key" ON "ProductImage"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "ScrapNote_code_key" ON "ScrapNote"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ScrapNote_journalEntryId_key" ON "ScrapNote"("journalEntryId");

-- CreateIndex
CREATE INDEX "ScrapNote_scrapDate_idx" ON "ScrapNote"("scrapDate");

-- CreateIndex
CREATE INDEX "ScrapNoteLine_scrapNoteId_idx" ON "ScrapNoteLine"("scrapNoteId");

-- CreateIndex
CREATE INDEX "ScrapNoteLine_productId_idx" ON "ScrapNoteLine"("productId");

-- AddForeignKey
ALTER TABLE "CashTransfer" ADD CONSTRAINT "CashTransfer_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransfer" ADD CONSTRAINT "CashTransfer_fromAccountId_fkey" FOREIGN KEY ("fromAccountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransfer" ADD CONSTRAINT "CashTransfer_toAccountId_fkey" FOREIGN KEY ("toAccountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransfer" ADD CONSTRAINT "CashTransfer_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransfer" ADD CONSTRAINT "CashTransfer_postedBy_fkey" FOREIGN KEY ("postedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransfer" ADD CONSTRAINT "CashTransfer_cancelledBy_fkey" FOREIGN KEY ("cancelledBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransfer" ADD CONSTRAINT "CashTransfer_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransfer" ADD CONSTRAINT "CashTransfer_modifiedBy_fkey" FOREIGN KEY ("modifiedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceOrder" ADD CONSTRAINT "MaintenanceOrder_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceOrder" ADD CONSTRAINT "MaintenanceOrder_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceOrder" ADD CONSTRAINT "MaintenanceOrder_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceOrder" ADD CONSTRAINT "MaintenanceOrder_salesInvoiceId_fkey" FOREIGN KEY ("salesInvoiceId") REFERENCES "SalesInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceOrder" ADD CONSTRAINT "MaintenanceOrder_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceOrder" ADD CONSTRAINT "MaintenanceOrder_chargeInvoiceId_fkey" FOREIGN KEY ("chargeInvoiceId") REFERENCES "SalesInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceOrder" ADD CONSTRAINT "MaintenanceOrder_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceOrder" ADD CONSTRAINT "MaintenanceOrder_deliveredBy_fkey" FOREIGN KEY ("deliveredBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceOrder" ADD CONSTRAINT "MaintenanceOrder_cancelledBy_fkey" FOREIGN KEY ("cancelledBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceOrder" ADD CONSTRAINT "MaintenanceOrder_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceOrder" ADD CONSTRAINT "MaintenanceOrder_modifiedBy_fkey" FOREIGN KEY ("modifiedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenancePart" ADD CONSTRAINT "MaintenancePart_maintenanceOrderId_fkey" FOREIGN KEY ("maintenanceOrderId") REFERENCES "MaintenanceOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenancePart" ADD CONSTRAINT "MaintenancePart_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenancePart" ADD CONSTRAINT "MaintenancePart_itemUnitId_fkey" FOREIGN KEY ("itemUnitId") REFERENCES "ItemUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenancePart" ADD CONSTRAINT "MaintenancePart_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Inventory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductImage" ADD CONSTRAINT "ProductImage_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductImage" ADD CONSTRAINT "ProductImage_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapNote" ADD CONSTRAINT "ScrapNote_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapNote" ADD CONSTRAINT "ScrapNote_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Inventory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapNote" ADD CONSTRAINT "ScrapNote_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapNote" ADD CONSTRAINT "ScrapNote_postedBy_fkey" FOREIGN KEY ("postedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapNote" ADD CONSTRAINT "ScrapNote_cancelledBy_fkey" FOREIGN KEY ("cancelledBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapNote" ADD CONSTRAINT "ScrapNote_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapNote" ADD CONSTRAINT "ScrapNote_modifiedBy_fkey" FOREIGN KEY ("modifiedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapNoteLine" ADD CONSTRAINT "ScrapNoteLine_scrapNoteId_fkey" FOREIGN KEY ("scrapNoteId") REFERENCES "ScrapNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapNoteLine" ADD CONSTRAINT "ScrapNoteLine_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapNoteLine" ADD CONSTRAINT "ScrapNoteLine_itemUnitId_fkey" FOREIGN KEY ("itemUnitId") REFERENCES "ItemUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScrapNoteLine" ADD CONSTRAINT "ScrapNoteLine_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- 1. مخزن التالف: at most ONE active damaged-goods warehouse per branch (Week 8 decision 6).
--    A partial unique index: Prisma's schema can't describe it, so it lives here only (Prisma
--    ignores partial indexes, so a later `migrate dev` doesn't drop it).

CREATE UNIQUE INDEX "Inventory_branchId_damaged_key" ON "Inventory"("branchId") WHERE "isDamaged" AND "deletedAt" IS NULL;

-- ---------------------------------------------------------------------------------------------
-- 2. The 3 system accounts (Week 8 decision 16), with FIXED ids, one INSERT each, in this order.
--    The CODE is like AccountsService.nextCode() (and week7_fleet): the parent code + the next
--    2-digit number after the highest code of ANY child of that parent (deleted children count,
--    so a code is never reused). On the default chart that gives 5103, 5104 and 5207; on a
--    database where the accountant already added 5103 under 51 it gives 5104 / 5105 instead, so
--    it never clashes. ON CONFLICT (id) DO NOTHING: a second run changes nothing.

INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isCash", "systemKey", "createdAt", "updatedAt")
SELECT 'acc-5103',
       p."code" || lpad((COALESCE(MAX(substring(c."code" FROM length(p."code") + 1)::int), 0) + 1)::text, 2, '0'),
       'الهالك والتالف', 'EXPENSE', p."id", false, false, 'SCRAP_EXPENSE', now(), now()
  FROM "Account" p
  LEFT JOIN "Account" c ON c."parentId" = p."id"
 WHERE p."id" = 'acc-51'
 GROUP BY p."id", p."code"
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isCash", "systemKey", "createdAt", "updatedAt")
SELECT 'acc-5104',
       p."code" || lpad((COALESCE(MAX(substring(c."code" FROM length(p."code") + 1)::int), 0) + 1)::text, 2, '0'),
       'مصروفات الضمان', 'EXPENSE', p."id", false, false, 'WARRANTY_EXPENSE', now(), now()
  FROM "Account" p
  LEFT JOIN "Account" c ON c."parentId" = p."id"
 WHERE p."id" = 'acc-51'
 GROUP BY p."id", p."code"
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isCash", "systemKey", "createdAt", "updatedAt")
SELECT 'acc-5207',
       p."code" || lpad((COALESCE(MAX(substring(c."code" FROM length(p."code") + 1)::int), 0) + 1)::text, 2, '0'),
       'مصروفات بنكية', 'EXPENSE', p."id", false, false, 'BANK_CHARGES', now(), now()
  FROM "Account" p
  LEFT JOIN "Account" c ON c."parentId" = p."id"
 WHERE p."id" = 'acc-52'
 GROUP BY p."id", p."code"
ON CONFLICT ("id") DO NOTHING;

-- ---------------------------------------------------------------------------------------------
-- 3. The 13 permission keys on the default roles (like week6_permissions and week7_fleet). For
--    each key, the roles of the task's table get it appended at the END of their list, ONLY when
--    they don't have it yet. Nothing is removed or re-ordered: a role edited on the roles screen
--    keeps its edit. role-superadmin is not touched (isSuperAdmin passes everything).
--    After this a new database has exactly DEFAULT_ROLES (src/utils/permissions/permissions.ts):
--      role-admin 77 -> 90, role-accountant 48 -> 59, role-sales 11 -> 14,
--      role-storekeeper 12 -> 15, role-viewer 8 -> 11.
--    permissions.spec.ts parses these statements (one per key, in this order).

UPDATE "AppRole" SET permissions = array_append(permissions, 'cash-transfers.view')
 WHERE id IN ('role-admin', 'role-accountant', 'role-viewer') AND NOT ('cash-transfers.view' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'cash-transfers.create')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('cash-transfers.create' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'cash-transfers.post')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('cash-transfers.post' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'cash-transfers.cancel')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('cash-transfers.cancel' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'scrap-notes.view')
 WHERE id IN ('role-admin', 'role-accountant', 'role-storekeeper', 'role-viewer') AND NOT ('scrap-notes.view' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'scrap-notes.create')
 WHERE id IN ('role-admin', 'role-storekeeper') AND NOT ('scrap-notes.create' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'scrap-notes.post')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('scrap-notes.post' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'scrap-notes.cancel')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('scrap-notes.cancel' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'maintenance.view')
 WHERE id IN ('role-admin', 'role-accountant', 'role-sales', 'role-storekeeper', 'role-viewer') AND NOT ('maintenance.view' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'maintenance.create')
 WHERE id IN ('role-admin', 'role-sales') AND NOT ('maintenance.create' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'maintenance.deliver')
 WHERE id IN ('role-admin', 'role-accountant', 'role-sales') AND NOT ('maintenance.deliver' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'maintenance.cancel')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('maintenance.cancel' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'reports.service')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('reports.service' = ANY(permissions));
