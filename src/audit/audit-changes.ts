import { Prisma } from '../../generated/prisma/client.js';

/** One changed field of an UPDATE line in the audit log. */
export type AuditChange =
  | { from: unknown; to: unknown }
  | { changed: true } // the logo: never the base64 itself
  | { added: string[]; removed: string[] }; // a role's permissions

/** { field: change } + a few plain values (reason of a stock edit, countedLines, rows of an import). */
export type AuditChanges = Record<string, AuditChange | string | number>;

/**
 * Never compared: they change on every write or mean nothing to a reader
 * (modifiedDate = the @updatedAt column of the documents).
 */
const IGNORED = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'modifiedDate',
  'deletedAt',
]);

/** A column value (not a relation object, not an array of lines). */
function isScalar(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint' ||
    value instanceof Date ||
    Prisma.Decimal.isDecimal(value)
  );
}

/** Decimal / Date as strings (so "10.0000" and a Decimal(10) compare the way the DB stores them). */
function show(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (Prisma.Decimal.isDecimal(value)) return value.toString();
  if (typeof value === 'bigint') return value.toString();
  return value;
}

/**
 * PURE: the scalar fields that differ between two versions of the same row:
 * { field: { from, to } }. Only keys present in BOTH objects are compared,
 * so read `before` and `after` with the same select / include.
 * Ignores id, createdAt, updatedAt / modifiedDate, deletedAt, relations (objects) and arrays
 * (document lines: the caller adds `lines: { from: N, to: M }` itself).
 * `password` -> { from: '***', to: '***' }; `logo` -> { changed: true }.
 * No change at all -> null (the line is still written, with changes null).
 */
export function auditChanges(
  before: object | null | undefined,
  after: object | null | undefined,
): AuditChanges | null {
  if (!before || !after) return null;
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  const changes: AuditChanges = {};
  for (const key of Object.keys(a)) {
    if (IGNORED.has(key) || !(key in b)) continue;
    if (!isScalar(b[key]) || !isScalar(a[key])) continue;
    const from = show(b[key]);
    const to = show(a[key]);
    if (from === to) continue;
    if (key === 'password') changes[key] = { from: '***', to: '***' };
    else if (key === 'logo') changes[key] = { changed: true };
    else changes[key] = { from, to };
  }
  return Object.keys(changes).length ? changes : null;
}

/**
 * auditChanges(before, after) + the number of lines of a document whose
 * lines were replaced: changes.lines = { from: N, to: M } (always written
 * when the lines were sent, even N = M).
 */
export function auditChangesWithLines(
  before: object,
  after: object,
  linesFrom: number,
  linesTo: number,
): AuditChanges {
  return {
    ...(auditChanges(before, after) ?? {}),
    lines: { from: linesFrom, to: linesTo },
  };
}
