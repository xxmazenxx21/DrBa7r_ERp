import {
  backupConfig,
  backupFileName,
  dumpConnection,
  filesToDelete,
  parseBackupName,
} from './backup-files';

/** drba7r-<date>-0300.dump */
const at = (date: string, hhmm = '0300') => `drba7r-${date}-${hhmm}.dump`;

/** Every day from `from` to `to` (inclusive), "YYYY-MM-DD". */
function days(from: string, to: string): string[] {
  const out: string[] = [];
  for (
    let t = Date.parse(`${from}T00:00:00Z`);
    t <= Date.parse(`${to}T00:00:00Z`);
    t += 86_400_000
  ) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

describe('backup file names (Cairo time)', () => {
  it('backupFileName = drba7r-YYYY-MM-DD-HHmm.dump in Cairo time (UTC+2 in winter, +3 in summer)', () => {
    expect(backupFileName(new Date('2026-12-08T01:05:00Z'))).toBe(
      'drba7r-2026-12-08-0305.dump',
    );
    // 22:30 UTC on Dec 7 is already Dec 8 in Cairo
    expect(backupFileName(new Date('2026-12-07T22:30:00Z'))).toBe(
      'drba7r-2026-12-08-0030.dump',
    );
    // summer time (UTC+3)
    expect(backupFileName(new Date('2026-07-01T21:15:00Z'))).toBe(
      'drba7r-2026-07-02-0015.dump',
    );
  });

  it('parseBackupName: only the exact pattern', () => {
    expect(parseBackupName('drba7r-2026-12-08-0305.dump')).toEqual({
      name: 'drba7r-2026-12-08-0305.dump',
      date: '2026-12-08',
      month: '2026-12',
      stamp: '2026-12-08-0305',
    });
    for (const name of [
      'drba7r-2026-12-08-0305.dump.partial',
      'backup-status.json',
      'drba7r-2026-12-08.dump',
      'other-2026-12-08-0305.dump',
      'drba7r-2026-13-08-0305.dump',
      'drba7r-2026-12-08-2460.dump',
      'safety-drba7r-2026-12-08-0305.dump',
    ]) {
      expect(parseBackupName(name)).toBeNull();
    }
  });
});

describe('filesToDelete (retention: the last keepDays days + the first of each of the last keepMonths months)', () => {
  it('one backup a day for 14 months, today 2026-12-08, 30 days / 12 months: keeps 2026-11-09 ... 2026-12-08 + the 1st of 2026-01 ... 2026-11; deletes the rest', () => {
    const names = days('2025-10-01', '2026-12-08').map((d) => at(d));
    const deleted = filesToDelete(names, '2026-12-08', 30, 12);
    const kept = names.filter((n) => !deleted.includes(n));

    const expectedKept = [
      ...[
        '2026-01-01',
        '2026-02-01',
        '2026-03-01',
        '2026-04-01',
        '2026-05-01',
        '2026-06-01',
        '2026-07-01',
        '2026-08-01',
        '2026-09-01',
        '2026-10-01',
        '2026-11-01',
      ].map((d) => at(d)),
      ...days('2026-11-09', '2026-12-08').map((d) => at(d)),
    ];
    expect(kept).toEqual(expectedKept);
    // 2026-12-01 is inside the 30 days anyway; 2025-12 is the 13th month back
    expect(deleted).toContain(at('2025-12-01'));
    expect(deleted).toContain(at('2026-11-08'));
    expect(deleted).toHaveLength(names.length - expectedKept.length);
  });

  it('the FIRST backup of a month is the oldest one, even on the same day', () => {
    const names = [
      at('2026-05-03', '1500'),
      at('2026-05-03', '0300'),
      at('2026-05-20'),
      at('2026-12-08'), // the newest (always kept)
    ];
    expect(filesToDelete(names, '2026-12-08', 30, 12)).toEqual([
      at('2026-05-03', '1500'),
      at('2026-05-20'),
    ]);
  });

  it('day edges: keepDays 30 keeps today - 29, deletes today - 30', () => {
    const names = [at('2026-11-08'), at('2026-11-09'), at('2026-12-08')];
    // keepMonths 0: only the days count; with 12 months, 2026-11-08 is the
    // first backup of November -> kept
    expect(filesToDelete(names, '2026-12-08', 30, 0)).toEqual([
      at('2026-11-08'),
    ]);
    expect(filesToDelete(names, '2026-12-08', 30, 12)).toEqual([]);
  });

  it('the newest backup is always kept; names that are not backups are never returned', () => {
    const names = [
      at('2020-01-15'),
      at('2020-01-20'),
      'backup-status.json',
      'drba7r-2020-01-21-0300.dump.partial',
      'notes.txt',
    ];
    expect(filesToDelete(names, '2026-12-08', 30, 12)).toEqual([
      at('2020-01-15'),
    ]);
    expect(filesToDelete([], '2026-12-08', 30, 12)).toEqual([]);
  });

  it('a date after today is kept (a wrong clock never deletes the newest files)', () => {
    expect(
      filesToDelete([at('2026-12-20'), at('2026-12-08')], '2026-12-08', 30, 12),
    ).toEqual([]);
  });
});

describe('dumpConnection (pg_dump gets no password and no ?schema=)', () => {
  it("drops the password (-> PGPASSWORD) and Prisma's schema parameter, keeps the others", () => {
    expect(
      dumpConnection('postgresql://erp:erp_password@db:5432/erp?schema=public'),
    ).toEqual({
      url: 'postgresql://erp@db:5432/erp',
      password: 'erp_password',
    });
    expect(
      dumpConnection(
        'postgresql://erp:p%40ss%3Aword@localhost:5433/drba7r_test?schema=public&sslmode=require',
      ),
    ).toEqual({
      url: 'postgresql://erp@localhost:5433/drba7r_test?sslmode=require',
      password: 'p@ss:word',
    });
  });
});

describe('backupConfig (.env)', () => {
  it('defaults: ./backups (absolute), no copy, 30 days, 12 months, the PATH, automatic', () => {
    const { config, warnings } = backupConfig({});
    expect(config).toEqual({
      dir: expect.stringMatching(/backups$/) as string,
      copyDir: null,
      keepDays: 30,
      keepMonths: 12,
      pgBinDir: null,
      auto: true,
    });
    expect(warnings).toEqual([]);
  });

  it('never automatic when NODE_ENV=test; BACKUP_AUTO=false turns it off', () => {
    expect(
      backupConfig({ NODE_ENV: 'test', BACKUP_AUTO: 'true' }).config.auto,
    ).toBe(false);
    expect(backupConfig({ BACKUP_AUTO: 'false' }).config.auto).toBe(false);
  });

  it('a bad number -> the default + a warning', () => {
    const { config, warnings } = backupConfig({
      BACKUP_KEEP_DAYS: '0',
      BACKUP_KEEP_MONTHS: 'abc',
      BACKUP_COPY_DIR: '/mnt/copy',
      PG_BIN_DIR: '/usr/lib/postgresql/17/bin',
    });
    expect([config.keepDays, config.keepMonths]).toEqual([30, 12]);
    expect(config.copyDir).toBe('/mnt/copy');
    expect(config.pgBinDir).toBe('/usr/lib/postgresql/17/bin');
    expect(warnings).toHaveLength(2);
  });
});
