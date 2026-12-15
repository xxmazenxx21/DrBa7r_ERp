-- Week 10 Task 1: مصاريف الشراء (landed cost, LC). ALL the schema of the week at once (ADD only:
-- new enums, enum values and tables; nothing is dropped, renamed or re-created; no old row
-- changes except the role lists below), then one hand-written part:
--   the 4 permission keys appended to the default roles (only where missing).
-- Tasks 2 - 5 of Week 10 have NO migration.

-- CreateEnum
CREATE TYPE "PurchaseCostType" AS ENUM ('SHIPPING', 'CUSTOMS', 'CLEARANCE', 'INSURANCE', 'LOADING', 'OTHER');

-- CreateEnum
CREATE TYPE "CostAllocationMethod" AS ENUM ('VALUE', 'QUANTITY');

-- AlterEnum
ALTER TYPE "DocumentType" ADD VALUE 'LC';

-- AlterEnum
ALTER TYPE "JournalSource" ADD VALUE 'LC';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "StockMovementType" ADD VALUE 'LANDED_COST';
ALTER TYPE "StockMovementType" ADD VALUE 'LANDED_COST_CANCEL';

-- CreateTable
CREATE TABLE "PurchaseCost" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "costDate" DATE NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "purchaseInvoiceId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "allocationMethod" "CostAllocationMethod" NOT NULL DEFAULT 'VALUE',
    "cashAccountId" TEXT,
    "supplierId" TEXT,
    "totalAmount" DECIMAL(18,2) NOT NULL,
    "reference" VARCHAR(100),
    "notes" VARCHAR(500),
    "postedDate" TIMESTAMP(3),
    "postedBy" TEXT,
    "cancelledDate" TIMESTAMP(3),
    "cancelledBy" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifiedBy" TEXT,
    "modifiedDate" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "PurchaseCost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseCostLine" (
    "id" TEXT NOT NULL,
    "purchaseCostId" TEXT NOT NULL,
    "type" "PurchaseCostType" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "notes" VARCHAR(250),

    CONSTRAINT "PurchaseCostLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseCostAllocation" (
    "id" TEXT NOT NULL,
    "purchaseCostId" TEXT NOT NULL,
    "purchaseInvoiceLineId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "baseQuantity" DECIMAL(18,4) NOT NULL,
    "landedCost" DECIMAL(18,2) NOT NULL,
    "onHandShare" DECIMAL(9,6),
    "stockCost" DECIMAL(18,2),
    "cogsCost" DECIMAL(18,2),

    CONSTRAINT "PurchaseCostAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseCost_code_key" ON "PurchaseCost"("code");

-- CreateIndex
CREATE INDEX "PurchaseCost_purchaseInvoiceId_idx" ON "PurchaseCost"("purchaseInvoiceId");

-- CreateIndex
CREATE INDEX "PurchaseCost_costDate_idx" ON "PurchaseCost"("costDate");

-- CreateIndex
CREATE INDEX "PurchaseCost_supplierId_idx" ON "PurchaseCost"("supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseCostAllocation_purchaseCostId_purchaseInvoiceLineId_key" ON "PurchaseCostAllocation"("purchaseCostId", "purchaseInvoiceLineId");

-- AddForeignKey
ALTER TABLE "PurchaseCost" ADD CONSTRAINT "PurchaseCost_purchaseInvoiceId_fkey" FOREIGN KEY ("purchaseInvoiceId") REFERENCES "PurchaseInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCost" ADD CONSTRAINT "PurchaseCost_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCost" ADD CONSTRAINT "PurchaseCost_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Inventory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCost" ADD CONSTRAINT "PurchaseCost_cashAccountId_fkey" FOREIGN KEY ("cashAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCost" ADD CONSTRAINT "PurchaseCost_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCost" ADD CONSTRAINT "PurchaseCost_postedBy_fkey" FOREIGN KEY ("postedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCost" ADD CONSTRAINT "PurchaseCost_cancelledBy_fkey" FOREIGN KEY ("cancelledBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCost" ADD CONSTRAINT "PurchaseCost_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCost" ADD CONSTRAINT "PurchaseCost_modifiedBy_fkey" FOREIGN KEY ("modifiedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCostLine" ADD CONSTRAINT "PurchaseCostLine_purchaseCostId_fkey" FOREIGN KEY ("purchaseCostId") REFERENCES "PurchaseCost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCostAllocation" ADD CONSTRAINT "PurchaseCostAllocation_purchaseCostId_fkey" FOREIGN KEY ("purchaseCostId") REFERENCES "PurchaseCost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCostAllocation" ADD CONSTRAINT "PurchaseCostAllocation_purchaseInvoiceLineId_fkey" FOREIGN KEY ("purchaseInvoiceLineId") REFERENCES "PurchaseInvoiceLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseCostAllocation" ADD CONSTRAINT "PurchaseCostAllocation_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- The 4 permission keys on the default roles (like week6_permissions, week7_fleet and
--    week8_service). For each key, مدير (role-admin) and محاسب (role-accountant) get it appended
--    at the END of their list, ONLY when they don't have it yet. Nothing is removed or
--    re-ordered: a role edited on the roles screen keeps its edit. role-superadmin is not touched
--    (isSuperAdmin passes everything); بياع, أمين مخزن and عرض فقط get none.
--    After this a new database has exactly DEFAULT_ROLES (src/utils/permissions/permissions.ts):
--      role-admin 90 -> 94, role-accountant 59 -> 63, role-sales 14, role-storekeeper 15,
--      role-viewer 11.
--    permissions.spec.ts parses these statements (one per key, in this order).

UPDATE "AppRole" SET permissions = array_append(permissions, 'purchase-costs.view')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('purchase-costs.view' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'purchase-costs.create')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('purchase-costs.create' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'purchase-costs.post')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('purchase-costs.post' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'purchase-costs.cancel')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('purchase-costs.cancel' = ANY(permissions));
