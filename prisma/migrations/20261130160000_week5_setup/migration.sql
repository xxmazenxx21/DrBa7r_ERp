-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('CREATE', 'UPDATE', 'DELETE', 'POST', 'CANCEL', 'STATUS', 'LOGIN', 'LOGIN_FAILED', 'PASSWORD_CHANGE', 'IMPORT');

-- CreateEnum
CREATE TYPE "CustomerType" AS ENUM ('BUSINESS', 'PERSON', 'FOREIGNER');

-- CreateEnum
CREATE TYPE "EtaCodeType" AS ENUM ('GS1', 'EGS');

-- AlterTable
ALTER TABLE "Branch" ADD COLUMN     "buildingNumber" VARCHAR(100),
ADD COLUMN     "city" VARCHAR(100),
ADD COLUMN     "etaBranchCode" VARCHAR(20),
ADD COLUMN     "governorate" VARCHAR(100),
ADD COLUMN     "street" VARCHAR(100);

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "buildingNumber" VARCHAR(100),
ADD COLUMN     "city" VARCHAR(100),
ADD COLUMN     "customerType" "CustomerType",
ADD COLUMN     "governorate" VARCHAR(100),
ADD COLUMN     "nationalId" VARCHAR(14),
ADD COLUMN     "street" VARCHAR(100);

-- AlterTable
ALTER TABLE "ItemUnit" ADD COLUMN     "etaUnitCode" VARCHAR(10);

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "etaCodeType" "EtaCodeType",
ADD COLUMN     "etaItemCode" VARCHAR(100);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "roleId" TEXT;

-- CreateTable
CREATE TABLE "AppRole" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "description" VARCHAR(250),
    "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "AppRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT,
    "username" VARCHAR(50) NOT NULL,
    "action" "AuditAction" NOT NULL,
    "entityType" VARCHAR(50) NOT NULL,
    "entityId" TEXT,
    "entityCode" VARCHAR(50),
    "branchId" TEXT,
    "changes" JSONB,
    "ip" VARCHAR(64),

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanySetting" (
    "id" TEXT NOT NULL DEFAULT 'company',
    "companyName" VARCHAR(150) NOT NULL DEFAULT '',
    "companyNameEn" VARCHAR(150),
    "logo" TEXT,
    "phone" VARCHAR(50),
    "email" VARCHAR(150),
    "address" VARCHAR(250),
    "taxNumber" VARCHAR(50),
    "commercialRecord" VARCHAR(50),
    "defaultTaxPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "invoiceFooter" VARCHAR(500),
    "etaActivityCode" VARCHAR(20),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "CompanySetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AppRole_name_key" ON "AppRole"("name");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_userId_idx" ON "AuditLog"("userId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "AppRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ============================================================================
-- Week 5 Task 1 data (hand-written; ADD only)
-- ============================================================================

