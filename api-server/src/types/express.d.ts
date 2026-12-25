import 'express';
import type { ApiTokenContext } from '../api-tokens/api-token.types';

export interface AuthenticatedUser {
  id: string;
  email: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      /** Set only when the request was made with an API token (api-tokens/api-token.middleware.ts). */
      apiToken?: ApiTokenContext;
    }
  }
}
// This is what lets req.user be type-safe (AuthenticatedUser | undefined) everywhere, instead of every controller casting req.user as any.