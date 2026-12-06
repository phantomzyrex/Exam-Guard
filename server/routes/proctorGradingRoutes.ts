import express, { Router } from 'express';
import {
  manualGradeSchema,
  proctorActionSchema,
  proctorEventBatchSchema,
  reEvaluationRequestSchema,
  reEvaluationResolveSchema,
  reviewDecisionSchema,
} from '../../src/shared/schemas.ts';
import { PROCTOR_EVENT_WEIGHTS } from '../../src/shared/constants.ts';
import { calculateRiskScore } from '../../src/shared/risk.ts';
import { computeAttemptTimer } from '../../src/shared/timer.ts';
import { getDb, newId, persistDb, recordAudit } from '../db/store.ts';
import { requireAuth, requireRole, sendError, type AuthRequest } from '../utils/auth.ts';
import { createSignedUploadToken, readMediaBuffer, saveMediaBuffer, verifySignedUploadToken } from '../utils/storage.ts';
import { finalizeAttempt, recalculateAttemptScore } from '../services/attemptLifecycle.ts';
import { broadcastAttemptUpdate, executeProctorAction, getIO } from '../sockets/proctorSocket.ts';
import type { ProctorEvent } from '../../src/shared/types.ts';

const router = Router();

// Batch upload proctor events from active student attempt
router.post('/attempts/:id/events', requireAuth, requireRole('STUDENT'), (req: AuthRequest, res) => {
  const parsed = proctorEventBatchSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid proctor events.');
    return;
  }

  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === req.params.id && a.userId === req.user!.id);
  if (!attempt) {
    sendError(res, 403, 'FORBIDDEN', 'Attempt not found or access denied.');
    return;
  }
  if (attempt.status !== 'ACTIVE') {
    // Spec rule: events from an attempt that is not ACTIVE are ignored
    res.json({ ignored: true, status: attempt.status, violationCount: attempt.violationCount, riskScore: attempt.riskScore });
    return;
  }

  const exam = db.exams.find((e) => e.id === attempt.examId);
  const maxViolations = exam?.proctorConfig.maxViolations ?? 5;
  const created: ProctorEvent[] = [];

  for (const item of parsed.data.events) {
    const spec = PROCTOR_EVENT_WEIGHTS[item.type];
    if (!spec) continue;
    const ev: ProctorEvent = {
      id: newId('pev'),
      attemptId: attempt.id,
      type: item.type,
      severity: spec.severity,
      confidence: item.confidence,
      metadata: item.metadata,
      questionNo: item.questionNo,
      snapshotId: item.snapshotId ?? null,
      createdAt: new Date().toISOString(),
    };
    db.proctorEvents.push(ev);
    created.push(ev);
  }

  const allEvents = db.proctorEvents.filter((e) => e.attemptId === attempt.id);
  const risk = calculateRiskScore(allEvents);
  attempt.riskScore = risk.score;
  attempt.violationCount = risk.violationCount;
  persistDb();

  const io = getIO();
  for (const ev of created) {
    io?.to('proctor:all').to(`proctor:exam:${attempt.examId}`).emit('live:event', {
      attemptId: attempt.id,
      examId: attempt.examId,
      studentName: req.user!.name,
      event: ev,
      riskScore: attempt.riskScore,
      violationCount: attempt.violationCount,
    });
  }

  let autoSubmitted = false;
  if (attempt.violationCount >= maxViolations) {
    autoSubmitted = true;
    db.proctorEvents.push({
      id: newId('pev'),
      attemptId: attempt.id,
      type: 'AUTO_SUBMIT_VIOLATIONS',
      severity: 'HIGH',
      confidence: 1,
      metadata: { violationCount: attempt.violationCount, maxViolations },
      questionNo: attempt.currentQuestionNo,
      snapshotId: null,
      createdAt: new Date().toISOString(),
    });
    finalizeAttempt(attempt.id, 'AUTO_SUBMITTED', { id: null, name: 'ExamGuard Proctoring', role: 'SYSTEM' });
    io?.to(`attempt:${attempt.id}`).emit('attempt:auto-submitted', {
      reason: 'MAX_VIOLATIONS',
      receiptId: attempt.receiptId,
    });
    io?.to('proctor:all').to(`proctor:exam:${attempt.examId}`).emit('live:attempt-ended', {
      attemptId: attempt.id,
      status: 'AUTO_SUBMITTED',
    });
  } else {
    broadcastAttemptUpdate(attempt.id);
  }

  res.status(201).json({
    recorded: created.length,
    violationCount: attempt.violationCount,
    maxViolations,
    remainingViolations: Math.max(0, maxViolations - attempt.violationCount),
    riskScore: attempt.riskScore,
    autoSubmitted,
    receiptId: attempt.receiptId,
  });
});

