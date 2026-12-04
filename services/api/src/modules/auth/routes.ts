import { Router, type CookieOptions, type Request, type Response } from 'express';
import { changePasswordSchema, loginSchema, registerSchema } from '@insurecore/shared';
import { config } from '../../config.js';
import { parseBody } from '../../lib/validation.js';
import { created, noContent, ok } from '../../lib/http.js';
import { auditContextFrom } from '../../lib/audit.js';
import { clientIp, userAgent } from '../../lib/http.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { authenticate } from '../../middleware/auth.js';
import {
  authCookieName,
  changePassword,
  getProfile,
  login,
  logout,
  refreshSession,
  register,
  type SessionResult,
} from './service.js';

export const authRouter = Router();

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: 'lax',
    path: '/',
    ...(config.cookie.domain ? { domain: config.cookie.domain } : {}),
  };
}

export function setRefreshCookie(res: Response, session: SessionResult): void {
  res.cookie(authCookieName, session.refreshToken, {
    ...cookieOptions(),
    expires: session.refreshExpiresAt,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(authCookieName, cookieOptions());
}

function sessionPayload(session: SessionResult) {
  return { accessToken: session.accessToken, expiresIn: session.expiresIn, user: session.user };
}

function readRefreshCookie(req: Request): string | undefined {
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  return cookies?.[authCookieName];
}

const isTest = config.isTest;

authRouter.post(
  '/register',
  rateLimit({ windowMs: 60 * 60_000, max: isTest ? 10_000 : 5, scope: 'register' }),
  async (req, res) => {
    const input = parseBody(req, registerSchema);
    const session = await register(input, auditContextFrom(req), userAgent(req), clientIp(req));
    setRefreshCookie(res, session);
    return created(res, sessionPayload(session));
  },
);

authRouter.post(
  '/login',
  rateLimit({ windowMs: 15 * 60_000, max: isTest ? 10_000 : 10, scope: 'login' }),
  async (req, res) => {
    const input = parseBody(req, loginSchema);
    const session = await login(input, auditContextFrom(req), userAgent(req), clientIp(req));
    setRefreshCookie(res, session);
    return ok(res, sessionPayload(session));
  },
);

authRouter.post(
  '/refresh',
  rateLimit({ windowMs: 15 * 60_000, max: isTest ? 10_000 : 60, scope: 'refresh' }),
  async (req, res) => {
    const token = readRefreshCookie(req);
    if (!token) {
      return res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'No refresh session is present',
          requestId: String(res.locals.requestId),
        },
      });
    }
    const session = await refreshSession(token, userAgent(req), clientIp(req));
    setRefreshCookie(res, session);
    return ok(res, sessionPayload(session));
  },
);

authRouter.post('/logout', async (req, res) => {
  await logout(readRefreshCookie(req), auditContextFrom(req));
  clearRefreshCookie(res);
  return noContent(res);
});

authRouter.get('/me', authenticate, async (req, res) => {
  const profile = await getProfile(req.auth!.userId);
  return ok(res, profile);
});

authRouter.post(
  '/change-password',
  authenticate,
  rateLimit({ windowMs: 15 * 60_000, max: isTest ? 10_000 : 5, scope: 'change-password', perUser: true }),
  async (req, res) => {
    const input = parseBody(req, changePasswordSchema);
    await changePassword(req.auth!.userId, input.currentPassword, input.newPassword, auditContextFrom(req));
    clearRefreshCookie(res);
    return noContent(res);
  },
);