-- The 6 default roles, fixed ids, the EXACT permission arrays of DEFAULT_ROLES in
-- src/utils/permissions/permissions.ts (permissions.spec.ts checks that they agree).
-- role-superadmin has isSuperAdmin = true and no list (it passes every check).
INSERT INTO "AppRole" ("id", "name", "isSuperAdmin", "permissions", "updatedAt") VALUES
  ('role-superadmin', 'مدير النظام', true, ARRAY[]::TEXT[], CURRENT_TIMESTAMP),
  ('role-admin', 'مدير', false, ARRAY[
    'branches.manage',
    'warehouses.manage',
    'products.view',
    'products.manage',
    'customers.view',
    'customers.manage',
    'suppliers.view',
    'suppliers.manage',
    'employees.view',
    'employees.manage',
    'currencies.manage',
    'stock.view',
    'stock.adjust',
    'purchase-quotations.view',
    'purchase-quotations.create',
    'purchase-invoices.view',
    'purchase-invoices.create',
    'purchase-invoices.post',
    'purchase-invoices.cancel',
    'purchase-returns.view',
    'purchase-returns.create',
    'purchase-returns.post',
    'purchase-returns.cancel',
    'sales-quotations.view',
    'sales-quotations.create',
    'sales-invoices.view',
    'sales-invoices.create',
    'sales-invoices.post',
    'sales-invoices.cancel',
    'sales-returns.view',
    'sales-returns.create',
    'sales-returns.post',
    'sales-returns.cancel',
    'stock-transfers.view',
    'stock-transfers.create',
    'stock-transfers.post',
    'stock-transfers.cancel',
    'stock-counts.view',
    'stock-counts.create',
    'stock-counts.post',
    'accounts.view',
    'accounts.manage',
    'journal-entries.view',
    'journal-entries.create',
    'journal-entries.post',
    'journal-entries.cancel',
    'receipt-vouchers.view',
    'receipt-vouchers.create',
    'receipt-vouchers.post',
    'receipt-vouchers.cancel',
    'payment-vouchers.view',
    'payment-vouchers.create',
    'payment-vouchers.post',
    'payment-vouchers.cancel',
    'reports.accounts',
    'settings.manage',
    'audit.view',
    'import.run',
    'cost.view',
    'branches.all'
  ]::TEXT[], CURRENT_TIMESTAMP),
  ('role-accountant', 'محاسب', false, ARRAY[
    'products.view',
    'customers.view',
    'customers.manage',
    'suppliers.view',
    'suppliers.manage',
    'employees.view',
    'stock.view',
    'purchase-quotations.view',
    'purchase-invoices.view',
    'purchase-returns.view',
    'sales-quotations.view',
    'sales-invoices.view',
    'sales-returns.view',
    'stock-transfers.view',
    'stock-counts.view',
    'accounts.view',
    'accounts.manage',
    'journal-entries.view',
    'journal-entries.create',
    'journal-entries.post',
    'journal-entries.cancel',
    'receipt-vouchers.view',
    'receipt-vouchers.create',
    'receipt-vouchers.post',
    'receipt-vouchers.cancel',
    'payment-vouchers.view',
    'payment-vouchers.create',
    'payment-vouchers.post',
    'payment-vouchers.cancel',
    'reports.accounts',
    'cost.view',
    'audit.view',
    'branches.all'
  ]::TEXT[], CURRENT_TIMESTAMP),
  ('role-sales', 'بياع', false, ARRAY[
    'products.view',
    'stock.view',
    'customers.view',
    'customers.manage',
    'sales-quotations.view',
    'sales-quotations.create',
    'sales-invoices.view',
    'sales-invoices.create',
    'sales-invoices.post'
  ]::TEXT[], CURRENT_TIMESTAMP),
  ('role-storekeeper', 'أمين مخزن', false, ARRAY[
    'products.view',
    'stock.view',
    'stock-transfers.view',
    'stock-transfers.create',
    'stock-transfers.post',
    'stock-counts.view',
    'stock-counts.create',
    'stock-counts.post'
  ]::TEXT[], CURRENT_TIMESTAMP),
  ('role-viewer', 'عرض فقط', false, ARRAY[
    'products.view',
    'stock.view',
    'customers.view',
    'suppliers.view',
    'purchase-invoices.view',
    'sales-invoices.view'
  ]::TEXT[], CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- Every existing user gets the role row of its old enum value (User.role stays until Task 2).
UPDATE "User" SET "roleId" = CASE "role"
    WHEN 'SUPERADMIN' THEN 'role-superadmin'
    WHEN 'ADMIN' THEN 'role-admin'
    WHEN 'ACCOUNTANT' THEN 'role-accountant'
    WHEN 'SALES' THEN 'role-sales'
    WHEN 'USER' THEN 'role-viewer'
  END
WHERE "roleId" IS NULL;

-- The one company settings row (never added or deleted by the API).
INSERT INTO "CompanySetting" ("id", "updatedAt") VALUES ('company', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
