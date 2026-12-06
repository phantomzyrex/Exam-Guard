import { Router } from 'express';
import crypto from 'crypto';
import { saveAnswerSchema, startAttemptSchema } from '../../src/shared/schemas.ts';
import { generateFrozenPaper } from '../../src/shared/shuffle.ts';
import { computeAttemptTimer } from '../../src/shared/timer.ts';
import { getDb, getStudentAssignedExamIds, newId, persistDb, recordAudit } from '../db/store.ts';
import { requireAuth, requireRole, sendError, type AuthRequest } from '../utils/auth.ts';
import { finalizeAttempt } from '../services/attemptLifecycle.ts';
import { computeStudentPerformance } from '../services/analytics.ts';
import { streamAttemptReportPdf } from '../services/exports.ts';
import { broadcastAttemptUpdate, getIO } from '../sockets/proctorSocket.ts';
import type { Attempt, Exam } from '../../src/shared/types.ts';

const router = Router();

// Temporary in-memory system-check stamps keyed by `${userId}:${examId}`
const systemCheckRegistry = new Map<string, { passed: boolean; result: Record<string, unknown>; checkedAt: string }>();

function isResultVisibleToStudent(exam: Exam, attempt: Attempt): boolean {
  if (attempt.status === 'ACTIVE' || attempt.status === 'PAUSED' || attempt.status === 'NOT_STARTED') {
    return false;
  }
  if (exam.resultPolicy === 'INSTANT') return true;
  if (exam.resultPolicy === 'AFTER_WINDOW') {
    return Date.now() >= new Date(exam.endsAt).getTime() || exam.resultsReleased;
  }
  return exam.resultsReleased;
}

router.get('/my/exams', requireAuth, requireRole('STUDENT'), (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const assignedIds = getStudentAssignedExamIds(userId, db);
  const now = Date.now();

  const items = db.exams
    .filter((e) => assignedIds.has(e.id) && e.status !== 'DRAFT')
    .map((exam) => {
      const attempts = db.attempts
        .filter((a) => a.examId === exam.id && a.userId === userId)
        .sort((a, b) => b.attemptNo - a.attemptNo);
      const activeAttempt = attempts.find((a) => a.status === 'ACTIVE' || a.status === 'PAUSED') || null;
      const latestCompleted = attempts.find(
        (a) => a.status === 'SUBMITTED' || a.status === 'AUTO_SUBMITTED' || a.status === 'TERMINATED'
      ) || null;
      const acc = db.accommodations.find((ac) => ac.examId === exam.id && ac.userId === userId) || null;

      const startsMs = new Date(exam.startsAt).getTime();
      const endsMs = new Date(exam.endsAt).getTime();
      let bucket: 'UPCOMING' | 'LIVE' | 'COMPLETED' = 'LIVE';
      if (exam.status === 'CLOSED' || now > endsMs || (attempts.length >= exam.maxAttempts && !activeAttempt)) {
        bucket = 'COMPLETED';
      } else if (now < startsMs) {
        bucket = 'UPCOMING';
      }

      const effectiveProctor = {
        ...exam.proctorConfig,
        requireWebcam: acc?.waiveWebcam ? false : exam.proctorConfig.requireWebcam,
        requireFullscreen: acc?.waiveFullscreen ? false : exam.proctorConfig.requireFullscreen,
        requireMicrophone: acc?.waiveMicrophone ? false : exam.proctorConfig.requireMicrophone,
      };

      const canViewResult = latestCompleted ? isResultVisibleToStudent(exam, latestCompleted) : false;

      return {
        id: exam.id,
        title: exam.title,
        subject: exam.subject,
        instructions: exam.instructions,
        requiresAccessCode: Boolean(exam.accessCode),
        startsAt: exam.startsAt,
        endsAt: exam.endsAt,
        durationMinutes: exam.durationMinutes,
        maxAttempts: exam.maxAttempts,
        attemptsUsed: attempts.length,
        passPercent: exam.passPercent,
        status: exam.status,
        bucket,
        proctorConfig: effectiveProctor,
        accommodation: acc,
        activeAttemptId: activeAttempt?.id ?? null,
        latestAttempt: latestCompleted
          ? {
              id: latestCompleted.id,
              status: latestCompleted.status,
              submittedAt: latestCompleted.submittedAt,
              receiptId: latestCompleted.receiptId,
              reviewStatus: latestCompleted.reviewStatus,
              resultsVisible: canViewResult,
              score: canViewResult ? latestCompleted.score : null,
              maxScore: latestCompleted.maxScore,
            }
          : null,
      };
    });

  res.json({ serverNow: new Date().toISOString(), exams: items });
});

