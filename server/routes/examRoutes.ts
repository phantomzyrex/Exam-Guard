import { Router } from 'express';
import bcrypt from 'bcryptjs';
import Papa from 'papaparse';
import { accommodationSchema, examCreateSchema } from '../../src/shared/schemas.ts';
import { generateFrozenPaper } from '../../src/shared/shuffle.ts';
import { getDb, newId, persistDb, recordAudit } from '../db/store.ts';
import { requireAuth, requireRole, sendError, type AuthRequest } from '../utils/auth.ts';
import {
  computeExamAnalytics,
  computeExamSimilarity,
  computeIntegrityAnalytics,
  computePerformanceReportDataset,
  computeQuestionAnalytics,
} from '../services/analytics.ts';
import { buildExamResultsCsv, streamPerformanceGraphsPdf } from '../services/exports.ts';
import type { Exam } from '../../src/shared/types.ts';

const router = Router();

router.get('/', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (_req, res) => {
  const db = getDb();
  const exams = db.exams.map((e) => {
    const attempts = db.attempts.filter((a) => a.examId === e.id);
    const assignedBatchIds = db.examAssignments.filter((ea) => ea.examId === e.id && ea.batchId).map((ea) => ea.batchId!);
    const assignedUserIds = db.examAssignments.filter((ea) => ea.examId === e.id && ea.userId).map((ea) => ea.userId!);
    const pendingGradingCount = db.answers.filter(
      (a) => attempts.some((att) => att.id === a.attemptId && att.status !== 'ACTIVE') && a.awardedMarks === null
    ).length;

    return {
      ...e,
      assignedBatchIds,
      assignedUserIds,
      attemptCount: attempts.length,
      activeAttemptCount: attempts.filter((a) => a.status === 'ACTIVE' || a.status === 'PAUSED').length,
      completedAttemptCount: attempts.filter((a) => a.status === 'SUBMITTED' || a.status === 'AUTO_SUBMITTED' || a.status === 'TERMINATED').length,
      pendingGradingCount,
    };
  });
  res.json({ exams });
});

router.get('/:id', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req, res) => {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  const assignedBatchIds = db.examAssignments.filter((ea) => ea.examId === exam.id && ea.batchId).map((ea) => ea.batchId!);
  const assignedUserIds = db.examAssignments.filter((ea) => ea.examId === exam.id && ea.userId).map((ea) => ea.userId!);
  const accommodations = db.accommodations.filter((ac) => ac.examId === exam.id);
  res.json({ exam, assignedBatchIds, assignedUserIds, accommodations });
});

router.post('/', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const parsed = examCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid exam configuration.');
    return;
  }

  const db = getDb();
  const examId = newId('exam');
  const sections = parsed.data.sections.map((sec, sIdx) => {
    const secId = sec.id || newId('sec');
    return {
      id: secId,
      examId,
      title: sec.title,
      order: sec.order ?? sIdx,
      timeLimitMinutes: sec.timeLimitMinutes ?? null,
      allowBack: sec.allowBack,
      questions: sec.questions.map((q, qIdx) => ({
        id: q.id || newId('eq'),
        sectionId: secId,
        questionId: q.questionId ?? null,
        pool: q.pool ?? null,
        marksOverride: q.marksOverride ?? null,
        order: q.order ?? qIdx,
      })),
    };
  });

  const exam: Exam = {
    id: examId,
    ownerId: req.user!.id,
    title: parsed.data.title,
    subject: parsed.data.subject,
    instructions: parsed.data.instructions,
    accessCode: parsed.data.accessCode || null,
    startsAt: parsed.data.startsAt,
    endsAt: parsed.data.endsAt,
    durationMinutes: parsed.data.durationMinutes,
    maxAttempts: parsed.data.maxAttempts,
    passPercent: parsed.data.passPercent,
    resultPolicy: parsed.data.resultPolicy,
    resultsReleased: parsed.data.resultPolicy === 'INSTANT',
    showAnswersAfterResult: parsed.data.showAnswersAfterResult,
    showExplanationsAfterResult: parsed.data.showExplanationsAfterResult,
    shuffleQuestions: parsed.data.shuffleQuestions,
    shuffleOptions: parsed.data.shuffleOptions,
    status: 'DRAFT',
    proctorConfig: parsed.data.proctorConfig,
    sections,
    createdAt: new Date().toISOString(),
  };

  db.exams.unshift(exam);

  // Optional immediate assignments from wizard
  if (Array.isArray(req.body.batchIds)) {
    for (const batchId of req.body.batchIds) {
      db.examAssignments.push({ id: newId('ea'), examId, batchId, userId: null });
    }
  }
  if (Array.isArray(req.body.userIds)) {
    for (const userId of req.body.userIds) {
      db.examAssignments.push({ id: newId('ea'), examId, batchId: null, userId });
    }
  }

  persistDb();
  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'EXAM_CREATED',
    entity: 'Exam',
    entityId: exam.id,
    after: { title: exam.title, status: exam.status },
    ip: req.clientIp,
  });

  res.status(201).json({ exam });
});

