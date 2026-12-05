-- Week 5 Task 3 (data only, no schema change): a deleted user frees its email
-- and its employee, so they can be given to a new user (decision 10).
-- Since this task DELETE /users/:id does the same for every new delete; this
-- migration does it for the users deleted before it. Nothing else changes.
UPDATE "User" SET "email" = NULL, "employeeId" = NULL WHERE "deletedAt" IS NOT NULL;