router.get('/my/performance', requireAuth, requireRole('STUDENT'), (req: AuthRequest, res) => {
  res.json(computeStudentPerformance(req.user!.id));
});

router.post('/exams/:id/system-check', requireAuth, requireRole('STUDENT'), (req: AuthRequest, res) => {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  const key = `${req.user!.id}:${exam.id}`;
  const result = (req.body?.result && typeof req.body.result === 'object' ? req.body.result : {}) as Record<string, unknown>;
  const passed = Boolean(req.body?.passed);
  const stamp = { passed, result, checkedAt: new Date().toISOString() };
  systemCheckRegistry.set(key, stamp);
  res.json({ ok: true, ...stamp });
});

router.post('/exams/:id/start', requireAuth, requireRole('STUDENT'), (req: AuthRequest, res) => {
  const parsed = startAttemptSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Explicit consent is required to start.');
    return;
  }

  const db = getDb();
  const user = req.user!;
  const exam = db.exams.find((e) => e.id === req.params.id);
  if (!exam || exam.status !== 'PUBLISHED') {
    sendError(res, 404, 'EXAM_UNAVAILABLE', 'This examination is not currently available.');
    return;
  }

  const assignedIds = getStudentAssignedExamIds(user.id, db);
  if (!assignedIds.has(exam.id)) {
    sendError(res, 403, 'NOT_ASSIGNED', 'You are not assigned to this examination.');
    return;
  }

  const now = Date.now();
  if (now < new Date(exam.startsAt).getTime()) {
    sendError(res, 403, 'EXAM_NOT_STARTED', 'This exam window has not opened yet.');
    return;
  }
  if (now > new Date(exam.endsAt).getTime()) {
    sendError(res, 403, 'EXAM_WINDOW_CLOSED', 'The examination window has closed.');
    return;
  }

  // If student already has an ACTIVE or PAUSED attempt on this exam, resume it cleanly
  const existingActive = db.attempts.find(
    (a) => a.examId === exam.id && a.userId === user.id && (a.status === 'ACTIVE' || a.status === 'PAUSED')
  );
  if (existingActive) {
    const acc = db.accommodations.find((ac) => ac.examId === exam.id && ac.userId === user.id);
    const timer = computeAttemptTimer(
      {
        startedAt: existingActive.startedAt,
        durationMinutes: exam.durationMinutes,
        extraTimePercent: acc?.extraTimePercent ?? 0,
        pausedMs: existingActive.pausedMs,
        extraMs: existingActive.extraMs,
        pausedAt: existingActive.pausedAt,
        status: existingActive.status,
        examEndsAt: exam.endsAt,
      },
      now,
      db.settings.graceWindowSeconds
    );
    res.json({
      resumed: true,
      attemptId: existingActive.id,
      sessionToken: existingActive.activeSessionToken,
      serverNow: new Date(now).toISOString(),
      timer,
    });
    return;
  }

  // Enforce access code if set
  if (exam.accessCode && parsed.data.accessCode?.trim() !== exam.accessCode) {
    sendError(res, 403, 'INVALID_ACCESS_CODE', 'Invalid exam access code.');
    return;
  }

  const priorAttempts = db.attempts.filter((a) => a.examId === exam.id && a.userId === user.id);
  if (priorAttempts.length >= exam.maxAttempts) {
    sendError(res, 403, 'MAX_ATTEMPTS_REACHED', `You have used all ${exam.maxAttempts} allowed attempt(s) for this exam.`);
    return;
  }

  const attemptNo = priorAttempts.length + 1;
  const seed = `${exam.id}:${user.id}:att-${attemptNo}:${crypto.randomBytes(4).toString('hex')}`;
  const paper = generateFrozenPaper(exam, db.questions, seed);
  const acc = db.accommodations.find((ac) => ac.examId === exam.id && ac.userId === user.id);

  const startedAt = new Date(now).toISOString();
  const timer = computeAttemptTimer(
    {
      startedAt,
      durationMinutes: exam.durationMinutes,
      extraTimePercent: acc?.extraTimePercent ?? 0,
      pausedMs: 0,
      extraMs: 0,
      pausedAt: null,
      status: 'ACTIVE',
      examEndsAt: exam.endsAt,
    },
    now,
    db.settings.graceWindowSeconds
  );

  const checkStamp = systemCheckRegistry.get(`${user.id}:${exam.id}`);
  const sessionToken = crypto.randomBytes(16).toString('hex');

  const attempt: Attempt = {
    id: newId('att'),
    examId: exam.id,
    userId: user.id,
    attemptNo,
    seed,
    status: 'ACTIVE',
    startedAt,
    deadlineAt: timer.deadlineAt,
    submittedAt: null,
    pausedAt: null,
    pausedMs: 0,
    extraMs: 0,
    paperJson: paper,
    score: null,
    maxScore: paper.maxScore,
    riskScore: 0,
    violationCount: 0,
    reviewStatus: 'NONE',
    reviewComment: null,
    reviewedBy: null,
    reviewedAt: null,
    consentAt: startedAt,
    systemCheckResult: parsed.data.systemCheckResult ?? checkStamp?.result ?? null,
    receiptId: null,
    ip: req.clientIp || '127.0.0.1',
    userAgent: String(req.headers['user-agent'] || ''),
    activeSessionToken: sessionToken,
    currentQuestionNo: 1,
    lastHeartbeatAt: startedAt,
  };

  db.attempts.push(attempt);
  persistDb();

  recordAudit({
    actorId: user.id,
    actorName: user.name,
    actorRole: user.role,
    action: 'ATTEMPT_STARTED',
    entity: 'Attempt',
    entityId: attempt.id,
    after: { examId: exam.id, attemptNo, consentAt: startedAt },
    ip: req.clientIp,
  });

  broadcastAttemptUpdate(attempt.id);

  res.status(201).json({
    resumed: false,
    attemptId: attempt.id,
    sessionToken,
    serverNow: startedAt,
    timer,
  });
});

