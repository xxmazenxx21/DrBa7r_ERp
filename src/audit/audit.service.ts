import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditAction } from '../../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../guards/auth.guard';
import { hideSalary } from '../employees/salary-fields';
import { ok } from '../utils/response/response';
import { pageArgs, paginated } from '../utils/pagination/pagination';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';
import type { AuditChanges } from './audit-changes';

export interface AuditInput {
  user: AuthUser | null; // null only for LOGIN_FAILED of an unknown username
  username?: string; // for LOGIN / LOGIN_FAILED (the typed one)
  action: AuditAction;
  entityType: string; // the Prisma model name: 'SalesInvoice', 'Customer', 'AppRole', 'CompanySetting' ...
  entityId?: string | null;
  entityCode?: string | null; // code / username / name when there is no code
  branchId?: string | null;
  changes?: AuditChanges | Prisma.InputJsonObject | null; // UPDATE: auditChanges(); IMPORT: { rows }
  ip?: string | null; // default: the ip AuthGuard copied onto the user
}

/** VarChar(50) columns: a longer name / typed username is cut, never an error. */
const cut = (value: string | null | undefined, max = 50) =>
  value == null ? null : value.slice(0, max);

/**
 * The midnight that starts the Cairo calendar day `ymd` ("2026-12-01"), as a
 * UTC instant. Cairo is UTC+2 or UTC+3 (summer time), so the offset is read
 * from Intl for that very day instead of being hard-coded.
 */
export function cairoDayStart(ymd: string): Date {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  const utcMidnight = Date.UTC(y, m - 1, d);
  const offsetAt = (t: number) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Cairo',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(new Date(t));
    const get = (type: string) =>
      Number(parts.find((p) => p.type === type)?.value);
    const asUtc = Date.UTC(
      get('year'),
      get('month') - 1,
      get('day'),
      get('hour'),
      get('minute'),
      get('second'),
    );
    return asUtc - t; // Cairo wall clock - UTC, in ms
  };
  let start = utcMidnight - offsetAt(utcMidnight);
  start = utcMidnight - offsetAt(start); // re-read at the real instant (DST day)
  return new Date(start);
}

/**
 * THE ONLY code that writes AuditLog (Week 5 rule 4): one line per write
 * operation, written with the CALLER's tx so it commits (or rolls back)
 * with the operation itself. Never updated, never deleted.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Takes the caller's tx (or this.prisma for login); never opens its own transaction. */
  async log(
    db: Prisma.TransactionClient | PrismaService,
    input: AuditInput,
  ): Promise<void> {
    await db.auditLog.create({
      data: {
        userId: input.user?.id ?? null,
        username: cut(input.username ?? input.user?.username ?? '') ?? '',
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        entityCode: cut(input.entityCode),
        branchId: input.branchId ?? null,
        // undefined = SQL NULL; the values are plain strings / numbers / booleans / null
        changes: (input.changes ?? undefined) as
          Prisma.InputJsonValue | undefined,
        ip: cut(input.ip ?? input.user?.ip ?? null, 64),
      },
    });
  }

  /**
   * GET /audit-logs: newest first, paginated, not branch-scoped (audit.view sees everything,
   * but the money of a salary, an advance or a payroll: payroll.view, hideSalary()).
   */
  async findAll(query: AuditLogQueryDto, user: AuthUser) {
    const createdAt: Prisma.DateTimeFilter = {};
    if (query.dateFrom) createdAt.gte = cairoDayStart(query.dateFrom);
    if (query.dateTo) {
      // the whole dateTo day: before the start of the next Cairo day
      const next = new Date(`${query.dateTo.slice(0, 10)}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      createdAt.lt = cairoDayStart(next.toISOString());
    }
    const where: Prisma.AuditLogWhereInput = {
      action: query.action,
      userId: query.userId,
      entityType: query.entityType,
      entityId: query.entityId,
      entityCode: query.entityCode,
      branchId: query.branchId,
      ...(query.dateFrom || query.dateTo ? { createdAt } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          createdAt: true,
          userId: true,
          username: true,
          action: true,
          entityType: true,
          entityId: true,
          entityCode: true,
          branchId: true,
          changes: true,
          ip: true,
        },
        ...pageArgs(query),
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return ok(
      'Audit logs returned successfully',
      paginated(
        items.map((line) => hideSalary(line, user)),
        total,
        query,
      ),
    );
  }
}
