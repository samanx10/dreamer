import express, { type Express, type RequestHandler } from 'express';
import type { z } from 'zod';
import type { ApiScope } from '../../src/api-tokens/api-token.types';

/**
 * Reads every registered route, with its full path and middleware, out of the
 * real Express app. Used by the API reference generator and by the test that
 * proves API tokens can't reach undeclared routes.
 *
 * Express keeps route paths but not the paths routers are mounted at, so
 * recordMountPaths() must run BEFORE anything imports src/app.ts.
 */
interface Layer {
  handle: RequestHandler & { stack?: Layer[] };
  mountPath?: string;
  route?: { path: string; stack: Array<{ method?: string; handle: RequestHandler }> };
}

interface RouterPrototype {
  use: (this: { stack: Layer[] }, ...args: unknown[]) => unknown;
}

export interface RegisteredRoute {
  method: string;
  path: string;
  /** Everything that runs for this route after app-wide middleware, in order: mount-level middleware first, handler last. */
  chain: RequestHandler[];
}

let recording = false;

export function recordMountPaths(): void {
  if (recording) return;
  recording = true;
  const prototype = (express.Router as unknown as { prototype: RouterPrototype }).prototype;
  const originalUse = prototype.use;
  prototype.use = function use(...args) {
    const before = this.stack.length;
    const result = originalUse.apply(this, args);
    const mountPath = typeof args[0] === 'string' ? args[0] : '/';
    for (const layer of this.stack.slice(before)) layer.mountPath = mountPath;
    return result;
  };
}

function join(base: string, path: string): string {
  return `${base}/${path}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
}

export function listRoutes(app: Express): RegisteredRoute[] {
  const routes: RegisteredRoute[] = [];

  function walk(stack: Layer[], base: string, inherited: RequestHandler[]) {
    const middleware: Array<{ path: string; handle: RequestHandler }> = [];
    for (const layer of stack) {
      if (layer.route) {
        const path = join(base, layer.route.path);
        const byMethod = new Map<string, RequestHandler[]>();
        for (const { method, handle } of layer.route.stack) {
          if (!method) throw new Error(`${path}: router.all() is not supported here; register each method`);
          byMethod.set(method, [...(byMethod.get(method) ?? []), handle]);
        }
        for (const [method, handlers] of byMethod) {
          const applied = middleware.filter((m) => m.path === '/' || path === m.path || path.startsWith(`${m.path}/`));
          routes.push({ method: method.toUpperCase(), path, chain: [...inherited, ...applied.map((m) => m.handle), ...handlers] });
        }
        continue;
      }
      if (layer.mountPath === undefined) throw new Error('recordMountPaths() must run before src/app.ts is imported');
      const path = join(base, layer.mountPath);
      if (layer.handle.stack) {
        const applied = middleware.filter((m) => m.path !== '/' && (path === m.path || path.startsWith(`${m.path}/`)));
        walk(layer.handle.stack, path, [...inherited, ...applied.map((m) => m.handle)]);
      } else if (layer.handle.length < 4) {
        middleware.push({ path, handle: layer.handle });
      }
    }
  }

  walk((app.router as unknown as { stack: Layer[] }).stack, '', []);
  return routes;
}

/** Scopes declared with requireScope, or null when API tokens can't use the route. */
export function scopesOf(route: RegisteredRoute): ApiScope[] | null {
  for (const handler of route.chain) if ('scopes' in handler) return handler.scopes as ApiScope[];
  return null;
}

export function schemasOf(route: RegisteredRoute): z.ZodType[] {
  return route.chain.flatMap((handler) => ('schema' in handler ? [handler.schema as z.ZodType] : []));
}

export function rateLimitsOf(route: RegisteredRoute): Array<{ max: number; windowMinutes: number; per: string }> {
  return route.chain.flatMap((handler) =>
    'limit' in handler ? [handler.limit as { max: number; windowMinutes: number; per: string }] : []
  );
}

export function isSessionOnly(route: RegisteredRoute): boolean {
  return route.chain.some((handler) => handler.name === 'requireAuth');
}

export const routeKey = (route: Pick<RegisteredRoute, 'method' | 'path'>) => `${route.method} ${route.path}`;