// Presigned-style snapshot upload flow
router.post('/attempts/:id/snapshots/presign', requireAuth, requireRole('STUDENT'), (req: AuthRequest, res) => {
  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === req.params.id && a.userId === req.user!.id);
  if (!attempt || attempt.status !== 'ACTIVE') {
    sendError(res, 403, 'FORBIDDEN', 'Active student attempt required.');
    return;
  }

  const contentType = req.body?.contentType === 'image/png' ? 'image/png' : 'image/jpeg';
  const ext = contentType === 'image/png' ? 'png' : 'jpg';
  const snapId = newId('snap');
  const objectKey = `snapshots/${attempt.id}/${snapId}.${ext}`;
  const { token, expiresAt } = createSignedUploadToken({ objectKey, attemptId: attempt.id, contentType });

  res.json({
    snapshotId: snapId,
    objectKey,
    uploadUrl: `/api/media/upload/${token}`,
    contentType,
    maxBytes: 1_500_000,
    expiresAt,
  });
});

router.put(
  '/media/upload/:token',
  express.raw({ type: ['image/jpeg', 'image/png', 'application/octet-stream'], limit: '2mb' }),
  (req, res) => {
    const payload = verifySignedUploadToken(req.params.token);
    if (!payload) {
      sendError(res, 403, 'INVALID_UPLOAD_TOKEN', 'Presigned upload URL is invalid or expired.');
      return;
    }
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0 || body.length > 2_000_000) {
      sendError(res, 400, 'INVALID_IMAGE_SIZE', 'Snapshot image must be between 1 byte and 2 MB.');
      return;
    }
    const bytes = saveMediaBuffer(payload.objectKey, body);
    res.json({ ok: true, objectKey: payload.objectKey, bytes });
  }
);

router.post('/attempts/:id/snapshots/confirm', requireAuth, requireRole('STUDENT'), (req: AuthRequest, res) => {
  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === req.params.id && a.userId === req.user!.id);
  if (!attempt) {
    sendError(res, 403, 'FORBIDDEN', 'Attempt not found.');
    return;
  }
  const objectKey = typeof req.body?.objectKey === 'string' ? req.body.objectKey : '';
  const snapshotId = typeof req.body?.snapshotId === 'string' ? req.body.snapshotId : newId('snap');
  if (!objectKey) {
    sendError(res, 400, 'MISSING_KEY', 'Snapshot objectKey is required.');
    return;
  }

  const snap = {
    id: snapshotId,
    attemptId: attempt.id,
    objectKey,
    url: `/api/media/${snapshotId}`,
    flagged: Boolean(req.body?.flagged),
    reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
    createdAt: new Date().toISOString(),
  };
  db.snapshots.push(snap);
  persistDb();
  broadcastAttemptUpdate(attempt.id);
  res.status(201).json({ snapshot: snap });
});

