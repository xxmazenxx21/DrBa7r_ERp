/**
 * Runs ONCE before the e2e tests (jest "globalSetup"): a brand-new empty
 * test database, exactly like `docker compose down -v && up` gives before
 * W2-0 of requests.http.
 *   1. refuse unless the database name of DATABASE_URL_TEST ends with "_test"
 *      (so a wrong .env can never wipe the real data);
 *   2. DROP DATABASE IF EXISTS ... WITH (FORCE) + CREATE DATABASE, through the
 *      "postgres" maintenance database of the same server;
 *   3. npx prisma migrate deploy (every migration, like the container start);
 *   4. node scripts/seed-admin.js (the system administrator admin / admin123).
 */
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { config } from 'dotenv';
import { Client } from 'pg';

export default async function globalSetup(): Promise<void> {
  config({ quiet: true });
  const testUrl = process.env.DATABASE_URL_TEST;
  if (!testUrl) {
    throw new Error(
      'DATABASE_URL_TEST is missing: add it to .env (see .env.example)',
    );
  }
  const url = new URL(testUrl);
  const dbName = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to run the e2e tests: the database "${dbName}" of DATABASE_URL_TEST ` +
        'does not end with "_test" (the tests DELETE that database).',
    );
  }

  // The maintenance database of the same server.
  const adminUrl = new URL(testUrl);
  adminUrl.pathname = '/postgres';
  adminUrl.search = '';
  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const quoted = `"${dbName.replace(/"/g, '""')}"`;
    await client.query(`DROP DATABASE IF EXISTS ${quoted} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${quoted}`);
  } finally {
    await client.end();
  }

  const root = join(__dirname, '..', '..');
  const env = {
    ...process.env,
    DATABASE_URL: testUrl,
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'admin123',
  };
  execSync('npx prisma migrate deploy', { cwd: root, env, stdio: 'pipe' });
  execSync('node scripts/seed-admin.js', { cwd: root, env, stdio: 'pipe' });
  console.log(`\n[e2e] database "${dbName}" re-created, migrated and seeded`);
}