router.get('/attempts/:id', requireAuth, (req: AuthRequest, res) => {
  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === req.params.id);
  if (!attempt) {
    sendError(res, 404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');
    return;
  }

  // Strict ownership check: students may ONLY access their own attempt
  if (req.user!.role === 'STUDENT' && attempt.userId !== req.user!.id) {
    sendError(res, 403, 'FORBIDDEN', 'You do not have permission to access this attempt.');
    return;
  }

  const exam = db.exams.find((e) => e.id === attempt.examId);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Associated exam not found.');
    return;
  }

  const acc = db.accommodations.find((ac) => ac.examId === exam.id && ac.userId === attempt.userId) || null;
  const now = Date.now();
  const timer = computeAttemptTimer(
    {
      startedAt: attempt.startedAt,
      durationMinutes: exam.durationMinutes,
      extraTimePercent: acc?.extraTimePercent ?? 0,
      pausedMs: attempt.pausedMs,
      extraMs: attempt.extraMs,
      pausedAt: attempt.pausedAt,
      status: attempt.status,
      examEndsAt: exam.endsAt,
    },
    now,
    db.settings.graceWindowSeconds
  );

  // Auto-submit immediately if past deadline + grace window
  if (attempt.status === 'ACTIVE' && timer.isExpired && !timer.isWithinGraceWindow) {
    finalizeAttempt(attempt.id, 'AUTO_SUBMITTED', { id: null, name: 'ExamGuard Timer', role: 'SYSTEM' });
  }

  // Detect IP change signal during active attempt
  if (req.user!.role === 'STUDENT' && attempt.status === 'ACTIVE' && req.clientIp && attempt.ip && req.clientIp !== attempt.ip) {
    attempt.ip = req.clientIp;
    db.proctorEvents.push({
      id: newId('pev'),
      attemptId: attempt.id,
      type: 'IP_CHANGE',
      severity: 'HIGH',
      confidence: 1,
      metadata: { newIp: req.clientIp },
      questionNo: attempt.currentQuestionNo,
      snapshotId: null,
      createdAt: new Date().toISOString(),
    });
    persistDb();
  }

  const savedAnswers = db.answers
    .filter((a) => a.attemptId === attempt.id)
    .map((a) => ({
      questionId: a.questionId,
      response: a.response,
      markedForReview: a.markedForReview,
      visited: a.visited,
      timeSpentMs: a.timeSpentMs,
    }));

  const effectiveProctor = {
    ...exam.proctorConfig,
    requireWebcam: acc?.waiveWebcam ? false : exam.proctorConfig.requireWebcam,
    requireFullscreen: acc?.waiveFullscreen ? false : exam.proctorConfig.requireFullscreen,
    requireMicrophone: acc?.waiveMicrophone ? false : exam.proctorConfig.requireMicrophone,
  };

  // NOTE: paperJson contains NO correctAnswer and NO explanation fields!
  res.json({
    serverNow: new Date(now).toISOString(),
    attempt: {
      id: attempt.id,
      examId: attempt.examId,
      attemptNo: attempt.attemptNo,
      status: attempt.status,
      startedAt: attempt.startedAt,
      deadlineAt: timer.deadlineAt,
      submittedAt: attempt.submittedAt,
      pausedAt: attempt.pausedAt,
      violationCount: attempt.violationCount,
      riskScore: attempt.riskScore,
      receiptId: attempt.receiptId,
      currentQuestionNo: attempt.currentQuestionNo,
      sessionToken: attempt.activeSessionToken,
    },
    exam: {
      id: exam.id,
      title: exam.title,
      subject: exam.subject,
      instructions: exam.instructions,
      durationMinutes: exam.durationMinutes,
      proctorConfig: effectiveProctor,
    },
    accommodation: acc,
    timer,
    paper: attempt.paperJson,
    answers: savedAnswers,
  });
});

