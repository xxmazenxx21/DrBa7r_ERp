import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { execFile } from 'child_process';
import { promisify } from 'util';
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from 'fs/promises';
import { join } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { ErrorCode, errorBody } from '../utils/errors/error-codes';
import { APP_VERSION } from './app-version';
import {
  BackupConfig,
  backupConfig,
  backupFileName,
  cairoStamp,
  dumpConnection,
  filesToDelete,
  parseBackupName,
} from './backup-files';

const run = promisify(execFile);

/** backup-status.json in BACKUP_DIR: the state of the last backups (no table). */
interface BackupStatusFile {
  lastBackupAt: string | null; // ISO time of the last GOOD backup
  lastFile: string | null;
  size: number | null; // bytes
  copyOk: boolean | null; // null = no BACKUP_COPY_DIR
  lastError: string | null; // the last failure, cleared by the next good backup
  lastErrorAt: string | null;
}

const EMPTY_STATUS: BackupStatusFile = {
  lastBackupAt: null,
  lastFile: null,
  size: null,
  copyOk: null,
  lastError: null,
  lastErrorAt: null,
};

const STATUS_FILE = 'backup-status.json';
const FIRST_RUN_MS = 60_000; // 1 minute after start
const EVERY_MS = 60 * 60_000; // then every hour
const WARNING_MS = 48 * 60 * 60_000; // no good backup for 48 hours -> warning
const DB_CHECK_MS = 5_000;

/**
 * The automatic backup (Week 6 Task 8, decision 17): pg_dump every day,
 * a second copy, retention, backup-status.json, the "backup now" button and
 * the system status. Restoring is NOT here: scripts/restore.sh (by hand).
 *
 * Backup times are real time (new Date()), like createdAt: they are not a
 * business date, so the fixed clock of the tests (rule 6) doesn't apply.
 */