router.put('/:id', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  const parsed = examCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid exam configuration.');
    return;
  }

  const sections = parsed.data.sections.map((sec, sIdx) => {
    const secId = sec.id || newId('sec');
    return {
      id: secId,
      examId: exam.id,
      title: sec.title,
      order: sec.order ?? sIdx,
      timeLimitMinutes: sec.timeLimitMinutes ?? null,
      allowBack: sec.allowBack,
      questions: sec.questions.map((q, qIdx) => ({
        id: q.id || newId('eq'),
        sectionId: secId,
        questionId: q.questionId ?? null,
        pool: q.pool ?? null,
        marksOverride: q.marksOverride ?? null,
        order: q.order ?? qIdx,
      })),
    };
  });

  Object.assign(exam, {
    title: parsed.data.title,
    subject: parsed.data.subject,
    instructions: parsed.data.instructions,
    accessCode: parsed.data.accessCode || null,
    startsAt: parsed.data.startsAt,
    endsAt: parsed.data.endsAt,
    durationMinutes: parsed.data.durationMinutes,
    maxAttempts: parsed.data.maxAttempts,
    passPercent: parsed.data.passPercent,
    resultPolicy: parsed.data.resultPolicy,
    showAnswersAfterResult: parsed.data.showAnswersAfterResult,
    showExplanationsAfterResult: parsed.data.showExplanationsAfterResult,
    shuffleQuestions: parsed.data.shuffleQuestions,
    shuffleOptions: parsed.data.shuffleOptions,
    proctorConfig: parsed.data.proctorConfig,
    sections,
  });

  // Note: ongoing attempts keep their frozen paperJson untouched
  persistDb();
  res.json({ exam });
});

router.post('/:id/publish', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  const preview = generateFrozenPaper(exam, db.questions, 'publish-check');
  if (preview.questions.length === 0) {
    sendError(res, 400, 'EMPTY_EXAM', 'Cannot publish an exam with zero resolved questions.');
    return;
  }
  const before = exam.status;
  exam.status = 'PUBLISHED';
  persistDb();
  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'EXAM_PUBLISHED',
    entity: 'Exam',
    entityId: exam.id,
    before: { status: before },
    after: { status: 'PUBLISHED' },
    ip: req.clientIp,
  });
  res.json({ exam });
});

router.post('/:id/unpublish', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  exam.status = 'DRAFT';
  persistDb();
  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'EXAM_UNPUBLISHED',
    entity: 'Exam',
    entityId: exam.id,
    ip: req.clientIp,
  });
  res.json({ exam });
});

router.post('/:id/clone', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const db = getDb();
  const source = db.exams.find((e) => e.id === req.params.id);
  if (!source) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  const cloneId = newId('exam');
  const cloned: Exam = {
    ...JSON.parse(JSON.stringify(source)),
    id: cloneId,
    ownerId: req.user!.id,
    title: `${source.title} (Copy)`,
    status: 'DRAFT',
    resultsReleased: false,
    createdAt: new Date().toISOString(),
  };
  cloned.sections = cloned.sections.map((s) => {
    const newSecId = newId('sec');
    return {
      ...s,
      id: newSecId,
      examId: cloneId,
      questions: s.questions.map((q) => ({ ...q, id: newId('eq'), sectionId: newSecId })),
    };
  });
  db.exams.unshift(cloned);
  persistDb();
  res.status(201).json({ exam: cloned });
});

