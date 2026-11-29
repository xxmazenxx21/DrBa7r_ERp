-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentType" ADD VALUE 'JE';
ALTER TYPE "DocumentType" ADD VALUE 'RV';
ALTER TYPE "DocumentType" ADD VALUE 'PV';

-- AlterTable
ALTER TABLE "Branch" ADD COLUMN     "cashAccountId" TEXT;

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "type" "AccountType" NOT NULL,
    "parentId" TEXT,
    "isGroup" BOOLEAN NOT NULL DEFAULT false,
    "isCash" BOOLEAN NOT NULL DEFAULT false,
    "systemKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Account_code_key" ON "Account"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Account_systemKey_key" ON "Account"("systemKey");

-- CreateIndex
CREATE INDEX "Account_parentId_idx" ON "Account"("parentId");

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_cashAccountId_fkey" FOREIGN KEY ("cashAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Week 4: the default chart of accounts (دليل الحسابات الافتراضي).
-- 25 accounts with FIXED ids (acc-1101 = the main cash box), so the big test and
-- the frontend can point to them. Parents come before their children.
-- ON CONFLICT (id) DO NOTHING: running it on a database that already has the rows doesn't fail.
INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isCash", "systemKey", "createdAt", "updatedAt") VALUES
  ('acc-1',    '1',    'الأصول',                     'ASSET',     NULL,     true,  false, NULL,                 now(), now()),
  ('acc-11',   '11',   'الأصول المتداولة',            'ASSET',     'acc-1',  true,  false, NULL,                 now(), now()),
  ('acc-1101', '1101', 'الخزنة الرئيسية',             'ASSET',     'acc-11', false, true,  'CASH',               now(), now()),
  ('acc-1102', '1102', 'البنك',                      'ASSET',     'acc-11', false, true,  NULL,                 now(), now()),
  ('acc-1103', '1103', 'العملاء',                    'ASSET',     'acc-11', false, false, 'CUSTOMERS',          now(), now()),
  ('acc-1104', '1104', 'المخزون',                    'ASSET',     'acc-11', false, false, 'INVENTORY',          now(), now()),
  ('acc-1105', '1105', 'ضريبة المشتريات (مدخلات)',    'ASSET',     'acc-11', false, false, 'VAT_INPUT',          now(), now()),
  ('acc-2',    '2',    'الخصوم',                     'LIABILITY', NULL,     true,  false, NULL,                 now(), now()),
  ('acc-21',   '21',   'الخصوم المتداولة',            'LIABILITY', 'acc-2',  true,  false, NULL,                 now(), now()),
  ('acc-2101', '2101', 'الموردين',                   'LIABILITY', 'acc-21', false, false, 'SUPPLIERS',          now(), now()),
  ('acc-2102', '2102', 'ضريبة المبيعات (مخرجات)',     'LIABILITY', 'acc-21', false, false, 'VAT_OUTPUT',         now(), now()),
  ('acc-3',    '3',    'حقوق الملكية',                'EQUITY',    NULL,     true,  false, NULL,                 now(), now()),
  ('acc-31',   '31',   'رأس المال والأرصدة',          'EQUITY',    'acc-3',  true,  false, NULL,                 now(), now()),
  ('acc-3101', '3101', 'رأس المال',                  'EQUITY',    'acc-31', false, false, 'CAPITAL',            now(), now()),
  ('acc-3102', '3102', 'أرصدة افتتاحية',              'EQUITY',    'acc-31', false, false, 'OPENING_BALANCE',    now(), now()),
  ('acc-4',    '4',    'الإيرادات',                   'REVENUE',   NULL,     true,  false, NULL,                 now(), now()),
  ('acc-41',   '41',   'إيرادات النشاط',              'REVENUE',   'acc-4',  true,  false, NULL,                 now(), now()),
  ('acc-4101', '4101', 'المبيعات',                   'REVENUE',   'acc-41', false, false, 'SALES',              now(), now()),
  ('acc-4102', '4102', 'مردودات المبيعات',            'REVENUE',   'acc-41', false, false, 'SALES_RETURNS',      now(), now()),
  ('acc-5',    '5',    'المصروفات',                  'EXPENSE',   NULL,     true,  false, NULL,                 now(), now()),
  ('acc-51',   '51',   'تكلفة المبيعات',              'EXPENSE',   'acc-5',  true,  false, NULL,                 now(), now()),
  ('acc-5101', '5101', 'تكلفة البضاعة المباعة',       'EXPENSE',   'acc-51', false, false, 'COGS',               now(), now()),
  ('acc-5102', '5102', 'فروق وتسويات المخزون',        'EXPENSE',   'acc-51', false, false, 'INVENTORY_VARIANCE', now(), now()),
  ('acc-52',   '52',   'مصروفات التشغيل',             'EXPENSE',   'acc-5',  true,  false, NULL,                 now(), now()),
  ('acc-5201', '5201', 'مصروفات عامة',                'EXPENSE',   'acc-52', false, false, 'GENERAL_EXPENSES',   now(), now())
ON CONFLICT ("id") DO NOTHING;
