import { Router } from 'express';
import bcrypt from 'bcryptjs';
import Papa from 'papaparse';
import { createBatchSchema, createUserSchema } from '../../src/shared/schemas.ts';
import { getDb, newId, persistDb, recordAudit, toPublicUser } from '../db/store.ts';
import { requireAuth, requireRole, sendError, type AuthRequest } from '../utils/auth.ts';
import { computeAdminAnalytics } from '../services/analytics.ts';
import { runRetentionCleanup } from '../jobs/scheduler.ts';
import { deleteMediaFile } from '../utils/storage.ts';
import type { UserRole } from '../../src/shared/types.ts';

const router = Router();

// Public branding metadata for login screen
router.get('/settings/public', (_req, res) => {
  const db = getDb();
  res.json({
    institutionName: db.settings.institutionName,
    logoText: db.settings.logoText,
    retentionDays: db.settings.retentionDays,
    allowStudentSelfRegistration: db.settings.allowStudentSelfRegistration,
  });
});

// Users CRUD (Admin; Teachers can list students for exam assignment/accommodations)
router.get('/users', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req: AuthRequest, res) => {
  const db = getDb();
  const roleFilter = typeof req.query.role === 'string' ? req.query.role.toUpperCase() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  let list = db.users;
  if (req.user!.role !== 'ADMIN') {
    list = list.filter((u) => u.role === 'STUDENT');
  } else if (roleFilter) {
    list = list.filter((u) => u.role === roleFilter);
  }
  if (search) {
    list = list.filter((u) => u.name.toLowerCase().includes(search) || u.email.toLowerCase().includes(search));
  }

  res.json({ users: list.map((u) => toPublicUser(u, db)) });
});

router.post('/users', requireAuth, requireRole('ADMIN'), (req: AuthRequest, res) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid user payload.');
    return;
  }

  const db = getDb();
  const email = parsed.data.email.trim().toLowerCase();
  if (db.users.some((u) => u.email.toLowerCase() === email)) {
    sendError(res, 409, 'EMAIL_EXISTS', 'A user with this email already exists.');
    return;
  }

  const user = {
    id: newId('usr'),
    name: parsed.data.name.trim(),
    email,
    passwordHash: bcrypt.hashSync(parsed.data.password || 'Welcome@1234', 10),
    role: parsed.data.role,
    mustChangePassword: parsed.data.mustChangePassword ?? true,
    isActive: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
    createdAt: new Date().toISOString(),
  };
  db.users.push(user);

  for (const batchId of parsed.data.batchIds ?? []) {
    if (db.batches.some((b) => b.id === batchId)) {
      db.batchMembers.push({
        id: newId('bm'),
        batchId,
        userId: user.id,
        joinedAt: new Date().toISOString(),
      });
    }
  }

  persistDb();
  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'USER_CREATED',
    entity: 'User',
    entityId: user.id,
    after: { email: user.email, role: user.role },
    ip: req.clientIp,
  });

  res.status(201).json({ user: toPublicUser(user, db) });
});

router.patch('/users/:id', requireAuth, requireRole('ADMIN'), (req: AuthRequest, res) => {
  const db = getDb();
  const user = db.users.find((u) => u.id === req.params.id);
  if (!user) {
    sendError(res, 404, 'USER_NOT_FOUND', 'User not found.');
    return;
  }
  const before = { name: user.name, role: user.role, isActive: user.isActive };
  if (typeof req.body.name === 'string' && req.body.name.trim().length >= 2) user.name = req.body.name.trim();
  if (typeof req.body.isActive === 'boolean') user.isActive = req.body.isActive;
  if (typeof req.body.mustChangePassword === 'boolean') user.mustChangePassword = req.body.mustChangePassword;
  if (['ADMIN', 'TEACHER', 'PROCTOR', 'STUDENT'].includes(req.body.role)) user.role = req.body.role;
  persistDb();

  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'USER_UPDATED',
    entity: 'User',
    entityId: user.id,
    before,
    after: { name: user.name, role: user.role, isActive: user.isActive },
    ip: req.clientIp,
  });

  res.json({ user: toPublicUser(user, db) });
});

router.delete('/users/:id', requireAuth, requireRole('ADMIN'), (req: AuthRequest, res) => {
  const db = getDb();
  if (req.params.id === req.user!.id) {
    sendError(res, 400, 'CANNOT_DELETE_SELF', 'You cannot delete your own admin account.');
    return;
  }
  const idx = db.users.findIndex((u) => u.id === req.params.id);
  if (idx === -1) {
    sendError(res, 404, 'USER_NOT_FOUND', 'User not found.');
    return;
  }
  const [removed] = db.users.splice(idx, 1);
  db.batchMembers = db.batchMembers.filter((bm) => bm.userId !== removed.id);
  persistDb();

  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'USER_DELETED',
    entity: 'User',
    entityId: removed.id,
    before: { email: removed.email, role: removed.role },
    ip: req.clientIp,
  });

  res.json({ ok: true });
});