router.post('/:id/assign', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  const batchIds: string[] = Array.isArray(req.body?.batchIds) ? req.body.batchIds : [];
  const userIds: string[] = Array.isArray(req.body?.userIds) ? req.body.userIds : [];

  db.examAssignments = db.examAssignments.filter((ea) => ea.examId !== exam.id);
  for (const batchId of batchIds) {
    db.examAssignments.push({ id: newId('ea'), examId: exam.id, batchId, userId: null });
  }
  for (const userId of userIds) {
    db.examAssignments.push({ id: newId('ea'), examId: exam.id, batchId: null, userId });
  }
  persistDb();
  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'EXAM_ASSIGNED',
    entity: 'Exam',
    entityId: exam.id,
    after: { batchIds, userIds },
    ip: req.clientIp,
  });
  res.json({ ok: true, batchIds, userIds });
});

// Exam Session Batch Roster: list all enrolled students, batches, live status & accommodations
router.get('/:id/roster', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req, res) => {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }

  const assignedBatchIds = db.examAssignments
    .filter((ea) => ea.examId === exam.id && ea.batchId)
    .map((ea) => ea.batchId!);
  const assignedUserIds = db.examAssignments
    .filter((ea) => ea.examId === exam.id && ea.userId)
    .map((ea) => ea.userId!);

  const allBatches = db.batches.map((b) => ({
    id: b.id,
    name: b.name,
    description: b.description || '',
    memberCount: db.batchMembers.filter((bm) => bm.batchId === b.id).length,
    assigned: assignedBatchIds.includes(b.id),
  }));

  const enrolledMap = new Map<string, { batchIds: Set<string>; direct: boolean }>();
  for (const bId of assignedBatchIds) {
    for (const bm of db.batchMembers.filter((m) => m.batchId === bId)) {
      const entry = enrolledMap.get(bm.userId) ?? { batchIds: new Set<string>(), direct: false };
      entry.batchIds.add(bId);
      enrolledMap.set(bm.userId, entry);
    }
  }
  for (const uId of assignedUserIds) {
    const entry = enrolledMap.get(uId) ?? { batchIds: new Set<string>(), direct: false };
    entry.direct = true;
    enrolledMap.set(uId, entry);
  }

  const batchById = new Map(db.batches.map((b) => [b.id, b.name]));
  const students = Array.from(enrolledMap.entries())
    .map(([userId, meta]) => {
      const user = db.users.find((u) => u.id === userId);
      if (!user) return null;
      const attempts = db.attempts
        .filter((a) => a.examId === exam.id && a.userId === user.id)
        .sort((a, b) => b.attemptNo - a.attemptNo);
      const latest = attempts[0] ?? null;
      const acc = db.accommodations.find((ac) => ac.examId === exam.id && ac.userId === user.id) ?? null;

      const batchNames = Array.from(meta.batchIds)
        .map((id) => batchById.get(id))
        .filter((v): v is string => Boolean(v));

      return {
        userId: user.id,
        name: user.name,
        email: user.email,
        isActive: user.isActive,
        batchIds: Array.from(meta.batchIds),
        batchNames,
        directAssigned: meta.direct,
        attemptId: latest?.id ?? null,
        attemptStatus: latest?.status ?? 'NOT_STARTED',
        score: latest?.score ?? null,
        maxScore: latest?.maxScore ?? null,
        riskScore: latest ? latest.riskScore : null,
        violationCount: latest?.violationCount ?? 0,
        accommodation: acc
          ? {
              extraTimePercent: acc.extraTimePercent,
              waiveWebcam: acc.waiveWebcam,
              waiveMicrophone: acc.waiveMicrophone,
              waiveFullscreen: acc.waiveFullscreen,
            }
          : null,
        createdAt: user.createdAt,
      };
    })
    .filter((row): row is NonNullable<typeof row> => Boolean(row));

  res.json({
    exam: {
      id: exam.id,
      title: exam.title,
      subject: exam.subject,
      status: exam.status,
      durationMinutes: exam.durationMinutes,
    },
    assignedBatchIds,
    allBatches,
    students,
  });
});