router.put('/attempts/:id/answers/:questionId', requireAuth, requireRole('STUDENT'), (req: AuthRequest, res) => {
  const parsed = saveAnswerSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid answer payload.');
    return;
  }

  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === req.params.id);
  if (!attempt || attempt.userId !== req.user!.id) {
    sendError(res, 403, 'FORBIDDEN', 'You do not have permission to update this attempt.');
    return;
  }
  if (attempt.status !== 'ACTIVE') {
    sendError(res, 409, 'ATTEMPT_NOT_ACTIVE', `Cannot save answers while attempt is ${attempt.status}.`);
    return;
  }

  const exam = db.exams.find((e) => e.id === attempt.examId);
  const acc = db.accommodations.find((ac) => ac.examId === attempt.examId && ac.userId === attempt.userId);
  const timer = computeAttemptTimer(
    {
      startedAt: attempt.startedAt,
      durationMinutes: exam?.durationMinutes ?? 60,
      extraTimePercent: acc?.extraTimePercent ?? 0,
      pausedMs: attempt.pausedMs,
      extraMs: attempt.extraMs,
      pausedAt: attempt.pausedAt,
      status: attempt.status,
      examEndsAt: exam?.endsAt,
    },
    Date.now(),
    db.settings.graceWindowSeconds
  );

  if (!timer.isWithinGraceWindow) {
    finalizeAttempt(attempt.id, 'AUTO_SUBMITTED', { id: null, name: 'ExamGuard Deadline Guard', role: 'SYSTEM' });
    sendError(res, 409, 'DEADLINE_EXCEEDED', 'Answer rejected because the server deadline and grace window have expired.');
    return;
  }

  const inPaper = attempt.paperJson.questions.some((q) => q.questionId === req.params.questionId);
  if (!inPaper) {
    sendError(res, 400, 'QUESTION_NOT_IN_PAPER', 'Question does not belong to this attempt paper.');
    return;
  }

  let answer = db.answers.find((a) => a.attemptId === attempt.id && a.questionId === req.params.questionId);
  if (!answer) {
    answer = {
      id: newId('ans'),
      attemptId: attempt.id,
      questionId: req.params.questionId,
      response: parsed.data.response,
      markedForReview: parsed.data.markedForReview ?? false,
      visited: true,
      timeSpentMs: parsed.data.timeSpentDeltaMs ?? 0,
      awardedMarks: null,
      autoGraded: false,
      graderId: null,
      feedback: null,
      gradedAt: null,
      gradeHistory: [],
    };
    db.answers.push(answer);
  } else {
    answer.response = parsed.data.response;
    if (typeof parsed.data.markedForReview === 'boolean') {
      answer.markedForReview = parsed.data.markedForReview;
    }
    answer.visited = true;
    if (parsed.data.timeSpentDeltaMs) {
      answer.timeSpentMs += parsed.data.timeSpentDeltaMs;
    }
  }

  if (parsed.data.currentQuestionNo) {
    attempt.currentQuestionNo = parsed.data.currentQuestionNo;
  }
  attempt.lastHeartbeatAt = new Date().toISOString();
  persistDb();

  res.json({
    ok: true,
    savedAt: attempt.lastHeartbeatAt,
    remainingMs: timer.remainingMs,
  });
});

