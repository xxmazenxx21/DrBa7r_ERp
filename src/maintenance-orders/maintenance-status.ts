import { MaintenanceStatus } from '../../generated/prisma/enums.js';

/**
 * The status table of a maintenance order (Week 8 Task 3). PURE.
 *   RECEIVED -> IN_REPAIR <-> READY -> DELIVERED, and any status but
 *   CANCELLED -> CANCELLED.
 * SOURCES[to] = the statuses an order may have just before it. Nothing goes
 * back to RECEIVED.
 */
const { RECEIVED, IN_REPAIR, READY, DELIVERED } = MaintenanceStatus;

export const SOURCES: Record<MaintenanceStatus, MaintenanceStatus[]> = {
  RECEIVED: [],
  IN_REPAIR: [RECEIVED, READY],
  READY: [IN_REPAIR],
  DELIVERED: [READY],
  CANCELLED: [RECEIVED, IN_REPAIR, READY, DELIVERED],
};

/** Still with us: can be edited, take parts, be delivered. */
export const OPEN_STATUSES: MaintenanceStatus[] = [RECEIVED, IN_REPAIR, READY];
