-- Week 6 Task 1: the 6 new permission keys on the default roles (DATA ONLY, hand-written).
--
-- For each key, the default roles of the task's table get it appended at the END of their list,
-- ONLY when they don't have it yet (NOT (key = ANY(permissions))). Nothing is removed and nothing
-- is re-ordered: a role the client edited from the roles screen keeps its edit, it only gains the
-- new keys. role-superadmin is not touched (isSuperAdmin passes everything, its list stays []).
--
-- After this migration a new database has exactly DEFAULT_ROLES (src/utils/permissions/permissions.ts):
--   role-admin 60 -> 66, role-accountant 33 -> 38, role-sales 9 -> 10,
--   role-storekeeper 8 -> 10, role-viewer 6 -> 7.
-- permissions.spec.ts parses these statements (one per key, in this order).

UPDATE "AppRole" SET permissions = array_append(permissions, 'reports.daily')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('reports.daily' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'reports.sales')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('reports.sales' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'reports.purchases')
 WHERE id IN ('role-admin', 'role-accountant') AND NOT ('reports.purchases' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'reports.stock')
 WHERE id IN ('role-admin', 'role-accountant', 'role-storekeeper') AND NOT ('reports.stock' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'dashboard.view')
 WHERE id IN ('role-admin', 'role-accountant', 'role-sales', 'role-storekeeper', 'role-viewer') AND NOT ('dashboard.view' = ANY(permissions));

UPDATE "AppRole" SET permissions = array_append(permissions, 'backup.manage')
 WHERE id IN ('role-admin') AND NOT ('backup.manage' = ANY(permissions));