// Role-restricted, audit-logged snapshot media retrieval
router.get('/media/:snapshotId', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req: AuthRequest, res) => {
  const db = getDb();
  const snap = db.snapshots.find((s) => s.id === req.params.snapshotId);
  if (!snap) {
    sendError(res, 404, 'MEDIA_NOT_FOUND', 'Snapshot not found or removed by retention policy.');
    return;
  }
  const buf = readMediaBuffer(snap.objectKey);
  if (!buf) {
    sendError(res, 404, 'MEDIA_EXPIRED', 'Snapshot media file is no longer stored.');
    return;
  }
  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'SNAPSHOT_VIEWED',
    entity: 'Snapshot',
    entityId: snap.id,
    after: { attemptId: snap.attemptId },
    ip: req.clientIp,
  });
  res.setHeader('Content-Type', snap.objectKey.endsWith('.png') ? 'image/png' : 'image/jpeg');
  res.setHeader('Cache-Control', 'private, max-age=60');
  res.send(buf);
});

// Live Proctor Dashboard Feed
router.get('/proctor/live', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req, res) => {
  const db = getDb();
  const examIdFilter = typeof req.query.examId === 'string' ? req.query.examId : '';
  const batchIdFilter = typeof req.query.batchId === 'string' ? req.query.batchId : '';
  const includeCompleted = req.query.includeCompleted === 'true';

  const now = Date.now();
  let attempts = db.attempts.filter((a) =>
    includeCompleted ? true : a.status === 'ACTIVE' || a.status === 'PAUSED'
  );
  if (examIdFilter) attempts = attempts.filter((a) => a.examId === examIdFilter);
  if (batchIdFilter) {
    const memberSet = new Set(db.batchMembers.filter((bm) => bm.batchId === batchIdFilter).map((bm) => bm.userId));
    attempts = attempts.filter((a) => memberSet.has(a.userId));
  }

  const sessions = attempts.map((a) => {
    const student = db.users.find((u) => u.id === a.userId);
    const exam = db.exams.find((e) => e.id === a.examId);
    const acc = db.accommodations.find((ac) => ac.examId === a.examId && ac.userId === a.userId);
    const batchIds = db.batchMembers.filter((bm) => bm.userId === a.userId).map((bm) => bm.batchId);
    const batchNames = batchIds.map((id) => db.batches.find((b) => b.id === id)?.name).filter(Boolean);
    const timer = computeAttemptTimer(
      {
        startedAt: a.startedAt,
        durationMinutes: exam?.durationMinutes ?? 60,
        extraTimePercent: acc?.extraTimePercent ?? 0,
        pausedMs: a.pausedMs,
        extraMs: a.extraMs,
        pausedAt: a.pausedAt,
        status: a.status,
        examEndsAt: exam?.endsAt,
      },
      now,
      db.settings.graceWindowSeconds
    );
    const snaps = db.snapshots
      .filter((s) => s.attemptId === a.id)
      .sort((x, y) => new Date(y.createdAt).getTime() - new Date(x.createdAt).getTime());
    const lastSeenSec = Math.round((now - new Date(a.lastHeartbeatAt).getTime()) / 1000);

    return {
      attemptId: a.id,
      examId: a.examId,
      examTitle: exam?.title ?? '',
      studentId: a.userId,
      studentName: student?.name ?? 'Unknown',
      studentEmail: student?.email ?? '',
      batchNames,
      status: a.status,
      reviewStatus: a.reviewStatus,
      currentQuestionNo: a.currentQuestionNo,
      totalQuestions: a.paperJson.questions.length,
      remainingMs: timer.remainingMs,
      violationCount: a.violationCount,
      maxViolations: exam?.proctorConfig.maxViolations ?? 5,
      riskScore: a.riskScore,
      connectionStatus: a.status !== 'ACTIVE' && a.status !== 'PAUSED' ? 'ENDED' : lastSeenSec <= 25 ? 'ONLINE' : 'STALE',
      lastHeartbeatAt: a.lastHeartbeatAt,
      latestSnapshotUrl: snaps[0]?.url ?? null,
      latestSnapshotFlagged: snaps[0]?.flagged ?? false,
      startedAt: a.startedAt,
      submittedAt: a.submittedAt,
    };
  });

  res.json({ sessions, serverNow: new Date(now).toISOString() });
});