// Bulk CSV user import: columns name,email,role,batch
router.post('/users/import', requireAuth, requireRole('ADMIN'), (req: AuthRequest, res) => {
  const csv = typeof req.body?.csv === 'string' ? req.body.csv : '';
  if (!csv.trim()) {
    sendError(res, 400, 'EMPTY_CSV', 'CSV content is required.');
    return;
  }

  const parsed = Papa.parse<Record<string, string>>(csv.trim(), { header: true, skipEmptyLines: true });
  const db = getDb();
  let created = 0;
  const skipped: string[] = [];

  for (const row of parsed.data) {
    const name = (row.name || row.Name || '').trim();
    const email = (row.email || row.Email || '').trim().toLowerCase();
    const rawRole = (row.role || row.Role || 'STUDENT').trim().toUpperCase();
    const role: UserRole = ['ADMIN', 'TEACHER', 'PROCTOR', 'STUDENT'].includes(rawRole)
      ? (rawRole as UserRole)
      : 'STUDENT';
    const batchName = (row.batch || row.Batch || '').trim();

    if (!name || !email.includes('@')) {
      skipped.push(email || 'missing-email');
      continue;
    }
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      skipped.push(email);
      continue;
    }

    const user = {
      id: newId('usr'),
      name,
      email,
      passwordHash: bcrypt.hashSync('Welcome@1234', 10),
      role,
      mustChangePassword: true,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      createdAt: new Date().toISOString(),
    };
    db.users.push(user);
    created++;

    if (batchName) {
      let batch = db.batches.find((b) => b.name.toLowerCase() === batchName.toLowerCase());
      if (!batch) {
        batch = { id: newId('batch'), name: batchName, createdAt: new Date().toISOString() };
        db.batches.push(batch);
      }
      db.batchMembers.push({
        id: newId('bm'),
        batchId: batch.id,
        userId: user.id,
        joinedAt: new Date().toISOString(),
      });
    }
  }

  persistDb();
  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'USERS_BULK_IMPORTED',
    entity: 'User',
    entityId: 'bulk-csv',
    after: { created, skippedCount: skipped.length },
    ip: req.clientIp,
  });

  res.status(201).json({ created, skipped });
});

// Batches CRUD
router.get('/batches', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (_req, res) => {
  const db = getDb();
  const batches = db.batches.map((b) => {
    const memberIds = db.batchMembers.filter((bm) => bm.batchId === b.id).map((bm) => bm.userId);
    const members = db.users.filter((u) => memberIds.includes(u.id)).map((u) => toPublicUser(u, db));
    return { ...b, memberCount: members.length, members };
  });
  res.json({ batches });
});

router.post('/batches', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const parsed = createBatchSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid batch payload.');
    return;
  }
  const db = getDb();
  const batch = {
    id: newId('batch'),
    name: parsed.data.name.trim(),
    description: parsed.data.description?.trim(),
    createdAt: new Date().toISOString(),
  };
  db.batches.push(batch);
  persistDb();

  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'BATCH_CREATED',
    entity: 'Batch',
    entityId: batch.id,
    after: batch,
    ip: req.clientIp,
  });

  res.status(201).json({ batch });
});

router.post('/batches/:id/members', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const db = getDb();
  const batch = db.batches.find((b) => b.id === req.params.id);
  if (!batch) {
    sendError(res, 404, 'BATCH_NOT_FOUND', 'Batch not found.');
    return;
  }
  const userIds: string[] = Array.isArray(req.body?.userIds)
    ? req.body.userIds
    : typeof req.body?.userId === 'string'
    ? [req.body.userId]
    : [];

  let added = 0;
  for (const uid of userIds) {
    if (!db.users.some((u) => u.id === uid)) continue;
    if (db.batchMembers.some((bm) => bm.batchId === batch.id && bm.userId === uid)) continue;
    db.batchMembers.push({
      id: newId('bm'),
      batchId: batch.id,
      userId: uid,
      joinedAt: new Date().toISOString(),
    });
    added++;
  }
  persistDb();
  res.json({ ok: true, added });
});

router.delete('/batches/:id/members/:userId', requireAuth, requireRole('ADMIN', 'TEACHER'), (req, res) => {
  const db = getDb();
  db.batchMembers = db.batchMembers.filter((bm) => !(bm.batchId === req.params.id && bm.userId === req.params.userId));
  persistDb();
  res.json({ ok: true });
});

