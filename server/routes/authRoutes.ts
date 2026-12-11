import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { changePasswordSchema, loginSchema, registerSchema } from '../../src/shared/schemas.ts';
import { getDb, newId, persistDb, recordAudit, toPublicUser } from '../db/store.ts';
import {
  clearRefreshCookie,
  getClientIp,
  issueRefreshToken,
  requireAuth,
  revokeRefreshToken,
  rotateRefreshToken,
  sendError,
  setRefreshCookie,
  signAccessToken,
  type AuthRequest,
} from '../utils/auth.ts';

const router = Router();

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60_000;

router.post('/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid login input.');
    return;
  }

  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  const user = db.users.find((u) => u.email.toLowerCase() === email);
  const ip = getClientIp(req);

  if (!user) {
    sendError(res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    return;
  }

  if (!user.isActive) {
    sendError(res, 403, 'ACCOUNT_INACTIVE', 'This account is inactive or awaiting administrator approval.');
    return;
  }

  if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
    const mins = Math.ceil((new Date(user.lockedUntil).getTime() - Date.now()) / 60_000);
    sendError(res, 429, 'ACCOUNT_LOCKED', `Account temporarily locked after repeated failed attempts. Try again in ${mins} min.`);
    return;
  }

  const valid = bcrypt.compareSync(parsed.data.password, user.passwordHash);
  if (!valid) {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
      user.lockedUntil = new Date(Date.now() + LOCKOUT_MS).toISOString();
    }
    persistDb();
    recordAudit({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: 'LOGIN_FAILED',
      entity: 'User',
      entityId: user.id,
      after: { failedAttempts: user.failedLoginAttempts },
      ip,
    });
    sendError(res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    return;
  }

  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  persistDb();

  const accessToken = signAccessToken(user);
  const refreshToken = issueRefreshToken(user.id);
  setRefreshCookie(res, refreshToken);

  recordAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.role,
    action: 'LOGIN_SUCCESS',
    entity: 'User',
    entityId: user.id,
    ip,
  });

  res.json({
    accessToken,
    user: toPublicUser(user, db),
  });
});

router.post('/register', (req, res) => {
  const db = getDb();
  if (!db.settings.allowStudentSelfRegistration) {
    sendError(res, 403, 'REGISTRATION_DISABLED', 'Self-registration is currently disabled.');
    return;
  }

  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid registration data.');
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  if (db.users.some((u) => u.email.toLowerCase() === email)) {
    sendError(res, 409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    return;
  }

  const role: 'STUDENT' | 'TEACHER' = parsed.data.role === 'TEACHER' ? 'TEACHER' : 'STUDENT';
  const isActive = !db.settings.requireAdminApprovalForRegistration;
  const user = {
    id: newId('usr'),
    name: parsed.data.name.trim(),
    email,
    passwordHash: bcrypt.hashSync(parsed.data.password, 10),
    role,
    mustChangePassword: false,
    isActive,
    failedLoginAttempts: 0,
    lockedUntil: null,
    createdAt: new Date().toISOString(),
  };
  db.users.push(user);

  if (role === 'STUDENT') {
    const targetBatchId = parsed.data.batchId || db.batches[0]?.id;
    if (targetBatchId && db.batches.some((b) => b.id === targetBatchId)) {
      db.batchMembers.push({
        id: newId('bm'),
        batchId: targetBatchId,
        userId: user.id,
        joinedAt: new Date().toISOString(),
      });
    }
  }

  persistDb();
  recordAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: role,
    action: role === 'TEACHER' ? 'TEACHER_REGISTERED' : 'STUDENT_REGISTERED',
    entity: 'User',
    entityId: user.id,
    ip: getClientIp(req),
  });

  if (!isActive) {
    res.status(201).json({ pendingApproval: true, message: 'Registration submitted. Awaiting administrator approval.' });
    return;
  }

  const accessToken = signAccessToken(user);
  const refreshToken = issueRefreshToken(user.id);
  setRefreshCookie(res, refreshToken);

  res.status(201).json({
    accessToken,
    user: toPublicUser(user, db),
  });
});

router.post('/refresh', (req, res) => {
  const token = req.cookies?.eg_refresh as string | undefined;
  if (!token) {
    if (req.query.optional === '1') {
      res.status(200).json({ authenticated: false, accessToken: null, user: null });
      return;
    }
    sendError(res, 401, 'NO_REFRESH_TOKEN', 'Refresh token missing.');
    return;
  }
  const rotated = rotateRefreshToken(token);
  if (!rotated) {
    clearRefreshCookie(res);
    sendError(res, 401, 'INVALID_REFRESH_TOKEN', 'Refresh token expired or invalid.');
    return;
  }

  const db = getDb();
  const user = db.users.find((u) => u.id === rotated.userId && u.isActive);
  if (!user) {
    clearRefreshCookie(res);
    sendError(res, 401, 'ACCOUNT_INACTIVE', 'Account not found or inactive.');
    return;
  }

  setRefreshCookie(res, rotated.newToken);
  const accessToken = signAccessToken(user);
  res.json({ accessToken, user: toPublicUser(user, db) });
});

router.post('/logout', (req, res) => {
  const token = req.cookies?.eg_refresh as string | undefined;
  revokeRefreshToken(token);
  clearRefreshCookie(res);
  res.json({ ok: true });
});

router.post('/forgot', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const db = getDb();
  const user = db.users.find((u) => u.email.toLowerCase() === email);
  if (user) {
    const resetToken = crypto.randomBytes(20).toString('hex');
    db.passwordResetTokens[resetToken] = {
      userId: user.id,
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    };
    persistDb();
    recordAudit({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: 'PASSWORD_RESET_REQUESTED',
      entity: 'User',
      entityId: user.id,
      ip: getClientIp(req),
    });
  }
  // Always return generic confirmation to prevent account enumeration
  res.json({
    ok: true,
    message: 'If an account matches that email, password reset instructions have been queued for delivery.',
  });
});

router.post('/reset', (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!token || newPassword.length < 8) {
    sendError(res, 400, 'VALIDATION_ERROR', 'Valid reset token and a new password of at least 8 characters are required.');
    return;
  }

  const db = getDb();
  const record = db.passwordResetTokens[token];
  if (!record || new Date(record.expiresAt).getTime() < Date.now()) {
    sendError(res, 400, 'INVALID_RESET_TOKEN', 'Reset token is invalid or expired.');
    return;
  }

  const user = db.users.find((u) => u.id === record.userId);
  if (!user) {
    sendError(res, 404, 'USER_NOT_FOUND', 'User not found.');
    return;
  }

  user.passwordHash = bcrypt.hashSync(newPassword, 10);
  user.mustChangePassword = false;
  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  delete db.passwordResetTokens[token];
  persistDb();

  res.json({ ok: true, message: 'Password updated successfully.' });
});

router.post('/change-password', requireAuth, (req: AuthRequest, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid password input.');
    return;
  }

  const user = req.user!;
  if (!bcrypt.compareSync(parsed.data.currentPassword, user.passwordHash)) {
    sendError(res, 400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
    return;
  }

  user.passwordHash = bcrypt.hashSync(parsed.data.newPassword, 10);
  user.mustChangePassword = false;
  persistDb();

  recordAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.role,
    action: 'PASSWORD_CHANGED',
    entity: 'User',
    entityId: user.id,
    ip: req.clientIp,
  });

  res.json({ ok: true, user: toPublicUser(user) });
});

router.get('/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: toPublicUser(req.user!) });
});

export default router;