// Attempt timeline & full review data
router.get('/attempts/:id/timeline', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req: AuthRequest, res) => {
  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === req.params.id);
  if (!attempt) {
    sendError(res, 404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');
    return;
  }
  const student = db.users.find((u) => u.id === attempt.userId);
  const exam = db.exams.find((e) => e.id === attempt.examId);
  const events = db.proctorEvents
    .filter((e) => e.attemptId === attempt.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const snapshots = db.snapshots
    .filter((s) => s.attemptId === attempt.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const actions = db.proctorActions
    .filter((ac) => ac.attemptId === attempt.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const riskAssessment = calculateRiskScore(events);
  const qById = new Map(db.questions.map((q) => [q.id, q]));
  const answerSheet = attempt.paperJson.questions.map((fq) => {
    const ans = db.answers.find((a) => a.attemptId === attempt.id && a.questionId === fq.questionId);
    const canonical = qById.get(fq.questionId);
    return {
      questionNo: fq.questionNo,
      questionId: fq.questionId,
      type: fq.type,
      text: fq.text,
      marks: fq.marks,
      response: ans?.response ?? null,
      timeSpentMs: ans?.timeSpentMs ?? 0,
      awardedMarks: ans?.awardedMarks ?? null,
      feedback: ans?.feedback ?? null,
      correctAnswer: canonical?.correctAnswer ?? null,
    };
  });

  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'ATTEMPT_TIMELINE_VIEWED',
    entity: 'Attempt',
    entityId: attempt.id,
    ip: req.clientIp,
  });

  res.json({
    attempt,
    student: student ? { id: student.id, name: student.name, email: student.email } : null,
    exam: exam ? { id: exam.id, title: exam.title, durationMinutes: exam.durationMinutes, proctorConfig: exam.proctorConfig } : null,
    events,
    snapshots,
    actions,
    riskAssessment,
    answerSheet,
  });
});

// Proctor live interventions
router.post('/attempts/:id/actions', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req: AuthRequest, res) => {
  const parsed = proctorActionSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid proctor action.');
    return;
  }

  const result = executeProctorAction({
    attemptId: req.params.id,
    proctor: req.user!,
    action: parsed.data.action,
    message: parsed.data.message,
    extraMinutes: parsed.data.extraMinutes,
    reason: parsed.data.reason,
    ip: req.clientIp,
  });

  if (!result) {
    sendError(res, 404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');
    return;
  }

  res.json({ ok: true, action: result.actionRecord, status: result.attempt.status, deadlineAt: result.attempt.deadlineAt });
});

// Post-exam review decision (Cleared / Suspicious / Invalidated with mandatory comment)
router.post('/attempts/:id/review', requireAuth, requireRole('ADMIN', 'TEACHER', 'PROCTOR'), (req: AuthRequest, res) => {
  const parsed = reviewDecisionSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Review decision and comment are required.');
    return;
  }

  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === req.params.id);
  if (!attempt) {
    sendError(res, 404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');
    return;
  }

  const before = { reviewStatus: attempt.reviewStatus, reviewComment: attempt.reviewComment };
  attempt.reviewStatus = parsed.data.reviewStatus;
  attempt.reviewComment = parsed.data.reviewComment;
  attempt.reviewedBy = req.user!.id;
  attempt.reviewedAt = new Date().toISOString();
  persistDb();

  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'ATTEMPT_REVIEW_DECISION',
    entity: 'Attempt',
    entityId: attempt.id,
    before,
    after: { reviewStatus: attempt.reviewStatus, reviewComment: attempt.reviewComment },
    ip: req.clientIp,
  });

  res.json({ ok: true, attempt });
});

