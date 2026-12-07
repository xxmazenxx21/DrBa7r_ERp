import { readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { P } from './permissions';
import {
  ANY_USER_KEY,
  PERMISSIONS_ANY_KEY,
  PERMISSIONS_KEY,
} from '../../decorators/permissions.decorator';
import { IS_PUBLIC_KEY } from '../../decorators/public.decorator';

/**
 * Week 5 rule 1 (no DB): EVERY route handler has EXACTLY ONE of
 * @Permissions(...) | @PermissionsAny(...) | @AnyUser() | @Public(),
 * on the METHOD (never on the class), and every permission key it names is a
 * value of P. A handler without one would be 403 for everyone but the system
 * administrator (PermissionsGuard fails closed).
 * The offenders are printed as "Controller.method".
 */

const SRC = join(__dirname, '..', '..');
const ACCESS_KEYS = [
  PERMISSIONS_KEY,
  PERMISSIONS_ANY_KEY,
  ANY_USER_KEY,
  IS_PUBLIC_KEY,
];
const KNOWN = new Set<string>(Object.values(P));

function controllerFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return controllerFiles(path);
    return name.endsWith('.controller.ts') ? [path] : [];
  });
}

interface Route {
  name: string; // Controller.method
  handler: (...args: unknown[]) => unknown;
}

type ControllerClass = (new (...args: unknown[]) => unknown) & {
  prototype: Record<string, unknown>;
};

const controllers: ControllerClass[] = [];
for (const file of controllerFiles(SRC)) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const exported = require(file) as Record<string, unknown>;
  for (const value of Object.values(exported)) {
    if (
      typeof value === 'function' &&
      Reflect.getMetadata(PATH_METADATA, value) !== undefined
    ) {
      controllers.push(value as ControllerClass);
    }
  }
  if (!Object.values(exported).some((v) => controllers.includes(v as never)))
    throw new Error(`no controller class in ${relative(SRC, file)}`);
}

const routes: Route[] = controllers.flatMap((cls) =>
  Object.getOwnPropertyNames(cls.prototype)
    .filter((key) => key !== 'constructor')
    .map((key) => ({
      name: `${cls.name}.${key}`,
      handler: cls.prototype[key] as Route['handler'],
    }))
    .filter(
      ({ handler }) =>
        typeof handler === 'function' &&
        Reflect.getMetadata(PATH_METADATA, handler) !== undefined &&
        Reflect.getMetadata(METHOD_METADATA, handler) !== undefined,
    ),
);

const accessOf = (target: object) =>
  ACCESS_KEYS.filter((key) => Reflect.getMetadata(key, target) !== undefined);

describe('route permissions (rule 1: every handler has exactly one)', () => {
  it('finds the controllers and their routes', () => {
    expect(controllers.length).toBeGreaterThan(20);
    expect(routes.length).toBeGreaterThan(150);
  });

  it('every route handler has EXACTLY ONE of @Permissions / @PermissionsAny / @AnyUser / @Public', () => {
    const offenders = routes
      .filter((route) => accessOf(route.handler).length !== 1)
      .map((route) => {
        const found = accessOf(route.handler);
        return `${route.name} (${found.length ? found.join(' + ') : 'none'})`;
      });
    expect(offenders).toEqual([]);
  });

  it('no controller CLASS carries one of them (they go on each method)', () => {
    const offenders = controllers
      .filter((cls) => accessOf(cls).length > 0)
      .map((cls) => cls.name);
    expect(offenders).toEqual([]);
  });

  it('every permission key used is a value of P (and the list is not empty)', () => {
    const offenders: string[] = [];
    for (const route of routes) {
      for (const key of [PERMISSIONS_KEY, PERMISSIONS_ANY_KEY]) {
        const keys = Reflect.getMetadata(key, route.handler) as
          string[] | undefined;
        if (keys === undefined) continue;
        if (keys.length === 0) offenders.push(`${route.name} (empty list)`);
        for (const k of keys)
          if (!KNOWN.has(k)) offenders.push(`${route.name} (${k})`);
      }
    }
    expect(offenders).toEqual([]);
  });

  // Week 6 Task 8: GET /health (SystemController.health) is the third public
  // route (the update script and a monitor call it without a token).
  it('only the two login routes and GET /health are @Public', () => {
    const publicRoutes = routes
      .filter((route) => Reflect.getMetadata(IS_PUBLIC_KEY, route.handler))
      .map((route) => route.name)
      .sort();
    expect(publicRoutes).toEqual([
      'AuthController.login',
      'SystemController.health',
      'UsersController.login',
    ]);
  });
});
