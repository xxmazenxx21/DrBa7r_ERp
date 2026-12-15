-- Week 11 Prompt 1: الموارد البشرية والرواتب (HR and payroll). ALL the schema of the week at once
-- (ADD only: new enums, enum values, tables and columns; nothing is dropped, renamed or
-- re-created; Prompts 2 and 3 have no migration), then two hand-written parts:
--   1. the 2 system accounts (fixed ids acc-2103, acc-5208);
--   2. the 6 permission keys appended to the default roles (only where missing).

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'PAID_LEAVE', 'UNPAID_LEAVE');

-- CreateEnum
CREATE TYPE "AdjustmentType" AS ENUM ('BONUS', 'PENALTY');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentType" ADD VALUE 'EA';
ALTER TYPE "DocumentType" ADD VALUE 'PY';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "JournalSource" ADD VALUE 'EA';
ALTER TYPE "JournalSource" ADD VALUE 'PY';

-- AlterTable
ALTER TABLE "CompanySetting" ADD COLUMN     "overtimeMultiplier" DECIMAL(4,2) NOT NULL DEFAULT 1.5,
ADD COLUMN     "payrollDayDivisor" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "workHoursPerDay" DECIMAL(4,2) NOT NULL DEFAULT 8;

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "allowance" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "basicSalary" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "insuranceDeduction" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Attendance" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" "AttendanceStatus" NOT NULL,
    "lateMinutes" INTEGER NOT NULL DEFAULT 0,
    "overtimeMinutes" INTEGER NOT NULL DEFAULT 0,
    "notes" VARCHAR(250),
    "createdBy" TEXT NOT NULL,
    "createdDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifiedBy" TEXT,
    "modifiedDate" TIMESTAMP(3),

    CONSTRAINT "Attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeAdjustment" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "type" "AdjustmentType" NOT NULL,
    "amount" DECIMAL(18,2),
    "days" DECIMAL(5,2),
    "reason" VARCHAR(250) NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "modifiedBy" TEXT,
    "modifiedDate" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "EmployeeAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeAdvance" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "advanceDate" DATE NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "employeeId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "installmentAmount" DECIMAL(18,2) NOT NULL,
    "startMonth" DATE NOT NULL,
    "cashAccountId" TEXT NOT NULL,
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

    CONSTRAINT "EmployeeAdvance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payroll" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "branchId" TEXT NOT NULL,
    "payDate" DATE,
    "cashAccountId" TEXT,
    "employeesCount" INTEGER NOT NULL DEFAULT 0,
    "earnedTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "insuranceTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "advanceTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "netTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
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

    CONSTRAINT "Payroll_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollLine" (
    "id" TEXT NOT NULL,
    "payrollId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "basicSalary" DECIMAL(18,2) NOT NULL,
    "allowance" DECIMAL(18,2) NOT NULL,
    "insuranceDeduction" DECIMAL(18,2) NOT NULL,
    "dayRate" DECIMAL(18,6) NOT NULL,
    "hourRate" DECIMAL(18,6) NOT NULL,
    "absentDays" DECIMAL(5,2) NOT NULL,
    "unpaidLeaveDays" DECIMAL(5,2) NOT NULL,
    "notEmployedDays" DECIMAL(5,2) NOT NULL,
    "paidLeaveDays" DECIMAL(5,2) NOT NULL,
    "lateMinutes" INTEGER NOT NULL,
    "overtimeMinutes" INTEGER NOT NULL,
    "bonuses" DECIMAL(18,2) NOT NULL,
    "penalties" DECIMAL(18,2) NOT NULL,
    "absenceDeduction" DECIMAL(18,2) NOT NULL,
    "lateDeduction" DECIMAL(18,2) NOT NULL,
    "overtimeAmount" DECIMAL(18,2) NOT NULL,
    "earned" DECIMAL(18,2) NOT NULL,
    "advanceDeduction" DECIMAL(18,2) NOT NULL,
    "netSalary" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "PayrollLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollAdvanceDeduction" (
    "id" TEXT NOT NULL,
    "payrollLineId" TEXT NOT NULL,
    "advanceId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "PayrollAdvanceDeduction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Attendance_date_idx" ON "Attendance"("date");

-- CreateIndex
CREATE UNIQUE INDEX "Attendance_employeeId_date_key" ON "Attendance"("employeeId", "date");

-- CreateIndex
CREATE INDEX "EmployeeAdjustment_employeeId_month_idx" ON "EmployeeAdjustment"("employeeId", "month");

-- CreateIndex
CREATE INDEX "EmployeeAdjustment_month_idx" ON "EmployeeAdjustment"("month");

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeAdvance_code_key" ON "EmployeeAdvance"("code");

-- CreateIndex
CREATE INDEX "EmployeeAdvance_employeeId_idx" ON "EmployeeAdvance"("employeeId");

-- CreateIndex
CREATE INDEX "EmployeeAdvance_advanceDate_idx" ON "EmployeeAdvance"("advanceDate");

-- CreateIndex
CREATE UNIQUE INDEX "Payroll_code_key" ON "Payroll"("code");

-- CreateIndex
CREATE INDEX "Payroll_branchId_month_idx" ON "Payroll"("branchId", "month");

-- CreateIndex
CREATE INDEX "PayrollLine_employeeId_idx" ON "PayrollLine"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollLine_payrollId_employeeId_key" ON "PayrollLine"("payrollId", "employeeId");

-- CreateIndex
CREATE INDEX "PayrollAdvanceDeduction_advanceId_idx" ON "PayrollAdvanceDeduction"("advanceId");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollAdvanceDeduction_payrollLineId_advanceId_key" ON "PayrollAdvanceDeduction"("payrollLineId", "advanceId");

-- AddForeignKey
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_modifiedBy_fkey" FOREIGN KEY ("modifiedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAdjustment" ADD CONSTRAINT "EmployeeAdjustment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAdjustment" ADD CONSTRAINT "EmployeeAdjustment_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAdjustment" ADD CONSTRAINT "EmployeeAdjustment_modifiedBy_fkey" FOREIGN KEY ("modifiedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAdvance" ADD CONSTRAINT "EmployeeAdvance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAdvance" ADD CONSTRAINT "EmployeeAdvance_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAdvance" ADD CONSTRAINT "EmployeeAdvance_cashAccountId_fkey" FOREIGN KEY ("cashAccountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAdvance" ADD CONSTRAINT "EmployeeAdvance_postedBy_fkey" FOREIGN KEY ("postedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAdvance" ADD CONSTRAINT "EmployeeAdvance_cancelledBy_fkey" FOREIGN KEY ("cancelledBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAdvance" ADD CONSTRAINT "EmployeeAdvance_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeAdvance" ADD CONSTRAINT "EmployeeAdvance_modifiedBy_fkey" FOREIGN KEY ("modifiedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payroll" ADD CONSTRAINT "Payroll_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payroll" ADD CONSTRAINT "Payroll_cashAccountId_fkey" FOREIGN KEY ("cashAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payroll" ADD CONSTRAINT "Payroll_postedBy_fkey" FOREIGN KEY ("postedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payroll" ADD CONSTRAINT "Payroll_cancelledBy_fkey" FOREIGN KEY ("cancelledBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payroll" ADD CONSTRAINT "Payroll_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payroll" ADD CONSTRAINT "Payroll_modifiedBy_fkey" FOREIGN KEY ("modifiedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollLine" ADD CONSTRAINT "PayrollLine_payrollId_fkey" FOREIGN KEY ("payrollId") REFERENCES "Payroll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollLine" ADD CONSTRAINT "PayrollLine_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdvanceDeduction" ADD CONSTRAINT "PayrollAdvanceDeduction_payrollLineId_fkey" FOREIGN KEY ("payrollLineId") REFERENCES "PayrollLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollAdvanceDeduction" ADD CONSTRAINT "PayrollAdvanceDeduction_advanceId_fkey" FOREIGN KEY ("advanceId") REFERENCES "EmployeeAdvance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------------
-- 1. The 2 system accounts (Week 11 decision 12), with FIXED ids, one INSERT each, in this order.
--    The CODE is like AccountsService.nextCode() (and week7_fleet / week8_service): the parent
--    code + the next 2-digit number after the highest code of ANY child of that parent (deleted
--    children count, so a code is never reused). On the default chart that gives 2103 and 5208;
--    on a database where the accountant already added 2103 under 21 it gives 2104 instead, so it
--    never clashes. ON CONFLICT (id) DO NOTHING: a second run changes nothing.

INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isCash", "systemKey", "createdAt", "updatedAt")
SELECT 'acc-2103',
       p."code" || lpad((COALESCE(MAX(substring(c."code" FROM length(p."code") + 1)::int), 0) + 1)::text, 2, '0'),
       'التأمينات الاجتماعية المستحقة', 'LIABILITY', p."id", false, false, 'SOCIAL_INSURANCE_PAYABLE', now(), now()
  FROM "Account" p
  LEFT JOIN "Account" c ON c."parentId" = p."id"
 WHERE p."id" = 'acc-21'
 GROUP BY p."id", p."code"
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Account" ("id", "code", "name", "type", "parentId", "isGroup", "isCash", "systemKey", "createdAt", "updatedAt")
SELECT 'acc-5208',
       p."code" || lpad((COALESCE(MAX(substring(c."code" FROM length(p."code") + 1)::int), 0) + 1)::text, 2, '0'),
       'الرواتب والأجور', 'EXPENSE', p."id", false, false, 'SALARIES', now(), now()
  FROM "Account" p
  LEFT JOIN "Account" c ON c."parentId" = p."id"
 WHERE p."id" = 'acc-52'
 GROUP BY p."id", p."code"
ON CONFLICT ("id") DO NOTHING;

-- ---------------------------------------------------------------------------------------------
-- 2. The 6 permission keys on the default roles (like week6_permissions ... week10_landed_cost).
--    مدير (role-admin) gets all 6; محاسب (role-accountant) gets attendance.view + the 4 payroll
--    keys (not attendance.manage). Each is appended at the END of the list, ONLY when the role
--    doesn't have it yet. Nothing is removed or re-ordered: a role edited on the roles screen
--    keeps its edit. role-superadmin is not touched (isSuperAdmin passes everything); بياع,
--    أمين مخزن and عرض فقط get none.
--    After this a new database has exactly DEFAULT_ROLES (src/utils/permissions/permissions.ts):
--      role-admin 94 -> 100, role-accountant 63 -> 68, role-sales 14, role-storekeeper 15,
--      role-viewer 11.
--    permissions.spec.ts parses these statements (one per key, in this order).

UPDATE "AppRole" SET permissions = array_append(permissions, 'attendance.view')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('attendance.view' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'attendance.manage')
 WHERE id IN ('role-admin') AND NOT ('attendance.manage' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'payroll.view')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('payroll.view' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'payroll.create')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('payroll.create' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'payroll.post')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('payroll.post' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'payroll.cancel')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('payroll.cancel' = ANY(permissions));
