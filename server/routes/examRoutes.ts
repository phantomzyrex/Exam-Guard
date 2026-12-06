import { Router } from 'express';
import { accommodationSchema, examCreateSchema } from '../../src/shared/schemas.ts';
import { generateFrozenPaper } from '../../src/shared/shuffle.ts';
import { getDb, newId, persistDb, recordAudit } from '../db/store.ts';
import { requireAuth, requireRole, sendError, type AuthRequest } from '../utils/auth.ts';
import {
  computeExamAnalytics,
  computeExamSimilarity,
  computeIntegrityAnalytics,
  computeQuestionAnalytics,
} from '../services/analytics.ts';
import { buildExamResultsCsv } from '../services/exports.ts';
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

// Analytics & CSV Export
router.get('/:id/analytics', requireAuth, requireRole('ADMIN', 'TEACHER'), (req, res) => {
  const analytics = computeExamAnalytics(req.params.id);
  if (!analytics) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  res.json(analytics);
});

router.get('/:id/questions-analytics', requireAuth, requireRole('ADMIN', 'TEACHER'), (req, res) => {
  res.json({ questions: computeQuestionAnalytics(req.params.id) });
});

router.get('/:id/integrity', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req, res) => {
  res.json(computeIntegrityAnalytics(req.params.id));
});

router.get('/:id/similarity', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req, res) => {
  res.json(computeExamSimilarity(req.params.id));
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