// GRADING QUEUE & MANUAL GRADING
router.get('/exams/:id/grading-queue', requireAuth, requireRole('ADMIN', 'TEACHER'), (req, res) => {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }

  const completedAttempts = db.attempts.filter(
    (a) => a.examId === exam.id && (a.status === 'SUBMITTED' || a.status === 'AUTO_SUBMITTED' || a.status === 'TERMINATED')
  );
  const qById = new Map(db.questions.map((q) => [q.id, q]));

  const items = [];
  for (const att of completedAttempts) {
    const student = db.users.find((u) => u.id === att.userId);
    for (const fq of att.paperJson.questions) {
      const canonical = qById.get(fq.questionId);
      if (!canonical) continue;
      if (canonical.type !== 'ESSAY' && canonical.type !== 'SHORT_TEXT') continue;
      const ans = db.answers.find((a) => a.attemptId === att.id && a.questionId === fq.questionId);
      if (!ans) continue;
      items.push({
        answerId: ans.id,
        attemptId: att.id,
        studentName: student?.name ?? 'Unknown',
        studentEmail: student?.email ?? '',
        questionId: canonical.id,
        questionType: canonical.type,
        questionText: canonical.text,
        rubric: canonical.correctAnswer.rubric || canonical.explanation,
        maxMarks: fq.marks,
        responseText: ans.response?.textValue ?? '',
        awardedMarks: ans.awardedMarks,
        feedback: ans.feedback ?? '',
        gradedAt: ans.gradedAt,
        gradeHistory: ans.gradeHistory,
      });
    }
  }

  // Sort ungraded first
  items.sort((a, b) => {
    if (a.awardedMarks === null && b.awardedMarks !== null) return -1;
    if (a.awardedMarks !== null && b.awardedMarks === null) return 1;
    return a.studentName.localeCompare(b.studentName);
  });

  const reEvaluations = db.reEvaluations.filter((r) => r.examId === exam.id);
  res.json({ examTitle: exam.title, resultsReleased: exam.resultsReleased, items, reEvaluations });
});

router.put('/answers/:id/grade', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const parsed = manualGradeSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid grading payload.');
    return;
  }

  const db = getDb();
  const ans = db.answers.find((a) => a.id === req.params.id);
  if (!ans) {
    sendError(res, 404, 'ANSWER_NOT_FOUND', 'Answer not found.');
    return;
  }
  const attempt = db.attempts.find((a) => a.id === ans.attemptId);
  const fq = attempt?.paperJson.questions.find((q) => q.questionId === ans.questionId);
  const maxMarks = fq?.marks ?? 100;

  if (parsed.data.awardedMarks > maxMarks) {
    sendError(res, 400, 'MARKS_EXCEED_MAX', `Awarded marks cannot exceed maximum marks (${maxMarks}).`);
    return;
  }

  const previousMarks = ans.awardedMarks;
  ans.awardedMarks = Math.round(parsed.data.awardedMarks * 100) / 100;
  ans.feedback = parsed.data.feedback;
  ans.graderId = req.user!.id;
  ans.gradedAt = new Date().toISOString();
  ans.gradeHistory.push({
    previousMarks,
    newMarks: ans.awardedMarks,
    graderId: req.user!.id,
    graderName: req.user!.name,
    reason: parsed.data.reason || (previousMarks === null ? 'Manual rubric grading' : 'Grade updated'),
    timestamp: ans.gradedAt,
  });

  const newTotal = recalculateAttemptScore(ans.attemptId);

  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'ANSWER_GRADED',
    entity: 'Answer',
    entityId: ans.id,
    before: { awardedMarks: previousMarks },
    after: { awardedMarks: ans.awardedMarks, feedback: ans.feedback, attemptTotal: newTotal },
    ip: req.clientIp,
  });

  res.json({ ok: true, answer: ans, attemptScore: newTotal });
});

