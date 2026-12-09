// Starts the system WITHOUT Docker (Week 6 Task 9: the Windows service runs
//   C:\DrBa7r\runtime\node\node.exe C:\DrBa7r\app\scripts\start.js).
// Plain Node, no TypeScript, works on Windows and Linux. It does what the
// Dockerfile's CMD does, in the same order:
//   0. load the env file into process.env:
//        DRBA7R_ENV_FILE if set, else <app>/../config/.env (C:\DrBa7r\config\.env);
//        the file's values win over the machine's own variables,
//   1. prisma migrate deploy        (the local Prisma CLI, with THIS node.exe),
//   2. node scripts/seed-admin.js   (the first system administrator, only when
//                                    the User table is empty),
//   3. node dist/src/scripts/backfill-journal.js (missing journal entries;
//                                    creates nothing once done),
//   4. dist/src/main.js             (the API, in THIS process).
// Any step fails -> a clear message and exit code 1: the Windows service
// starts it again (and logs everything in C:\DrBa7r\logs).
// The Dockerfile does NOT use this file (its CMD is unchanged).
'use strict';

const { spawnSync } = require('child_process');
const { existsSync } = require('fs');
const path = require('path');

const APP_DIR = path.resolve(__dirname, '..');

function log(message) {
  console.log(`[start] ${new Date().toISOString()} ${message}`);
}

function fail(message) {
  console.error(`[start] ${new Date().toISOString()} FAILED: ${message}`);
  process.exit(1);
}

function loadEnv() {
  const file = process.env.DRBA7R_ENV_FILE
    ? path.resolve(process.env.DRBA7R_ENV_FILE)
    : path.resolve(APP_DIR, '..', 'config', '.env');
  if (!existsSync(file)) {
    fail(
      `env file not found: ${file} (set DRBA7R_ENV_FILE or create config/.env)`,
    );
  }
  // override: the install's config file is the truth for this service, even
  // when the machine has a PORT / NODE_ENV of its own.
  const result = require('dotenv').config({
    path: file,
    override: true,
    quiet: true,
  });
  if (result.error) fail(`can't read ${file}: ${result.error.message}`);
  log(`env loaded from ${file}`);
  for (const key of ['DATABASE_URL', 'JWT_SECRET']) {
    if (!process.env[key] || !process.env[key].trim()) {
      fail(`${key} is missing in ${file}`);
    }
  }
}

/** Runs `node <args>` in the app folder with the loaded env; exit != 0 -> fail. */
function step(name, args) {
  log(`${name} ...`);
  const result = spawnSync(process.execPath, args, {
    cwd: APP_DIR,
    env: process.env,
    stdio: 'inherit',
    windowsHide: true,
  });
  if (result.error) fail(`${name}: ${result.error.message}`);
  if (result.status !== 0) {
    fail(
      `${name} exited with ${result.status ?? result.signal}: the API is not started`,
    );
  }
  log(`${name} done`);
}

function main() {
  process.chdir(APP_DIR); // relative paths (prisma.config.ts, ./backups) = the app folder
  loadEnv();

  const prismaCli = path.join(APP_DIR, 'node_modules', 'prisma', 'build', 'index.js');
  const mainJs = path.join(APP_DIR, 'dist', 'src', 'main.js');
  const backfill = path.join(APP_DIR, 'dist', 'src', 'scripts', 'backfill-journal.js');
  for (const file of [prismaCli, mainJs, backfill]) {
    if (!existsSync(file)) fail(`missing ${file}: is the app folder complete?`);
  }

  step('1/4 prisma migrate deploy', [prismaCli, 'migrate', 'deploy']);
  step('2/4 seed admin', [path.join(APP_DIR, 'scripts', 'seed-admin.js')]);
  step('3/4 journal backfill', [backfill]);

  log('4/4 starting the API');
  process.on('unhandledRejection', (error) => {
    fail(`the API stopped: ${error instanceof Error ? error.stack : error}`);
  });
  require(mainJs);
}

main();