@Injectable()
export class BackupService implements OnApplicationBootstrap {
  private readonly logger = new Logger(BackupService.name);
  private readonly config: BackupConfig;
  private running = false; // ONE backup at a time (this process)

  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduler: SchedulerRegistry,
  ) {
    const { config, warnings } = backupConfig();
    this.config = config;
    for (const warning of warnings) this.logger.warn(warning);
  }

  /**
   * BACKUP_AUTO (default true, never when NODE_ENV=test): 1 minute after
   * start, then every hour, take a backup when BACKUP_DIR has no file of
   * today's Cairo date. The timers are in the SchedulerRegistry, which clears
   * them when the app closes.
   */
  onApplicationBootstrap(): void {
    if (!this.config.auto) return;
    this.logger.log(
      `Automatic backup on: ${this.config.dir}` +
        (this.config.copyDir ? ` (copy: ${this.config.copyDir})` : ''),
    );
    const tick = () => void this.autoBackup();
    this.scheduler.addTimeout('backup-first', setTimeout(tick, FIRST_RUN_MS));
    this.scheduler.addInterval('backup-hourly', setInterval(tick, EVERY_MS));
  }

  /** The scheduled check: today's backup missing -> take it. Never throws. */
  private async autoBackup(): Promise<void> {
    if (this.running) return;
    try {
      const today = cairoStamp(new Date()).date;
      const names = await this.backupNames(this.config.dir);
      if (names.some((n) => parseBackupName(n)?.date === today)) return;
      await this.backup();
    } catch {
      // already logged and written to lastError by backup()
    }
  }

  /** SELECT 1, at most 5 seconds: true = the database answers. */
  async databaseOk(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), DB_CHECK_MS);
        }),
      ]);
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /** GET /health: { status, version, database }. */
  async health() {
    const ok = await this.databaseOk();
    return {
      ok,
      body: {
        status: ok ? 'ok' : 'error',
        version: APP_VERSION,
        database: ok ? 'ok' : 'down',
      },
    };
  }

  /** GET /system/status. */
  async status() {
    const [databaseOk, saved] = await Promise.all([
      this.databaseOk(),
      this.readStatus(),
    ]);
    const last = saved.lastBackupAt ? Date.parse(saved.lastBackupAt) : NaN;
    const backupWarning =
      Number.isNaN(last) ||
      Date.now() - last > WARNING_MS ||
      saved.copyOk === false;
    return {
      version: APP_VERSION,
      database: databaseOk ? 'ok' : 'down',
      lastBackupAt: saved.lastBackupAt,
      lastBackupFile: saved.lastFile,
      lastBackupSize: saved.size,
      backupCopyOk: saved.copyOk,
      backupDir: this.config.dir,
      backupCopyDir: this.config.copyDir,
      lastError: saved.lastError,
      backupWarning,
    };
  }

  /** GET /system/backups: the backup files of BACKUP_DIR, newest first. */
  async list() {
    const names = await this.backupNames(this.config.dir);
    const copies = this.config.copyDir
      ? new Set(await this.backupNames(this.config.copyDir))
      : new Set<string>();
    const files: {
      fileName: string;
      size: number;
      createdAt: string;
      inCopyDir: boolean;
    }[] = [];
    for (const name of names) {
      const info = await stat(join(this.config.dir, name)).catch(() => null);
      if (!info) continue; // deleted meanwhile
      files.push({
        fileName: name,
        size: info.size,
        createdAt: info.mtime.toISOString(),
        inCopyDir: copies.has(name),
      });
    }
    return files.sort((a, b) => b.fileName.localeCompare(a.fileName));
  }

  /**
   * One backup (the button and the schedule):
   *   1. pg_dump --format=custom --no-owner into <name>.partial (execFile, no
   *      shell; the password in PGPASSWORD),
   *   2. pg_restore --list on it (a file it can't read is not a backup),
   *   3. rename to drba7r-YYYY-MM-DD-HHmm.dump (Cairo time; a second backup in
   *      the same minute replaces the first),
   *   4. the copy to BACKUP_COPY_DIR (a failed copy = copyOk false, the backup
   *      itself is still good),
   *   5. retention in both folders, 6. backup-status.json.
   * Another backup running -> 409 INVALID_STATUS. A failure -> 500
   * BACKUP_FAILED "Backup failed"; the details only in the log and lastError.
   */
  async backup(): Promise<{
    fileName: string;
    size: number;
    copyOk: boolean | null;
  }> {
    if (this.running) {
      throw new ConflictException(
        errorBody(409, 'A backup is already running', ErrorCode.INVALID_STATUS),
      );
    }
    this.running = true;
    try {
      return await this.takeBackup();
    } finally {
      this.running = false;
    }
  }

  private async takeBackup() {
    const at = new Date();
    const fileName = backupFileName(at);
    const file = join(this.config.dir, fileName);
    const partial = `${file}.partial`;
    let size: number;
    try {
      await mkdir(this.config.dir, { recursive: true });
      const { url, password } = dumpConnection(process.env.DATABASE_URL ?? '');
      const env = { ...process.env, PGPASSWORD: password };
      await this.exec(
        'pg_dump',
        [
          '--format=custom',
          '--no-owner',
          `--file=${partial}`,
          `--dbname=${url}`,
        ],
        env,
      );
      await this.exec('pg_restore', ['--list', partial], env);
      await rename(partial, file);
      size = (await stat(file)).size;
    } catch (error) {
      await unlink(partial).catch(() => undefined);
      const message = this.describe(error);
      this.logger.error(`Backup failed: ${message}`);
      await this.writeStatus({
        ...(await this.readStatus()),
        lastError: message,
        lastErrorAt: new Date().toISOString(),
      });
      throw new InternalServerErrorException(
        errorBody(500, 'Backup failed', ErrorCode.BACKUP_FAILED),
      );
    }

    const copyOk = await this.copy(fileName);
    const today = cairoStamp(at).date;
    await this.applyRetention(this.config.dir, today);
    if (this.config.copyDir && copyOk)
      await this.applyRetention(this.config.copyDir, today);

    await this.writeStatus({
      lastBackupAt: at.toISOString(),
      lastFile: fileName,
      size,
      copyOk,
      lastError: null,
      lastErrorAt: null,
    });
    this.logger.log(
      `Backup ${fileName} (${size} bytes)` +
        (copyOk === null ? '' : copyOk ? ', copied' : ', COPY FAILED'),
    );
    return { fileName, size, copyOk };
  }

  /** The second copy: null = no BACKUP_COPY_DIR, false = it failed (logged). */
  private async copy(fileName: string): Promise<boolean | null> {
    const dir = this.config.copyDir;
    if (!dir) return null;
    const target = join(dir, fileName);
    try {
      await mkdir(dir, { recursive: true });
      await copyFile(join(this.config.dir, fileName), `${target}.partial`);
      await rename(`${target}.partial`, target);
      return true;
    } catch (error) {
      await unlink(`${target}.partial`).catch(() => undefined);
      this.logger.warn(`Backup copy to ${dir} failed: ${this.describe(error)}`);
      return false;
    }
  }

  /** Deletes the backups filesToDelete() names (only backup file names). */
  private async applyRetention(dir: string, today: string): Promise<void> {
    const names = await this.backupNames(dir);
    const old = filesToDelete(
      names,
      today,
      this.config.keepDays,
      this.config.keepMonths,
    );
    for (const name of old) {
      await unlink(join(dir, name)).then(
        () => this.logger.log(`Old backup deleted: ${join(dir, name)}`),
        (error) =>
          this.logger.warn(
            `Could not delete ${join(dir, name)}: ${this.describe(error)}`,
          ),
      );
    }
  }

  /** The backup file names of a folder (missing folder -> []). */
  private async backupNames(dir: string): Promise<string[]> {
    const names = await readdir(dir).catch(() => [] as string[]);
    return names.filter((name) => parseBackupName(name) !== null);
  }

  /** pg_dump / pg_restore from PG_BIN_DIR (or the PATH), without a shell. */
  private async exec(
    tool: 'pg_dump' | 'pg_restore',
    args: string[],
    env: NodeJS.ProcessEnv,
  ): Promise<void> {
    const exe = process.platform === 'win32' ? `${tool}.exe` : tool;
    const bin = this.config.pgBinDir ? join(this.config.pgBinDir, exe) : exe;
    try {
      await run(bin, args, {
        env,
        windowsHide: true,
        maxBuffer: 64 * 1024 * 1024, // pg_restore --list of a big database
      });
    } catch (error) {
      const stderr = (error as { stderr?: string }).stderr?.trim();
      throw new Error(`${tool} failed: ${stderr || (error as Error).message}`);
    }
  }

  private describe(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    return message.length > 500 ? `${message.slice(0, 500)}…` : message;
  }

  private async readStatus(): Promise<BackupStatusFile> {
    try {
      const raw = await readFile(join(this.config.dir, STATUS_FILE), 'utf8');
      return {
        ...EMPTY_STATUS,
        ...(JSON.parse(raw) as Partial<BackupStatusFile>),
      };
    } catch {
      return { ...EMPTY_STATUS };
    }
  }

  /** Writes backup-status.json (temp file + rename). A failure is only logged. */
  private async writeStatus(status: BackupStatusFile): Promise<void> {
    const file = join(this.config.dir, STATUS_FILE);
    try {
      await mkdir(this.config.dir, { recursive: true });
      await writeFile(`${file}.tmp`, JSON.stringify(status, null, 2) + '\n');
      await rename(`${file}.tmp`, file);
    } catch (error) {
      this.logger.error(`Could not write ${file}: ${this.describe(error)}`);
    }
  }
}