router.post('/answers/:id/re-evaluation', requireAuth, requireRole('STUDENT'), (req: AuthRequest, res) => {
  const parsed = reEvaluationRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Please provide a reason.');
    return;
  }

  const db = getDb();
  const ans = db.answers.find((a) => a.id === req.params.id);
  if (!ans) {
    sendError(res, 404, 'ANSWER_NOT_FOUND', 'Answer not found.');
    return;
  }
  const attempt = db.attempts.find((a) => a.id === ans.attemptId);
  if (!attempt || attempt.userId !== req.user!.id) {
    sendError(res, 403, 'FORBIDDEN', 'You can only request re-evaluation on your own answers.');
    return;
  }

  const existing = db.reEvaluations.find((r) => r.answerId === ans.id && r.status === 'PENDING');
  if (existing) {
    sendError(res, 409, 'ALREADY_REQUESTED', 'A re-evaluation request is already pending for this question.');
    return;
  }

  const reqRecord = {
    id: newId('reeval'),
    answerId: ans.id,
    attemptId: attempt.id,
    examId: attempt.examId,
    questionId: ans.questionId,
    studentId: req.user!.id,
    studentName: req.user!.name,
    reason: parsed.data.reason,
    status: 'PENDING' as const,
    response: null,
    previousMarks: ans.awardedMarks,
    newMarks: null,
    resolvedBy: null,
    createdAt: new Date().toISOString(),
    resolvedAt: null,
  };
  db.reEvaluations.unshift(reqRecord);
  persistDb();

  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'REEVALUATION_REQUESTED',
    entity: 'ReEvaluation',
    entityId: reqRecord.id,
    after: { answerId: ans.id, reason: reqRecord.reason },
    ip: req.clientIp,
  });

  res.status(201).json({ reEvaluation: reqRecord });
});

router.patch('/re-evaluations/:id', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const parsed = reEvaluationResolveSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid resolution.');
    return;
  }

  const db = getDb();
  const reEval = db.reEvaluations.find((r) => r.id === req.params.id);
  if (!reEval) {
    sendError(res, 404, 'REEVALUATION_NOT_FOUND', 'Re-evaluation request not found.');
    return;
  }

  const ans = db.answers.find((a) => a.id === reEval.answerId);
  const attempt = db.attempts.find((a) => a.id === reEval.attemptId);
  const fq = attempt?.paperJson.questions.find((q) => q.questionId === reEval.questionId);
  const maxMarks = fq?.marks ?? 100;

  if (parsed.data.status === 'APPROVED' && typeof parsed.data.newMarks === 'number') {
    if (parsed.data.newMarks > maxMarks) {
      sendError(res, 400, 'MARKS_EXCEED_MAX', `Updated marks cannot exceed ${maxMarks}.`);
      return;
    }
    if (ans) {
      const prev = ans.awardedMarks;
      ans.awardedMarks = Math.round(parsed.data.newMarks * 100) / 100;
      ans.graderId = req.user!.id;
      ans.gradedAt = new Date().toISOString();
      ans.feedback = `${ans.feedback ? `${ans.feedback}\n` : ''}[Re-evaluation]: ${parsed.data.response}`;
      ans.gradeHistory.push({
        previousMarks: prev,
        newMarks: ans.awardedMarks,
        graderId: req.user!.id,
        graderName: req.user!.name,
        reason: `Re-evaluation approved: ${parsed.data.response}`,
        timestamp: ans.gradedAt,
      });
      recalculateAttemptScore(ans.attemptId);
    }
    reEval.newMarks = parsed.data.newMarks;
  }

  reEval.status = parsed.data.status;
  reEval.response = parsed.data.response;
  reEval.resolvedBy = req.user!.id;
  reEval.resolvedAt = new Date().toISOString();
  persistDb();

  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: `REEVALUATION_${reEval.status}`,
    entity: 'ReEvaluation',
    entityId: reEval.id,
    before: { marks: reEval.previousMarks },
    after: { marks: reEval.newMarks, response: reEval.response },
    ip: req.clientIp,
  });

  res.json({ ok: true, reEvaluation: reEval });
});

export default router;
