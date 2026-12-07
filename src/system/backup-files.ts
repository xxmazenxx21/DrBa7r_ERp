/**
 * The pure parts of the backup (Week 6 Task 8, decision 17): the file name,
 * the retention rule, the pg_dump connection and the settings. No file system,
 * no clock, no database: unit tests in backup-files.spec.ts.
 */
import { resolve } from 'path';

/** drba7r-2026-12-08-0300.dump: the name of EVERY backup file (Cairo time). */
const BACKUP_NAME = /^drba7r-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})\.dump$/;

/** The parts of a backup file name, or null when it is not one. */
export interface BackupName {
  name: string;
  date: string; // "2026-12-08" (Cairo day)
  month: string; // "2026-12"
  stamp: string; // "2026-12-08-0300" (sorts like the time)
}

export function parseBackupName(name: string): BackupName | null {
  const m = BACKUP_NAME.exec(name);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m;
  if (Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31)
    return null;
  if (Number(h) > 23 || Number(mi) > 59) return null;
  return {
    name,
    date: `${y}-${mo}-${d}`,
    month: `${y}-${mo}`,
    stamp: `${y}-${mo}-${d}-${h}${mi}`,
  };
}

/** The Cairo day and minute of a moment: { date: "2026-12-08", hhmm: "0300" }. */
export function cairoStamp(at: Date): { date: string; hhmm: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '00';
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    hhmm: `${part('hour')}${part('minute')}`,
  };
}

/** The file name of a backup taken at `at` (Cairo time): drba7r-YYYY-MM-DD-HHmm.dump. */
export function backupFileName(at: Date): string {
  const { date, hhmm } = cairoStamp(at);
  return `drba7r-${date}-${hhmm}.dump`;
}

/** Whole days from `from` to `to` ("YYYY-MM-DD", calendar days). */
function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );
}

/** Whole months from `from` to `to` ("YYYY-MM"). */
function monthsBetween(from: string, to: string): number {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return ty * 12 + tm - (fy * 12 + fm);
}

/**
 * The retention rule (الاحتفاظ), applied to the names of ONE folder:
 *   - keep every backup of the last `keepDays` days (today and the
 *     keepDays - 1 days before it; a date after today is kept too),
 *   - keep the FIRST backup of each of the last `keepMonths` months (this
 *     month and the keepMonths - 1 months before it),
 *   - always keep the newest backup (even if the rule would drop it).
 * Returns the backup files to delete, oldest first. A name that is not a
 * backup file name (drba7r-YYYY-MM-DD-HHmm.dump) is never returned.
 * `today` = the Cairo day "YYYY-MM-DD".
 */
export function filesToDelete(
  names: string[],
  today: string,
  keepDays: number,
  keepMonths: number,
): string[] {
  const backups = names
    .map(parseBackupName)
    .filter((b): b is BackupName => b !== null)
    .sort(
      (a, b) => a.stamp.localeCompare(b.stamp) || a.name.localeCompare(b.name),
    );
  if (backups.length === 0) return [];

  const keep = new Set<string>([backups[backups.length - 1].name]);
  const thisMonth = today.slice(0, 7);
  const firstOfMonth = new Set<string>();
  for (const b of backups) {
    if (daysBetween(b.date, today) < keepDays) keep.add(b.name);
    if (!firstOfMonth.has(b.month)) {
      firstOfMonth.add(b.month); // backups are oldest first: this is the first
      if (monthsBetween(b.month, thisMonth) < keepMonths) keep.add(b.name);
    }
  }
  return backups.filter((b) => !keep.has(b.name)).map((b) => b.name);
}

/**
 * The connection pg_dump gets: DATABASE_URL without the password (it goes in
 * PGPASSWORD, so it is never on a command line or in an error message) and
 * without Prisma's ?schema= parameter (libpq refuses an unknown parameter).
 * Other parameters (sslmode ...) are kept.
 */
export function dumpConnection(databaseUrl: string): {
  url: string;
  password: string;
} {
  const url = new URL(databaseUrl);
  const password = decodeURIComponent(url.password);
  url.password = '';
  url.searchParams.delete('schema');
  return { url: url.toString().replace(/\?$/, ''), password };
}

/** The backup settings (.env, see .env.example). */
export interface BackupConfig {
  dir: string; // BACKUP_DIR, absolute
  copyDir: string | null; // BACKUP_COPY_DIR, absolute; null = no second copy
  keepDays: number; // BACKUP_KEEP_DAYS
  keepMonths: number; // BACKUP_KEEP_MONTHS
  pgBinDir: string | null; // PG_BIN_DIR; null = pg_dump / pg_restore from the PATH
  auto: boolean; // BACKUP_AUTO (always false when NODE_ENV=test)
}

/** A setting that could not be read: its default is used (and logged). */
export type ConfigWarning = string;

function wholeNumber(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: number,
  min: number,
  warnings: ConfigWarning[],
): number {
  const raw = env[key]?.trim();
  if (!raw) return fallback;
  if (/^\d+$/.test(raw) && Number(raw) >= min) return Number(raw);
  warnings.push(
    `${key}="${raw}" is not a whole number >= ${min}: using ${fallback}`,
  );
  return fallback;
}

/** Reads the backup settings from the environment. */
export function backupConfig(env: NodeJS.ProcessEnv = process.env): {
  config: BackupConfig;
  warnings: ConfigWarning[];
} {
  const warnings: ConfigWarning[] = [];
  const copy = env.BACKUP_COPY_DIR?.trim();
  const bin = env.PG_BIN_DIR?.trim();

  let auto = true;
  const rawAuto = env.BACKUP_AUTO?.trim().toLowerCase();
  if (rawAuto === 'false') auto = false;
  else if (rawAuto && rawAuto !== 'true')
    warnings.push(
      `BACKUP_AUTO="${env.BACKUP_AUTO}" is not true / false: using true`,
    );
  if (env.NODE_ENV === 'test') auto = false; // never automatic in the tests

  return {
    config: {
      dir: resolve(env.BACKUP_DIR?.trim() || './backups'),
      copyDir: copy ? resolve(copy) : null,
      keepDays: wholeNumber(env, 'BACKUP_KEEP_DAYS', 30, 1, warnings),
      keepMonths: wholeNumber(env, 'BACKUP_KEEP_MONTHS', 12, 0, warnings),
      pgBinDir: bin || null,
      auto,
    },
    warnings,
  };
}
