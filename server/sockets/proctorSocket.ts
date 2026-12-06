import { Server as SocketIOServer, type Socket } from 'socket.io';
import type { Server as HttpServer } from 'http';
import { verifyAccessToken } from '../utils/auth.ts';
import { getDb, newId, persistDb, recordAudit } from '../db/store.ts';
import { computeAttemptTimer } from '../../src/shared/timer.ts';
import { calculateRiskScore } from '../../src/shared/risk.ts';
import { PROCTOR_EVENT_WEIGHTS } from '../../src/shared/constants.ts';
import { finalizeAttempt } from '../services/attemptLifecycle.ts';
import type { ProctorActionType, ProctorEvent, ProctorEventType, User } from '../../src/shared/types.ts';

let ioInstance: SocketIOServer | null = null;

interface AuthedSocket extends Socket {
  user?: User;
}

export function getIO(): SocketIOServer | null {
  return ioInstance;
}

export function broadcastAttemptUpdate(attemptId: string): void {
  if (!ioInstance) return;
  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === attemptId);
  if (!attempt) return;
  const exam = db.exams.find((e) => e.id === attempt.examId);
  const student = db.users.find((u) => u.id === attempt.userId);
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
  const latestSnap = db.snapshots
    .filter((s) => s.attemptId === attempt.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];

  const payload = {
    attemptId: attempt.id,
    examId: attempt.examId,
    examTitle: exam?.title ?? '',
    studentId: attempt.userId,
    studentName: student?.name ?? 'Unknown',
    status: attempt.status,
    currentQuestionNo: attempt.currentQuestionNo,
    totalQuestions: attempt.paperJson.questions.length,
    remainingMs: timer.remainingMs,
    violationCount: attempt.violationCount,
    maxViolations: exam?.proctorConfig.maxViolations ?? 5,
    riskScore: attempt.riskScore,
    lastHeartbeatAt: attempt.lastHeartbeatAt,
    latestSnapshotUrl: latestSnap?.url ?? null,
    latestSnapshotFlagged: latestSnap?.flagged ?? false,
  };

  ioInstance.to(`proctor:all`).to(`proctor:exam:${attempt.examId}`).emit('live:attempt-update', payload);
}

export function executeProctorAction(params: {
  attemptId: string;
  proctor: User;
  action: ProctorActionType;
  message?: string;
  extraMinutes?: number;
  reason?: string;
  ip?: string;
}) {
  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === params.attemptId);
  if (!attempt) return null;

  const exam = db.exams.find((e) => e.id === attempt.examId);
  const nowIso = new Date().toISOString();

  const actionRecord = {
    id: newId('pact'),
    attemptId: attempt.id,
    proctorId: params.proctor.id,
    proctorName: params.proctor.name,
    action: params.action,
    payload: {
      message: params.message,
      extraMinutes: params.extraMinutes,
      reason: params.reason,
    },
    createdAt: nowIso,
  };
  db.proctorActions.push(actionRecord);

  const studentRoom = `attempt:${attempt.id}`;

  switch (params.action) {
    case 'WARN': {
      ioInstance?.to(studentRoom).emit('attempt:warning', {
        source: 'PROCTOR',
        proctorName: params.proctor.name,
        message: params.message || 'Proctor warning: Please adhere strictly to examination guidelines.',
        violationCount: attempt.violationCount,
        maxViolations: exam?.proctorConfig.maxViolations ?? 5,
        timestamp: nowIso,
      });
      break;
    }
    case 'PAUSE': {
      if (attempt.status === 'ACTIVE') {
        attempt.status = 'PAUSED';
        attempt.pausedAt = nowIso;
        ioInstance?.to(studentRoom).emit('attempt:paused', {
          reason: params.message || params.reason || 'Your exam has been paused by the proctor.',
          pausedAt: nowIso,
        });
      }
      break;
    }
    case 'RESUME': {
      if (attempt.status === 'PAUSED') {
        if (attempt.pausedAt) {
          attempt.pausedMs += Math.max(0, Date.now() - new Date(attempt.pausedAt).getTime());
        }
        attempt.pausedAt = null;
        attempt.status = 'ACTIVE';
        const acc = db.accommodations.find((ac) => ac.examId === attempt.examId && ac.userId === attempt.userId);
        const timer = computeAttemptTimer(
          {
            startedAt: attempt.startedAt,
            durationMinutes: exam?.durationMinutes ?? 60,
            extraTimePercent: acc?.extraTimePercent ?? 0,
            pausedMs: attempt.pausedMs,
            extraMs: attempt.extraMs,
            pausedAt: null,
            status: 'ACTIVE',
          },
          Date.now(),
          db.settings.graceWindowSeconds
        );
        attempt.deadlineAt = timer.deadlineAt;
        ioInstance?.to(studentRoom).emit('attempt:resumed', {
          deadlineAt: timer.deadlineAt,
          remainingMs: timer.remainingMs,
        });
      }
      break;
    }
    case 'EXTEND_TIME': {
      const mins = Math.max(1, params.extraMinutes ?? 5);
      attempt.extraMs += mins * 60_000;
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
        },
        Date.now(),
        db.settings.graceWindowSeconds
      );
      attempt.deadlineAt = timer.deadlineAt;
      ioInstance?.to(studentRoom).emit('attempt:time-extended', {
        extraMinutes: mins,
        deadlineAt: timer.deadlineAt,
        remainingMs: timer.remainingMs,
        message: params.message || `Proctor granted ${mins} additional minutes.`,
      });
      break;
    }
    case 'FLAG': {
      attempt.reviewStatus = 'SUSPICIOUS';
      attempt.reviewComment = params.reason || params.message || 'Flagged by proctor during live session.';
      break;
    }
    case 'SNAPSHOT_BURST': {
      ioInstance?.to(studentRoom).emit('attempt:snapshot-burst', {
        durationSec: 10,
        intervalSec: 2,
        proctorName: params.proctor.name,
        notice: 'Proctor requested a 10-second verification snapshot sequence.',
      });
      db.proctorEvents.push({
        id: newId('pev'),
        attemptId: attempt.id,
        type: 'SNAPSHOT_BURST_REQUESTED',
        severity: 'INFO',
        confidence: 1,
        metadata: { proctorId: params.proctor.id },
        questionNo: attempt.currentQuestionNo,
        snapshotId: null,
        createdAt: nowIso,
      });
      break;
    }
    case 'TERMINATE': {
      finalizeAttempt(attempt.id, 'TERMINATED', {
        id: params.proctor.id,
        name: params.proctor.name,
        role: params.proctor.role,
        ip: params.ip,
      });
      ioInstance?.to(studentRoom).emit('attempt:terminated', {
        reason: params.message || params.reason || 'Your examination session was terminated by a proctor.',
        receiptId: attempt.receiptId,
      });
      ioInstance?.to('proctor:all').to(`proctor:exam:${attempt.examId}`).emit('live:attempt-ended', {
        attemptId: attempt.id,
        status: 'TERMINATED',
      });
      break;
    }
  }

  persistDb();
  recordAudit({
    actorId: params.proctor.id,
    actorName: params.proctor.name,
    actorRole: params.proctor.role,
    action: `PROCTOR_${params.action}`,
    entity: 'Attempt',
    entityId: attempt.id,
    after: actionRecord.payload,
    ip: params.ip,
  });

  broadcastAttemptUpdate(attempt.id);
  return { attempt, actionRecord };
}