router.post('/attempts/:id/submit', requireAuth, requireRole('STUDENT'), (req: AuthRequest, res) => {
  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === req.params.id);
  if (!attempt || attempt.userId !== req.user!.id) {
    sendError(res, 403, 'FORBIDDEN', 'You do not have permission to submit this attempt.');
    return;
  }

  const finalized = finalizeAttempt(attempt.id, 'SUBMITTED', {
    id: req.user!.id,
    name: req.user!.name,
    role: req.user!.role,
    ip: req.clientIp,
  });

  if (!finalized) {
    sendError(res, 404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');
    return;
  }

  getIO()?.to('proctor:all').to(`proctor:exam:${finalized.examId}`).emit('live:attempt-ended', {
    attemptId: finalized.id,
    status: finalized.status,
  });

  res.json({
    ok: true,
    attemptId: finalized.id,
    status: finalized.status,
    submittedAt: finalized.submittedAt,
    receiptId: finalized.receiptId,
  });
});

router.get('/attempts/:id/result', requireAuth, (req: AuthRequest, res) => {
  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === req.params.id);
  if (!attempt) {
    sendError(res, 404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');
    return;
  }
  if (req.user!.role === 'STUDENT' && attempt.userId !== req.user!.id) {
    sendError(res, 403, 'FORBIDDEN', 'You cannot view another student’s result.');
    return;
  }

  const exam = db.exams.find((e) => e.id === attempt.examId);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }

  const isStaff = req.user!.role !== 'STUDENT';
  const released = isStaff || isResultVisibleToStudent(exam, attempt);

  if (!released) {
    res.json({
      released: false,
      receiptId: attempt.receiptId,
      status: attempt.status,
      submittedAt: attempt.submittedAt,
      examTitle: exam.title,
      resultPolicy: exam.resultPolicy,
      message: 'Your submission has been recorded. Results will appear once released per the exam policy.',
    });
    return;
  }

  const underReview = !isStaff && (attempt.reviewStatus === 'SUSPICIOUS' || (attempt.riskScore >= 55 && attempt.reviewStatus === 'NONE'));
  const qById = new Map(db.questions.map((q) => [q.id, q]));
  const attemptAnswers = db.answers.filter((a) => a.attemptId === attempt.id);
  const pendingManualCount = attemptAnswers.filter((a) => a.awardedMarks === null).length;

  const sections = attempt.paperJson.sections.map((sec) => {
    const qs = attempt.paperJson.questions.filter((q) => q.sectionId === sec.sectionId);
    const maxMarks = qs.reduce((s, q) => s + q.marks, 0);
    const earned = qs.reduce((s, q) => {
      const a = attemptAnswers.find((ans) => ans.questionId === q.questionId);
      return s + (a?.awardedMarks ?? 0);
    }, 0);
    return {
      sectionId: sec.sectionId,
      title: sec.title,
      earnedMarks: Math.round(earned * 100) / 100,
      maxMarks,
      questionCount: qs.length,
    };
  });

  const canShowAnswers = isStaff || (exam.showAnswersAfterResult && !underReview);
  const canShowExplanations = isStaff || (exam.showExplanationsAfterResult && !underReview);

  const questions = attempt.paperJson.questions.map((fq) => {
    const canonical = qById.get(fq.questionId);
    const ans = attemptAnswers.find((a) => a.questionId === fq.questionId);
    const reEval = db.reEvaluations.find((r) => r.answerId === ans?.id);
    return {
      questionNo: fq.questionNo,
      questionId: fq.questionId,
      answerId: ans?.id ?? null,
      type: fq.type,
      text: fq.text,
      options: fq.options,
      marks: fq.marks,
      negativeMarks: fq.negativeMarks,
      response: ans?.response ?? null,
      awardedMarks: underReview ? null : ans?.awardedMarks ?? null,
      feedback: underReview ? null : ans?.feedback ?? null,
      correctAnswer: canShowAnswers ? canonical?.correctAnswer ?? null : null,
      explanation: canShowExplanations ? canonical?.explanation ?? null : null,
      reEvaluation: reEval ?? null,
    };
  });

  const pct = attempt.maxScore > 0 && attempt.score !== null ? Math.round((attempt.score / attempt.maxScore) * 10000) / 100 : 0;

  res.json({
    released: true,
    underReview,
    attemptId: attempt.id,
    examId: exam.id,
    examTitle: exam.title,
    status: attempt.status,
    submittedAt: attempt.submittedAt,
    receiptId: attempt.receiptId,
    score: underReview ? null : attempt.score,
    maxScore: attempt.maxScore,
    percent: underReview ? null : pct,
    passPercent: exam.passPercent,
    passed: underReview ? null : pct >= exam.passPercent && attempt.reviewStatus !== 'INVALIDATED',
    reviewStatus: attempt.reviewStatus,
    reviewComment: isStaff ? attempt.reviewComment : attempt.reviewStatus === 'INVALIDATED' ? attempt.reviewComment : null,
    pendingManualCount,
    sections,
    questions,
  });
});

router.get('/attempts/:id/report.pdf', requireAuth, (req: AuthRequest, res) => {
  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === req.params.id);
  if (!attempt) {
    sendError(res, 404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');
    return;
  }
  if (req.user!.role === 'STUDENT' && attempt.userId !== req.user!.id) {
    sendError(res, 403, 'FORBIDDEN', 'Cannot download another student’s report.');
    return;
  }
  const exam = db.exams.find((e) => e.id === attempt.examId);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  if (req.user!.role === 'STUDENT' && !isResultVisibleToStudent(exam, attempt)) {
    sendError(res, 403, 'RESULTS_NOT_RELEASED', 'Results are not yet released for this exam.');
    return;
  }

  streamAttemptReportPdf(attempt.id, res, req.user!.role !== 'STUDENT' || exam.showAnswersAfterResult);
});

export default router;
