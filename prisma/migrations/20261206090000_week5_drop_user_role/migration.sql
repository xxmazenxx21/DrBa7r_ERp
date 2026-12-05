-- ============================================================================
-- Week 5 Task 2 (hand-written): the role of a user is now ONLY User.roleId
-- (a row of AppRole). The old enum column User.role and the enum "Role" go.
-- Order: data first, then the constraint, then the drops.
-- ============================================================================

-- 1) A user still without a role row (made by POST /users or the temporary
--    signup after Task 1) gets the row of its old enum value, exactly like the
--    UPDATE of week5_setup. Soft-deleted users included. "role" is NOT NULL and
--    the CASE covers its 5 values, so no user is left with a null roleId.
UPDATE "User" SET "roleId" = CASE "role"
    WHEN 'SUPERADMIN' THEN 'role-superadmin'
    WHEN 'ADMIN' THEN 'role-admin'
    WHEN 'ACCOUNTANT' THEN 'role-accountant'
    WHEN 'SALES' THEN 'role-sales'
    WHEN 'USER' THEN 'role-viewer'
  END
WHERE "roleId" IS NULL;

-- 2) roleId becomes required. The foreign key is re-created with the action
--    Prisma uses for a required relation (ON DELETE RESTRICT instead of SET NULL:
--    a role that users still have can never be removed under them).
ALTER TABLE "User" DROP CONSTRAINT "User_roleId_fkey";
ALTER TABLE "User" ALTER COLUMN "roleId" SET NOT NULL;
ALTER TABLE "User" ADD CONSTRAINT "User_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "AppRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 3) The old column and its enum.
ALTER TABLE "User" DROP COLUMN "role";
DROP TYPE "Role";
