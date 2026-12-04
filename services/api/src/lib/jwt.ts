import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import type { Role } from '@insurecore/shared';
import { UnauthorizedError } from './errors.js';

export interface AccessTokenClaims {
  sub: string;
  role: Role;
  ver: number;
  email: string;
  type: 'access';
  jti: string;
  iat: number;
  exp: number;
  iss: string;
  aud: string;
}

export interface RefreshTokenClaims {
  sub: string;
  family: string;
  type: 'refresh';
  jti: string;
  iat: number;
  exp: number;
  iss: string;
  aud: string;
}

export function signAccessToken(user: { id: string; role: Role; tokenVersion: number; email: string }): {
  token: string;
  expiresIn: number;
  jti: string;
} {
  const jti = randomUUID();
  const token = jwt.sign(
    { sub: user.id, role: user.role, ver: user.tokenVersion, email: user.email, type: 'access' },
    config.jwt.accessSecret,
    {
      expiresIn: config.jwt.accessTtlSeconds,
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
      jwtid: jti,
      algorithm: 'HS256',
    },
  );
  return { token, expiresIn: config.jwt.accessTtlSeconds, jti };
}

export function signRefreshToken(user: { id: string }, familyId: string): {
  token: string;
  jti: string;
  expiresAt: Date;
} {
  const jti = randomUUID();
  const token = jwt.sign(
    { sub: user.id, family: familyId, type: 'refresh' },
    config.jwt.refreshSecret,
    {
      expiresIn: config.jwt.refreshTtlDays * 86_400,
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
      jwtid: jti,
      algorithm: 'HS256',
    },
  );
  const expiresAt = new Date(Date.now() + config.jwt.refreshTtlDays * 86_400_000);
  return { token, jti, expiresAt };
}

export function verifyAccessToken(token: string): AccessTokenClaims {
  try {
    const decoded = jwt.verify(token, config.jwt.accessSecret, {
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
      algorithms: ['HS256'],
    }) as AccessTokenClaims;
    if (decoded.type !== 'access') throw new Error('wrong token type');
    return decoded;
  } catch {
    throw new UnauthorizedError('Your session has expired. Please sign in again.');
  }
}

export function verifyRefreshToken(token: string): RefreshTokenClaims {
  try {
    const decoded = jwt.verify(token, config.jwt.refreshSecret, {
      issuer: config.jwt.issuer,
      audience: config.jwt.audience,
      algorithms: ['HS256'],
    }) as RefreshTokenClaims;
    if (decoded.type !== 'refresh' || !decoded.family) throw new Error('wrong token type');
    return decoded;
  } catch {
    throw new UnauthorizedError('Your session is no longer valid. Please sign in again.');
  }
}
