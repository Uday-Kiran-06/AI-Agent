import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedUser } from '@twiggy/contracts';
import { verifyBearerToken } from './authService.js';

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice('Bearer '.length).trim();
  }
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const raw = extractBearerToken(req);
  if (!raw) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing Bearer token.' });
    return;
  }

  const user = await verifyBearerToken(raw);
  if (!user) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Invalid or expired Bearer token.' });
    return;
  }

  req.user = user;
  next();
}
