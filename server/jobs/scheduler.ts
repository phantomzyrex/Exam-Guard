import cron from 'node-cron';
import { getDb, persistDb, recordAudit } from '../db/store.ts';
import { computeAttemptTimer } from '../../src/shared/timer.ts';
import { finalizeAttempt } from '../services/attemptLifecycle.ts';
import { deleteMediaFile } from '../utils/storage.ts';
import { getIO } from '../sockets/proctorSocket.ts';

export function runAutoSubmitExpiredAttempts(): number {
  const db = getDb();
  const now = Date.now();
  let submittedCount = 0;

  for (const attempt of db.attempts) {
    if (attempt.status !== 'ACTIVE') continue;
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
      now,
      db.settings.graceWindowSeconds
    );

    if (timer.isExpired && !timer.isWithinGraceWindow) {
      finalizeAttempt(attempt.id, 'AUTO_SUBMITTED', {
        id: null,
        name: 'Scheduled Auto-Submit Worker',
        role: 'SYSTEM',
      });
      submittedCount++;
      const io = getIO();
      io?.to(`attempt:${attempt.id}`).emit('attempt:auto-submitted', {
        reason: 'TIME_EXPIRED',
        receiptId: attempt.receiptId,
      });
      io?.to('proctor:all').to(`proctor:exam:${attempt.examId}`).emit('live:attempt-ended', {
        attemptId: attempt.id,
        status: 'AUTO_SUBMITTED',
      });
    }
  }

  return submittedCount;
}

export function runRetentionCleanup(overrideDays?: number): { deletedSnapshots: number; deletedEvents: number } {
  const db = getDb();
  const days = overrideDays ?? db.settings.retentionDays;
  const cutoffMs = Date.now() - days * 86400_000;

  const expiredSnaps = db.snapshots.filter((s) => new Date(s.createdAt).getTime() < cutoffMs);
  for (const snap of expiredSnaps) {
    if (snap.objectKey && !snap.url.startsWith('/src/assets/')) {
      deleteMediaFile(snap.objectKey);
    }
  }
  const expiredSnapIds = new Set(expiredSnaps.map((s) => s.id));
  db.snapshots = db.snapshots.filter((s) => !expiredSnapIds.has(s.id));

  const beforeEvents = db.proctorEvents.length;
  db.proctorEvents = db.proctorEvents.filter((e) => new Date(e.createdAt).getTime() >= cutoffMs);
  const deletedEvents = beforeEvents - db.proctorEvents.length;

  if (expiredSnaps.length > 0 || deletedEvents > 0) {
    persistDb();
    recordAudit({
      actorId: null,
      actorName: 'Data Retention Worker',
      actorRole: 'SYSTEM',
      action: 'RETENTION_CLEANUP',
      entity: 'Media',
      entityId: `retention-${days}d`,
      after: { deletedSnapshots: expiredSnaps.length, deletedEvents, retentionDays: days },
    });
  }

  return { deletedSnapshots: expiredSnaps.length, deletedEvents };
}

export function startScheduledJobs() {
  // Every minute: auto-submit any active attempts whose server deadline + grace window has passed
  const timerJob = cron.schedule('* * * * *', () => {
    runAutoSubmitExpiredAttempts();
  });

  // Daily at 02:30: delete snapshots & proctor events older than retentionDays
  const retentionJob = cron.schedule('30 2 * * *', () => {
    runRetentionCleanup();
  });

  return () => {
    timerJob.stop();
    retentionJob.stop();
  };
}
