// Checks an env file the way the service will read it (Week 6 Task 9 fix).
// install.ps1 runs it with the bundled node.exe right after writing
// C:\DrBa7r\config\.env, BEFORE the Windows service exists, and again after
// it removes ADMIN_PASSWORD:
//   node.exe app\scripts\check-env.js <env file> KEY1 KEY2 ... [--absent=KEY]
// It parses the file with the app's own dotenv and the same call start.js
// makes (config({ path, quiet }), here into an empty object so nothing is
// loaded), then:
//   every KEY must be there with a non-empty value,
//   every --absent=KEY must NOT be there.
// It prints KEY NAMES only, never a value (the file holds every secret).
// Exit 0 = ok, 1 = a key is missing / empty / should not be there, 2 = the
// file can't be read.
// Plain Node, no TypeScript (scripts/ is not built); the Dockerfile does not use it.
'use strict';

const { existsSync } = require('fs');
const path = require('path');

/**
 * @param {string} file the env file
 * @param {string[]} required keys that must have a non-empty value
 * @param {string[]} absent keys that must not be in the file
 * @returns {{ keys: string[], missing: string[], present: string[] }}
 */
function checkEnvFile(file, required, absent = []) {
  const parsed = {};
  const result = require('dotenv').config({
    path: file,
    processEnv: parsed, // not process.env: this check loads nothing
    quiet: true,
  });
  if (result.error) throw result.error;
  const keys = Object.keys(parsed);
  const missing = required.filter(
    (key) => typeof parsed[key] !== 'string' || parsed[key].trim() === '',
  );
  const present = absent.filter((key) => key in parsed);
  return { keys, missing, present };
}

function main(argv) {
  const say = (message) => console.log(`[check-env] ${message}`);
  const [fileArg, ...rest] = argv;
  if (!fileArg) {
    say('usage: node check-env.js <env file> KEY1 KEY2 ... [--absent=KEY]');
    return 2;
  }
  const file = path.resolve(fileArg);
  if (!existsSync(file)) {
    say(`FAILED: ${file} does not exist`);
    return 2;
  }
  const absent = rest
    .filter((a) => a.startsWith('--absent='))
    .map((a) => a.slice('--absent='.length));
  const required = rest.filter((a) => !a.startsWith('--absent='));

  let check;
  try {
    check = checkEnvFile(file, required, absent);
  } catch (error) {
    say(`FAILED: can't read ${file}: ${error.message}`);
    return 2;
  }
  say(`${file}: ${check.keys.length} keys: ${check.keys.join(', ') || '(none)'}`);
  if (check.missing.length > 0) {
    say(`FAILED: missing or empty: ${check.missing.join(', ')}`);
  }
  if (check.present.length > 0) {
    say(`FAILED: must not be there: ${check.present.join(', ')}`);
  }
  if (check.missing.length > 0 || check.present.length > 0) return 1;
  say(`ok: ${required.length} required keys set` + (absent.length ? `, ${absent.join(', ')} not there` : ''));
  return 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { checkEnvFile };