// Audit Logs
router.get('/audit-logs', requireAuth, requireRole('ADMIN'), (req, res) => {
  const db = getDb();
  const action = typeof req.query.action === 'string' ? req.query.action.toLowerCase() : '';
  const entity = typeof req.query.entity === 'string' ? req.query.entity.toLowerCase() : '';
  const actor = typeof req.query.actor === 'string' ? req.query.actor.toLowerCase() : '';

  let logs = db.auditLogs;
  if (action) logs = logs.filter((l) => l.action.toLowerCase().includes(action));
  if (entity) logs = logs.filter((l) => l.entity.toLowerCase().includes(entity));
  if (actor) logs = logs.filter((l) => l.actorName.toLowerCase().includes(actor));

  res.json({ auditLogs: logs.slice(0, 200) });
});

// System Settings
router.get('/settings', requireAuth, requireRole('ADMIN'), (_req, res) => {
  res.json({ settings: getDb().settings });
});

router.put('/settings', requireAuth, requireRole('ADMIN'), (req: AuthRequest, res) => {
  const db = getDb();
  const before = { ...db.settings };
  const s = req.body || {};
  if (typeof s.institutionName === 'string' && s.institutionName.trim()) db.settings.institutionName = s.institutionName.trim();
  if (typeof s.logoText === 'string' && s.logoText.trim()) db.settings.logoText = s.logoText.trim();
  if (typeof s.retentionDays === 'number' && s.retentionDays >= 1 && s.retentionDays <= 365) db.settings.retentionDays = s.retentionDays;
  if (typeof s.graceWindowSeconds === 'number' && s.graceWindowSeconds >= 0 && s.graceWindowSeconds <= 120) db.settings.graceWindowSeconds = s.graceWindowSeconds;
  if (typeof s.allowStudentSelfRegistration === 'boolean') db.settings.allowStudentSelfRegistration = s.allowStudentSelfRegistration;
  if (typeof s.requireAdminApprovalForRegistration === 'boolean') db.settings.requireAdminApprovalForRegistration = s.requireAdminApprovalForRegistration;
  if (['LOW', 'MEDIUM', 'HIGH'].includes(s.defaultProctorPreset)) db.settings.defaultProctorPreset = s.defaultProctorPreset;
  if (s.emailTemplates && typeof s.emailTemplates === 'object') {
    db.settings.emailTemplates = { ...db.settings.emailTemplates, ...s.emailTemplates };
  }
  persistDb();

  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'SETTINGS_UPDATED',
    entity: 'SystemSettings',
    entityId: 'global',
    before,
    after: db.settings,
    ip: req.clientIp,
  });

  res.json({ settings: db.settings });
});

// Retention override & manual cleanup
router.delete('/attempts/:id/media', requireAuth, requireRole('ADMIN'), (req: AuthRequest, res) => {
  const db = getDb();
  const snaps = db.snapshots.filter((s) => s.attemptId === req.params.id);
  for (const snap of snaps) {
    if (snap.objectKey && !snap.url.startsWith('/src/assets/')) {
      deleteMediaFile(snap.objectKey);
    }
  }
  db.snapshots = db.snapshots.filter((s) => s.attemptId !== req.params.id);
  persistDb();

  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'ATTEMPT_MEDIA_DELETED',
    entity: 'Attempt',
    entityId: req.params.id,
    after: { deletedSnapshots: snaps.length },
    ip: req.clientIp,
  });

  res.json({ ok: true, deletedSnapshots: snaps.length });
});

router.post('/admin/retention/run', requireAuth, requireRole('ADMIN'), (req: AuthRequest, res) => {
  const days = typeof req.body?.days === 'number' ? req.body.days : undefined;
  const result = runRetentionCleanup(days);
  res.json(result);
});

router.get('/admin/analytics', requireAuth, requireRole('ADMIN'), (_req, res) => {
  res.json(computeAdminAnalytics());
});

// Privacy: Student self-service data export & deletion request
router.get('/my/data-export', requireAuth, (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const attempts = db.attempts.filter((a) => a.userId === userId).map((a) => ({
    attemptId: a.id,
    examId: a.examId,
    status: a.status,
    startedAt: a.startedAt,
    submittedAt: a.submittedAt,
    score: a.score,
    maxScore: a.maxScore,
    consentAt: a.consentAt,
    receiptId: a.receiptId,
  }));
  res.json({
    exportedAt: new Date().toISOString(),
    profile: toPublicUser(req.user!, db),
    attempts,
    retentionPolicyDays: db.settings.retentionDays,
  });
});

router.post('/my/data-deletion-request', requireAuth, (req: AuthRequest, res) => {
  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'DATA_DELETION_REQUESTED',
    entity: 'User',
    entityId: req.user!.id,
    after: { reason: req.body?.reason || 'User privacy request' },
    ip: req.clientIp,
  });
  res.json({ ok: true, message: 'Your data deletion request has been logged in the compliance queue.' });
});

export default router;
