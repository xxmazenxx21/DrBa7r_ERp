import { Prisma } from '../../generated/prisma/client.js';

/**
 * Locks a vehicle's row until the transaction ends: the ONE place that does
 * it (vehicle days: open, close, cancel; vehicle expenses: post, cancel).
 *
 * LOCK ORDER RULE: vehicle row (FOR NO KEY UPDATE) before any numbering.
 * NumberingService.next() also keeps its counter row locked until the
 * transaction ends (every entry takes the JE one, in recordDocument /
 * reverseDocument). Two transactions that take the two locks in opposite
 * orders wait for each other: PostgreSQL kills one of them (a deadlock, a
 * 500). So whoever will lock OR update the vehicle's row calls this first.
 *
 * FOR NO KEY UPDATE, never FOR UPDATE: inserting a journal line with a
 * vehicleId takes FOR KEY SHARE on the vehicle (the foreign key) AFTER its
 * entry's number (e.g. a manual entry, which doesn't call this). FOR UPDATE
 * would block that insert, and the deadlock would be back.
 */
export async function lockVehicle(
  tx: Prisma.TransactionClient,
  vehicleId: string,
): Promise<void> {
  await tx.$executeRaw`SELECT 1 FROM "Vehicle" WHERE "id" = ${vehicleId} FOR NO KEY UPDATE`;
}
