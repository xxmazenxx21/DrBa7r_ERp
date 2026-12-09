import { Logger } from '@nestjs/common';
import express from 'express';
import { existsSync } from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { join, resolve } from 'path';

/**
 * The frontend's static build on its OWN port (Week 6 Task 9, the Windows
 * install): when FRONTEND_DIR is set, main.ts starts this second, plain
 * express server on WEB_PORT (default 8080), fully separate from the API port,
 * so a frontend route such as /products never meets the API's GET /products.
 *   - a file of the folder -> that file (index.html is never cached, so a new
 *     frontend build shows at once; the hashed assets/ files may be cached),
 *   - any other GET / HEAD path -> index.html (SPA fallback: React Router
 *     draws the page in the browser),
 *   - no auth: the frontend's files are public, the API checks the token.
 * FRONTEND_DIR not set -> this is never called and nothing changes.
 * A folder without index.html or a bad WEB_PORT -> frontendConfig() throws
 * before the API starts; a port in use -> the promise rejects. Either way
 * the process exits (the Windows service retries and logs the reason).
 */
export interface FrontendConfig {
  root: string; // FRONTEND_DIR, absolute
  port: number; // WEB_PORT
}

/**
 * FRONTEND_DIR / WEB_PORT read and checked BEFORE the API starts: null = not
 * set (nothing changes); no index.html or a bad port -> throws.
 */
export function frontendConfig(
  env: NodeJS.ProcessEnv = process.env,
): FrontendConfig | null {
  const dir = env.FRONTEND_DIR?.trim();
  if (!dir) return null;
  const root = resolve(dir);
  if (!existsSync(join(root, 'index.html'))) {
    throw new Error(
      `FRONTEND_DIR=${root} has no index.html: build the frontend`,
    );
  }
  return { root, port: webPort(env.WEB_PORT) };
}

export function startFrontendServer({
  root,
  port,
}: FrontendConfig): Promise<Server> {
  const index = join(root, 'index.html');

  const web = express();
  web.disable('x-powered-by');
  web.use(
    express.static(root, {
      index: 'index.html',
      setHeaders: (res, path) => {
        if (path.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );
  // SPA fallback: every GET / HEAD that is not a file of the folder.
  web.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(index);
  });

  return new Promise((resolvePromise, reject) => {
    const server = web.listen(port);
    server.once('listening', () => {
      const { port: actual } = server.address() as AddressInfo;
      new Logger('Frontend').log(`Serving ${root} on port ${actual}`);
      resolvePromise(server);
    });
    server.once('error', reject);
  });
}

/** WEB_PORT, default 8080; anything that is not a port -> an error. */
function webPort(raw: string | undefined): number {
  const value = raw?.trim();
  if (!value) return 8080;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new Error(`WEB_PORT="${raw}" is not a port number`);
  }
  return port;
}
