import type { NextFunction, Request, Response } from 'express';
import type { Role } from '@insurecore/shared';
import { config } from '../config.js';
import { queryOne } from '../db/pool.js';
import { cacheDel, cacheGet, cacheSet } from '../lib/redis.js';
import { UnauthorizedError, ForbiddenError } from '../lib/errors.js';
import { verifyAccessToken } from '../lib/jwt.js';
import type { AuthContext } from '../lib/authContext.js';

interface CachedUser {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  status: 'active' | 'suspended' | 'disabled';
  token_version: number;
}

function cacheKey(userId: string): string {
  return `auth:user:${userId}`;
}

export async function invalidateUserCache(userId: string): Promise<void> {
  await cacheDel(cacheKey(userId));
}

export async function loadAuthUser(userId: string): Promise<CachedUser | null> {
  const cached = await cacheGet<CachedUser>(cacheKey(userId));
  if (cached) return cached;
  const row = await queryOne<CachedUser>(
    `SELECT id, email, full_name, role, status, token_version
       FROM users WHERE id = $1`,
    [userId],
  );
  if (row) await cacheSet(cacheKey(userId), row, 30);
  return row;
}

/**
 * Verifies the bearer token, then resolves the user from a short-lived cache
 * backed by PostgreSQL. `token_version` provides immediate revocation: a
 * password change or administrative suspension invalidates every access token.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.header('authorization');
  if (!header?.startsWith('Bearer ')) {
    throw new UnauthorizedError('A bearer token is required');
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) throw new UnauthorizedError('A bearer token is required');

  const claims = verifyAccessToken(token);
  const user = await loadAuthUser(claims.sub);
  if (!user || user.status !== 'active') {
    throw new UnauthorizedError('This account is not active');
  }
  if (user.token_version !== claims.ver) {
    throw new UnauthorizedError('Your session has been revoked. Please sign in again.');
  }
  if (claims.role !== user.role) {
    throw new UnauthorizedError('Your role has changed. Please sign in again.');
  }
  const auth: AuthContext = {
    userId: user.id,
    role: user.role,
    email: user.email,
    tokenVersion: user.token_version,
    fullName: user.full_name,
  };
  req.auth = auth;
  next();
}

/** For endpoints that are public but can enrich the response when signed in. */
export async function optionalAuthenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.header('authorization')) {
    next();
    return;
  }
  try {
    await authenticate(req, res, next);
  } catch {
    next();
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) throw new UnauthorizedError();
    if (!roles.includes(req.auth.role)) {
      throw new ForbiddenError(`This action requires one of: ${roles.join(', ')}`);
    }
    next();
  };
}

export function requireInternalToken(req: Request, _res: Response, next: NextFunction): void {
  const provided = req.header('x-internal-token');
  if (!config.internalServiceToken || provided !== config.internalServiceToken) {
    throw new UnauthorizedError('Invalid internal service credentials');
  }
  next();
}
