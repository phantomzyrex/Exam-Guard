import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import type { User, UserRole } from '../../src/shared/types.ts';
import { getDb, persistDb } from '../db/store.ts';

// Runtime-safe signing secrets: prefer env vars, fallback to ephemeral 32-byte keys in memory
const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || crypto.randomBytes(32).toString('hex');
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || crypto.randomBytes(32).toString('hex');

export const ACCESS_TTL = process.env.JWT_ACCESS_TTL || '30m';
export const REFRESH_TTL_DAYS = Number(process.env.JWT_REFRESH_TTL_DAYS || '7');

export interface JwtPayload {
  sub: string;
  role: UserRole;
  email: string;
  name: string;
}

export interface AuthRequest extends Request {
  user?: User;
  clientIp?: string;
}

export function signAccessToken(user: User): string {
  const payload: JwtPayload = {
    sub: user.id,
    role: user.role,
    email: user.email,
    name: user.name,
  };
  return jwt.sign(payload, ACCESS_SECRET, { expiresIn: ACCESS_TTL as jwt.SignOptions['expiresIn'] });
}

export function verifyAccessToken(token: string): JwtPayload {
  return jwt.verify(token, ACCESS_SECRET) as JwtPayload;
}

export function issueRefreshToken(userId: string): string {
  const token = crypto.randomBytes(36).toString('hex');
  const db = getDb();
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 86400_000).toISOString();
  db.refreshTokens[token] = { userId, expiresAt };
  persistDb();
  return token;
}

export function rotateRefreshToken(oldToken: string): { userId: string; newToken: string } | null {
  const db = getDb();
  const entry = db.refreshTokens[oldToken];
  if (!entry) return null;
  delete db.refreshTokens[oldToken];
  if (new Date(entry.expiresAt).getTime() < Date.now()) {
    persistDb();
    return null;
  }
  const newToken = crypto.randomBytes(36).toString('hex');
  db.refreshTokens[newToken] = {
    userId: entry.userId,
    expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 86400_000).toISOString(),
  };
  persistDb();
  return { userId: entry.userId, newToken };
}

export function revokeRefreshToken(token: string | undefined): void {
  if (!token) return;
  const db = getDb();
  if (db.refreshTokens[token]) {
    delete db.refreshTokens[token];
    persistDb();
  }
}

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || '127.0.0.1';
}

export function setRefreshCookie(res: Response, token: string): void {
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie('eg_refresh', token, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    maxAge: REFRESH_TTL_DAYS * 86400_000,
    path: '/api/auth',
  });
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie('eg_refresh', { path: '/api/auth' });
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token: string | undefined;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (typeof req.query.token === 'string' && req.query.token.length > 0) {
    // Supported strictly for authorized direct file downloads (PDF/CSV/Media)
    token = req.query.token;
  }

  if (!token) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication token is required.' } });
    return;
  }

  try {
    const payload = verifyAccessToken(token);
    const db = getDb();
    const user = db.users.find((u) => u.id === payload.sub);
    if (!user || !user.isActive) {
      res.status(401).json({ error: { code: 'ACCOUNT_INACTIVE', message: 'Account is inactive or not found.' } });
      return;
    }
    req.user = user;
    req.clientIp = getClientIp(req);
    next();
  } catch {
    res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'Session expired or token invalid.' } });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: `Access denied. Required role: ${roles.join(' or ')}.`,
        },
      });
      return;
    }
    next();
  };
}

export function sendError(res: Response, status: number, code: string, message: string): void {
  res.status(status).json({ error: { code, message } });
}

export function getRefreshSecretHealth(): boolean {
  return REFRESH_SECRET.length >= 16;
}
