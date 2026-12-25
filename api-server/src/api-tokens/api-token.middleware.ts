import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ForbiddenError, UnauthorizedError } from '../lib/errors';
import { setContextApiToken } from '../lib/logger';
import { apiTokenFailureRateLimiter, apiTokenRateLimiter } from '../middleware/rate-limiter.middleware';
import { looksLikeApiToken } from './api-token.format';
import { authenticateApiToken } from './api-token.service';
import type { ApiScope } from './api-token.types';

function bearerCredential(req: Request): string | null {
  const header = req.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : null;
}

/** Signed-in browser sessions use the ordinary routes further down app.ts. */
function onlyApiTokens(req: Request, _res: Response, next: NextFunction) {
  const credential = bearerCredential(req);
  next(credential && looksLikeApiToken(credential) ? undefined : 'route');
}

function authenticate(req: Request, res: Response, next: NextFunction) {
  authenticateApiToken(bearerCredential(req)!).then(
    ({ user, apiToken }) => {
      req.user = user;
      req.apiToken = apiToken;
      setContextApiToken(apiToken.id);
      next();
    },
    (err: unknown) => {
      if (!(err instanceof UnauthorizedError)) return next(err);
      // Only failures are counted here, so valid tokens don't pay for it.
      void apiTokenFailureRateLimiter(req, res, () => next(err));
    }
  );
}

export type ScopeCheck = RequestHandler & { scopes: ApiScope[] };

/**
 * Opens a route to API tokens that hold at least one of `scopes`. Used only in
 * token-api.routes.ts; every other route stays session-only (requireAuth
 * refuses API tokens).
 */
export function requireScope(...scopes: [ApiScope, ...ApiScope[]]): RequestHandler[] {
  const check: RequestHandler = (req, _res, next) => {
    if (req.apiToken && scopes.some((scope) => req.apiToken!.scopes.includes(scope))) return next();
    next(new ForbiddenError(`This token needs the ${scopes.join(' or ')} scope`, 'INSUFFICIENT_SCOPE'));
  };
  return [onlyApiTokens, authenticate, apiTokenRateLimiter, Object.assign(check, { scopes })];
}