// Bulk CSV Import directly into the current exam session & batch(es)
// CSV columns supported: name,email,batch,extraTimePercent
router.post('/:id/roster/import-csv', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }

  const rawCsv = typeof req.body?.csv === 'string' ? req.body.csv : typeof req.body?.csvText === 'string' ? req.body.csvText : '';
  const csv = rawCsv.trim();
  if (!csv) {
    sendError(res, 400, 'EMPTY_CSV', 'CSV content is required.');
    return;
  }

  const rawBatchName =
    typeof req.body?.targetBatchName === 'string'
      ? req.body.targetBatchName
      : typeof req.body?.defaultBatchName === 'string'
      ? req.body.defaultBatchName
      : '';
  const fallbackBatchName =
    rawBatchName.trim().length >= 2 ? rawBatchName.trim() : `${exam.subject} Session Batch`;

  const parsed = Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true });
  if (!parsed.data || parsed.data.length === 0) {
    sendError(res, 400, 'INVALID_CSV', 'No student rows found in CSV.');
    return;
  }

  let createdUsers = 0;
  let existingUsersEnrolled = 0;
  let accommodationsApplied = 0;
  const batchesAssignedSet = new Set<string>();
  const skipped: Array<{ row: number; reason: string }> = [];

  const ensureBatchAssigned = (batchName: string) => {
    let batch = db.batches.find((b) => b.name.toLowerCase() === batchName.toLowerCase());
    if (!batch) {
      batch = {
        id: newId('batch'),
        name: batchName,
        description: `Imported for ${exam.title}`,
        createdAt: new Date().toISOString(),
      };
      db.batches.push(batch);
    }
    if (!db.examAssignments.some((ea) => ea.examId === exam.id && ea.batchId === batch!.id)) {
      db.examAssignments.push({ id: newId('ea'), examId: exam.id, batchId: batch.id, userId: null });
    }
    batchesAssignedSet.add(batch.name);
    return batch;
  };

  parsed.data.forEach((row, idx) => {
    const name = (row.name || row.Name || row.full_name || row['Full Name'] || '').trim();
    const email = (row.email || row.Email || row.email_address || '').trim().toLowerCase();
    const batchCell = (row.batch || row.Batch || row.cohort || row.Cohort || '').trim();
    const extraTimeRaw = (row.extraTimePercent || row.extra_time || row.extraTime || '').trim();

    if (!name || !email || !email.includes('@')) {
      skipped.push({ row: idx + 2, reason: !email.includes('@') ? 'Invalid email' : 'Missing name' });
      return;
    }

    let user = db.users.find((u) => u.email.toLowerCase() === email);
    if (!user) {
      user = {
        id: newId('usr'),
        name,
        email,
        passwordHash: bcrypt.hashSync('Welcome@1234', 10),
        role: 'STUDENT',
        mustChangePassword: true,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        createdAt: new Date().toISOString(),
      };
      db.users.push(user);
      createdUsers++;
    } else {
      existingUsersEnrolled++;
    }

    const batch = ensureBatchAssigned(batchCell || fallbackBatchName);
    if (!db.batchMembers.some((bm) => bm.batchId === batch.id && bm.userId === user!.id)) {
      db.batchMembers.push({
        id: newId('bm'),
        batchId: batch.id,
        userId: user.id,
        joinedAt: new Date().toISOString(),
      });
    }

    const extraPct = Number(extraTimeRaw);
    if (extraTimeRaw && Number.isFinite(extraPct) && extraPct > 0 && extraPct <= 200) {
      let acc = db.accommodations.find((a) => a.examId === exam.id && a.userId === user!.id);
      if (acc) {
        acc.extraTimePercent = Math.round(extraPct);
      } else {
        db.accommodations.push({
          id: newId('acc'),
          examId: exam.id,
          userId: user.id,
          extraTimePercent: Math.round(extraPct),
          waiveWebcam: false,
          waiveMicrophone: false,
          waiveFullscreen: false,
          notes: 'Imported via exam session CSV roster',
        });
      }
      accommodationsApplied++;
    }
  });

  persistDb();
  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'EXAM_ROSTER_CSV_IMPORTED',
    entity: 'Exam',
    entityId: exam.id,
    after: {
      createdUsers,
      existingUsersEnrolled,
      batchesAssigned: Array.from(batchesAssignedSet),
      accommodationsApplied,
      skippedCount: skipped.length,
    },
    ip: req.clientIp,
  });

  res.status(201).json({
    createdUsers,
    existingUsersEnrolled,
    batchesAssigned: Array.from(batchesAssignedSet),
    accommodationsApplied,
    skipped,
  });
});

