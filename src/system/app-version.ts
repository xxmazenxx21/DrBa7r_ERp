import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';

/**
 * The system's version = "version" of its package.json, read ONCE when the
 * API starts (Week 6 Task 8). The file is looked for from this folder upwards,
 * so it is found from src/system (ts / the e2e) and from dist/src/system
 * (Docker, the Windows install).
 */
function readVersion(): string {
  let dir = __dirname;
  for (let i = 0; i < 6; i++) {
    const file = join(dir, 'package.json');
    if (existsSync(file)) {
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as {
        name?: string;
        version?: string;
      };
      if (pkg.name === 'drba7r' && pkg.version) return pkg.version;
    }
    dir = dirname(dir);
  }
  return 'unknown';
}

export const APP_VERSION = readVersion();
