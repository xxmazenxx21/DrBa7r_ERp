import { spawnSync } from 'child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// Week 6 Task 9 fix: scripts/check-env.js, the .env safety check install.ps1
// runs with the bundled node.exe before it creates the Windows service.
// Runs the real script (the same dotenv call as scripts/start.js).
describe('scripts/check-env.js', () => {
  const script = join(__dirname, '..', '..', 'scripts', 'check-env.js');
  const SECRETS = ['DBPASS-x9', 'JWTSECRET-x9', 'ADMINPASS-x9'];
  const REQUIRED = [
    'DATABASE_URL',
    'JWT_SECRET',
    'JWT_EXPIRES_IN',
    'NODE_ENV',
    'PORT',
    'ADMIN_USERNAME',
    'ADMIN_PASSWORD',
    'BACKUP_DIR',
    'BACKUP_COPY_DIR',
    'PG_BIN_DIR',
    'FRONTEND_DIR',
    'WEB_PORT',
  ];
  const pairs = [
    "DATABASE_URL='postgresql://drba7r:DBPASS-x9@localhost:5432/drba7r?schema=public'",
    "JWT_SECRET='JWTSECRET-x9'",
    "JWT_EXPIRES_IN='12h'",
    "NODE_ENV='production'",
    "PORT='3000'",
    '# first start only (the system administrator is created when there is no user; removed after the install)',
    "ADMIN_USERNAME='owner'",
    "ADMIN_PASSWORD='ADMINPASS-x9'",
    "BACKUP_DIR='C:\\DrBa7r\\backups'",
    "BACKUP_COPY_DIR='D:\\DrBa7r-backups'",
    "PG_BIN_DIR='C:\\Program Files\\PostgreSQL\\17\\bin'",
  ];
  const comment =
    '# DrBa7r ERP settings, written by install.ps1 on 2026-12-08 14:03. Read by app\\scripts\\start.js.';
  const frontend = ["FRONTEND_DIR='C:\\DrBa7r\\frontend'", "WEB_PORT='8080'"];
  let dir: string;

  const write = (name: string, lines: string[]): string => {
    const file = join(dir, name);
    writeFileSync(file, lines.join('\r\n') + '\r\n'); // like Write-TextFile: CRLF, no BOM
    return file;
  };
  const run = (args: string[]) => {
    const r = spawnSync(process.execPath, [script, ...args], {
      encoding: 'utf8',
    });
    return { code: r.status, out: r.stdout + r.stderr };
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'drba7r-check-env-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('the .env install.ps1 wrote on the first Windows install (every setting inside the comment line) -> exit 1, the missing keys named, no value printed', () => {
    // PowerShell: 'a' + (Get-Date) + 'b', (x), (y) = 'a' + (Get-Date) + ('b', x, y):
    // the array is joined with spaces into the first element.
    const file = write('broken.env', [
      comment + ' ' + pairs.join(' '),
      ...frontend,
    ]);
    const r = run([file, ...REQUIRED]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('2 keys: FRONTEND_DIR, WEB_PORT');
    expect(r.out).toContain(
      'FAILED: missing or empty: DATABASE_URL, JWT_SECRET, JWT_EXPIRES_IN, NODE_ENV, PORT, ADMIN_USERNAME, ADMIN_PASSWORD, BACKUP_DIR, BACKUP_COPY_DIR, PG_BIN_DIR',
    );
    for (const secret of SECRETS) expect(r.out).not.toContain(secret);
  });

  it('the .env of the fixed step d (one KEY=value per line) -> exit 0, 12 keys, no value printed', () => {
    const file = write('good.env', [comment, ...pairs, ...frontend]);
    const r = run([file, ...REQUIRED]);
    expect(r.code).toBe(0);
    expect(r.out).toContain(`12 keys: ${REQUIRED.join(', ')}`);
    expect(r.out).toContain('ok: 12 required keys set');
    for (const secret of SECRETS) expect(r.out).not.toContain(secret);
  });

  it('a key with an empty value counts as missing; --absent=KEY fails while the key is there', () => {
    const file = write('empty.env', [
      comment,
      ...pairs.map((p) => (p.startsWith('PORT=') ? "PORT=''" : p)),
    ]);
    const r = run([file, 'DATABASE_URL', 'PORT', '--absent=ADMIN_PASSWORD']);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAILED: missing or empty: PORT');
    expect(r.out).toContain('FAILED: must not be there: ADMIN_PASSWORD');
  });

  it('after ADMIN_PASSWORD is removed: --absent=ADMIN_PASSWORD -> exit 0', () => {
    const file = write('after.env', [
      comment,
      ...pairs.filter((p) => !p.startsWith('ADMIN_PASSWORD=')),
    ]);
    const r = run([file, 'DATABASE_URL', '--absent=ADMIN_PASSWORD']);
    expect(r.code).toBe(0);
    expect(r.out).toContain(
      'ok: 1 required keys set, ADMIN_PASSWORD not there',
    );
  });

  it('a file that does not exist -> exit 2', () => {
    expect(run([join(dir, 'nope.env'), 'DATABASE_URL']).code).toBe(2);
  });

  it('loads nothing into its own process.env (the check never sets a variable)', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { checkEnvFile } = require(script) as {
      checkEnvFile: (
        f: string,
        r: string[],
      ) => { keys: string[]; missing: string[] };
    };
    const file = write('noload.env', ["CHECK_ENV_SPEC_ONLY='1'"]);
    const before = process.env.CHECK_ENV_SPEC_ONLY;
    expect(checkEnvFile(file, ['CHECK_ENV_SPEC_ONLY']).missing).toEqual([]);
    expect(process.env.CHECK_ENV_SPEC_ONLY).toBe(before);
  });
});