export function attachProctorSocket(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: true,
      credentials: true,
    },
    path: '/socket.io',
  });

  ioInstance = io;

  // Authenticate every socket handshake with JWT
  io.use((socket: AuthedSocket, next) => {
    const token =
      (socket.handshake.auth?.token as string | undefined) ||
      (socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '') as string | undefined);
    if (!token) {
      next(new Error('Authentication required'));
      return;
    }
    try {
      const payload = verifyAccessToken(token);
      const db = getDb();
      const user = db.users.find((u) => u.id === payload.sub && u.isActive);
      if (!user) {
        next(new Error('Account not found or inactive'));
        return;
      }
      socket.user = user;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket: AuthedSocket) => {
    const user = socket.user!;

    // Student joins their own ACTIVE or PAUSED attempt room
    socket.on('attempt:join', (data: { attemptId: string }) => {
      const db = getDb();
      const attempt = db.attempts.find((a) => a.id === data?.attemptId);
      if (!attempt || attempt.userId !== user.id) {
        socket.emit('error', { code: 'FORBIDDEN', message: 'Cannot join this attempt.' });
        return;
      }
      if (attempt.status !== 'ACTIVE' && attempt.status !== 'PAUSED') {
        socket.emit('error', { code: 'NOT_ACTIVE', message: 'Attempt is no longer active.' });
        return;
      }
      socket.join(`attempt:${attempt.id}`);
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
      socket.emit('attempt:timer-sync', {
        serverNow: new Date().toISOString(),
        deadlineAt: timer.deadlineAt,
        remainingMs: timer.remainingMs,
        status: attempt.status,
      });
    });

    // Heartbeat every 5s carrying question number & focus/fullscreen status
    socket.on('attempt:heartbeat', (data: { attemptId: string; currentQuestionNo?: number; focused?: boolean; fullscreen?: boolean }) => {
      const db = getDb();
      const attempt = db.attempts.find((a) => a.id === data?.attemptId && a.userId === user.id);
      if (!attempt || (attempt.status !== 'ACTIVE' && attempt.status !== 'PAUSED')) return;

      const prevGapMs = Date.now() - new Date(attempt.lastHeartbeatAt).getTime();
      attempt.lastHeartbeatAt = new Date().toISOString();
      if (typeof data.currentQuestionNo === 'number' && data.currentQuestionNo >= 1) {
        attempt.currentQuestionNo = data.currentQuestionNo;
      }

      if (prevGapMs > 30_000 && attempt.status === 'ACTIVE') {
        db.proctorEvents.push({
          id: newId('pev'),
          attemptId: attempt.id,
          type: 'HEARTBEAT_GAP',
          severity: 'MEDIUM',
          confidence: 1,
          metadata: { gapSeconds: Math.round(prevGapMs / 1000) },
          questionNo: attempt.currentQuestionNo,
          snapshotId: null,
          createdAt: new Date().toISOString(),
        });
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

      if (timer.isExpired && !timer.isWithinGraceWindow) {
        finalizeAttempt(attempt.id, 'AUTO_SUBMITTED', { id: null, name: 'ExamGuard Timer', role: 'SYSTEM' });
        socket.emit('attempt:auto-submitted', { reason: 'TIME_EXPIRED', receiptId: attempt.receiptId });
        io.to('proctor:all').to(`proctor:exam:${attempt.examId}`).emit('live:attempt-ended', {
          attemptId: attempt.id,
          status: 'AUTO_SUBMITTED',
        });
        return;
      }

      socket.emit('attempt:timer-sync', {
        serverNow: new Date().toISOString(),
        deadlineAt: timer.deadlineAt,
        remainingMs: timer.remainingMs,
        status: attempt.status,
      });
      broadcastAttemptUpdate(attempt.id);
    });

    // Real-time proctor event from student client
    socket.on(
      'proctor:event',
      (data: { attemptId: string; type: ProctorEventType; confidence?: number; questionNo?: number; metadata?: Record<string, unknown> }) => {
        const db = getDb();
        const attempt = db.attempts.find((a) => a.id === data?.attemptId && a.userId === user.id);
        if (!attempt || attempt.status !== 'ACTIVE') return;

        const spec = PROCTOR_EVENT_WEIGHTS[data.type];
        if (!spec) return;

        const event: ProctorEvent = {
          id: newId('pev'),
          attemptId: attempt.id,
          type: data.type,
          severity: spec.severity,
          confidence: Math.max(0.25, Math.min(1, data.confidence ?? 1)),
          metadata: data.metadata ?? {},
          questionNo: data.questionNo ?? attempt.currentQuestionNo,
          snapshotId: null,
          createdAt: new Date().toISOString(),
        };
        db.proctorEvents.push(event);

        const allEvents = db.proctorEvents.filter((e) => e.attemptId === attempt.id);
        const risk = calculateRiskScore(allEvents);
        attempt.riskScore = risk.score;
        attempt.violationCount = risk.violationCount;
        persistDb();

        const exam = db.exams.find((e) => e.id === attempt.examId);
        const maxViolations = exam?.proctorConfig.maxViolations ?? 5;

        io.to('proctor:all').to(`proctor:exam:${attempt.examId}`).emit('live:event', {
          attemptId: attempt.id,
          examId: attempt.examId,
          studentName: user.name,
          event,
          riskScore: attempt.riskScore,
          violationCount: attempt.violationCount,
        });
        broadcastAttemptUpdate(attempt.id);

        if (spec.countsAsViolation && attempt.violationCount >= maxViolations) {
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
          socket.emit('attempt:auto-submitted', {
            reason: 'MAX_VIOLATIONS',
            message: `Maximum violation limit (${maxViolations}) reached. Your exam has been automatically submitted and flagged for review.`,
            receiptId: attempt.receiptId,
          });
          io.to('proctor:all').to(`proctor:exam:${attempt.examId}`).emit('live:attempt-ended', {
            attemptId: attempt.id,
            status: 'AUTO_SUBMITTED',
          });
        }
      }
    );

    // Proctor subscribes to live dashboard updates
    socket.on('proctor:subscribe', (data: { examId?: string } = {}) => {
      if (user.role !== 'PROCTOR' && user.role !== 'TEACHER' && user.role !== 'ADMIN') {
        socket.emit('error', { code: 'FORBIDDEN', message: 'Proctor privileges required.' });
        return;
      }
      if (data.examId) {
        socket.join(`proctor:exam:${data.examId}`);
      } else {
        socket.join('proctor:all');
      }
    });

    // Proctor sends a live action over socket
    socket.on(
      'proctor:action',
      (data: { attemptId: string; action: ProctorActionType; message?: string; extraMinutes?: number; reason?: string }) => {
        if (user.role !== 'PROCTOR' && user.role !== 'TEACHER' && user.role !== 'ADMIN') {
          socket.emit('error', { code: 'FORBIDDEN', message: 'Proctor privileges required.' });
          return;
        }
        executeProctorAction({
          attemptId: data.attemptId,
          proctor: user,
          action: data.action,
          message: data.message,
          extraMinutes: data.extraMinutes,
          reason: data.reason,
        });
      }
    );
  });

  return io;
}