// Remove student from current exam session (detaches direct assignment & removes from exam's assigned batch if requested)
router.delete('/:id/roster/students/:userId', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }

  const userId = req.params.userId;
  const assignedBatchIds = db.examAssignments
    .filter((ea) => ea.examId === exam.id && ea.batchId)
    .map((ea) => ea.batchId!);

  db.examAssignments = db.examAssignments.filter((ea) => !(ea.examId === exam.id && ea.userId === userId));
  db.batchMembers = db.batchMembers.filter((bm) => !(assignedBatchIds.includes(bm.batchId) && bm.userId === userId));
  persistDb();

  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'EXAM_ROSTER_STUDENT_REMOVED',
    entity: 'Exam',
    entityId: exam.id,
    after: { removedUserId: userId },
    ip: req.clientIp,
  });

  res.json({ ok: true });
});

router.put('/:id/accommodations', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  const parsed = accommodationSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid accommodation.');
    return;
  }

  let acc = db.accommodations.find((a) => a.examId === exam.id && a.userId === parsed.data.userId);
  if (acc) {
    Object.assign(acc, parsed.data);
  } else {
    acc = { id: newId('acc'), examId: exam.id, ...parsed.data };
    db.accommodations.push(acc);
  }
  persistDb();

  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'ACCOMMODATION_UPDATED',
    entity: 'Accommodation',
    entityId: acc.id,
    after: acc,
    ip: req.clientIp,
  });

  res.json({ accommodation: acc });
});

router.get('/:id/preview', requireAuth, requireRole('ADMIN', 'TEACHER'), (req, res) => {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  const seed = typeof req.query.seed === 'string' && req.query.seed ? req.query.seed : `preview-${exam.id}`;
  const paper = generateFrozenPaper(exam, db.questions, seed);
  res.json({ exam, paper });
});

router.post('/:id/release-results', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  exam.resultsReleased = true;
  persistDb();
  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'RESULTS_RELEASED',
    entity: 'Exam',
    entityId: exam.id,
    ip: req.clientIp,
  });
  res.json({ ok: true, exam });
});

// Analytics & Exports
router.get('/:id/analytics', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req, res) => {
  const analytics = computeExamAnalytics(req.params.id);
  if (!analytics) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  res.json(analytics);
});

router.get('/:id/questions-analytics', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req, res) => {
  res.json({ questions: computeQuestionAnalytics(req.params.id) });
});

router.get('/:id/integrity', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req, res) => {
  res.json(computeIntegrityAnalytics(req.params.id));
});

router.get('/:id/similarity', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req, res) => {
  res.json(computeExamSimilarity(req.params.id));
});

router.get('/:id/performance-dataset', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req, res) => {
  const dataset = computePerformanceReportDataset(req.params.id);
  if (!dataset) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  res.json(dataset);
});

router.post('/:id/performance-report.pdf', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req: AuthRequest, res) => {
  const dataset = computePerformanceReportDataset(req.params.id);
  if (!dataset) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  const graphs = req.body?.graphs;
  if (
    !graphs ||
    typeof graphs.histogram !== 'string' ||
    typeof graphs.leaderboard !== 'string' ||
    typeof graphs.radar !== 'string' ||
    typeof graphs.scatter !== 'string'
  ) {
    sendError(res, 400, 'INVALID_GRAPH_IMAGES', 'Four PNG graph images (histogram, leaderboard, radar, scatter) are required.');
    return;
  }

  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'PERFORMANCE_GRAPHS_PDF_EXPORTED',
    entity: 'Exam',
    entityId: dataset.exam.id,
    after: { totalStudents: dataset.summary.totalStudents, examTitle: dataset.exam.title },
    ip: req.clientIp,
  });

  const ok = streamPerformanceGraphsPdf(dataset, graphs, res);
  if (!ok) {
    sendError(res, 400, 'INVALID_PNG_BUFFER', 'One or more graph images were not valid PNG payloads.');
  }
});

router.get('/:id/results.csv', requireAuth, requireRole('ADMIN', 'TEACHER'), (req, res) => {
  const csv = buildExamResultsCsv(req.params.id);
  if (!csv) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="examguard-results-${req.params.id}.csv"`);
  res.send(csv);
});

export default router;
