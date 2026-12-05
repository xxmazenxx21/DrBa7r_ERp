// Product enums come straight from the Prisma schema (single source of truth).
// ItemType: STOCK = مخزني, SERVICE = خدمي
// CostingMethod: WEIGHTED_AVERAGE = متوسط التكلفة المرجح
// (The old Role enum was removed in Week 5 Task 2: a user's role is User.roleId,
// a row of AppRole, and the guard checks permissions; see permissions.ts.)
export { ItemType, CostingMethod } from '../../../generated/prisma/enums.js';
