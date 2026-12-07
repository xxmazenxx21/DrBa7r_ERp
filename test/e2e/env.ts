/**
 * Runs before the e2e test file (jest "setupFiles"), BEFORE any import of the
 * app: the app then reads these values like it reads a real environment.
 *   - DATABASE_URL = DATABASE_URL_TEST (from .env): the tests never touch
 *     the real database; global-setup.ts wipes and re-creates this one.
 *   - NODE_ENV=test + APP_FIXED_NOW: the fixed clock (src/utils/clock.ts),
 *     "today" is 2026-12-07 10:00 Cairo time inside the tests only.
 *   - JWT_SECRET: a secret for the tests only.
 *   - BACKUP_DIR: a new temp folder (Week 6 Task 8), never the real backups;
 *     no second copy. The automatic backup is always off when NODE_ENV=test.
 */
import { config } from 'dotenv';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

config({ quiet: true });

const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl) {
  throw new Error(
    'DATABASE_URL_TEST is missing: add it to .env (see .env.example), e.g. ' +
      'postgresql://erp:erp_password@localhost:5433/drba7r_test?schema=public',
  );
}

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = testUrl;
process.env.APP_FIXED_NOW = '2026-12-07T10:00:00+02:00';
process.env.JWT_SECRET = 'e2e-test-secret-not-for-production';
process.env.JWT_EXPIRES_IN = '12h';
process.env.BACKUP_DIR = join(
  tmpdir(),
  `drba7r-e2e-backups-${process.pid}-${Date.now()}`,
);
delete process.env.BACKUP_COPY_DIR;
