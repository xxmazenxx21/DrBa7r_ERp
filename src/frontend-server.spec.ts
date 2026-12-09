import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { frontendConfig, startFrontendServer } from './frontend-server';

// Week 6 Task 9: the frontend's static build on its own port (FRONTEND_DIR).
describe('frontend server', () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'drba7r-frontend-'));
    writeFileSync(join(dir, 'index.html'), '<div id="root">INDEX</div>');
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets', 'app.js'), 'console.log("APP")');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  describe('frontendConfig', () => {
    it('FRONTEND_DIR not set (or blank) -> null: nothing changes', () => {
      expect(frontendConfig({})).toBeNull();
      expect(frontendConfig({ FRONTEND_DIR: '  ' })).toBeNull();
    });

    it('WEB_PORT defaults to 8080', () => {
      expect(frontendConfig({ FRONTEND_DIR: dir })).toEqual({
        root: dir,
        port: 8080,
      });
      expect(frontendConfig({ FRONTEND_DIR: dir, WEB_PORT: '9090' })).toEqual({
        root: dir,
        port: 9090,
      });
    });

    it('a folder without index.html -> throws', () => {
      const empty = mkdtempSync(join(tmpdir(), 'drba7r-empty-'));
      try {
        expect(() => frontendConfig({ FRONTEND_DIR: empty })).toThrow(
          'has no index.html',
        );
      } finally {
        rmSync(empty, { recursive: true, force: true });
      }
    });

    it.each(['abc', '0', '70000', '80.5'])('WEB_PORT=%s -> throws', (port) => {
      expect(() =>
        frontendConfig({ FRONTEND_DIR: dir, WEB_PORT: port }),
      ).toThrow('is not a port number');
    });
  });

  describe('startFrontendServer', () => {
    let server: Server;
    let base: string;

    beforeAll(async () => {
      server = await startFrontendServer({ root: dir, port: 0 });
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => new Promise<void>((done) => server.close(() => done())));

    it.each(['/', '/some/route', '/sales-invoices/abc', '/missing.js'])(
      'GET %s -> index.html (SPA fallback)',
      async (path) => {
        const res = await fetch(base + path);
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-cache');
        expect(await res.text()).toBe('<div id="root">INDEX</div>');
      },
    );

    it('a file of the folder -> that file', async () => {
      const res = await fetch(`${base}/assets/app.js`);
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('console.log("APP")');
    });

    it('POST -> 404 (only GET / HEAD fall back)', async () => {
      const res = await fetch(`${base}/x`, { method: 'POST' });
      expect(res.status).toBe(404);
    });
  });
});
