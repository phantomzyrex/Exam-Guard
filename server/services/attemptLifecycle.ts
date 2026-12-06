import crypto from 'crypto';
import type { Attempt, AttemptStatus } from '../../src/shared/types.ts';
import { gradeQuestionResponse } from '../../src/shared/grading.ts';
import { calculateRiskScore } from '../../src/shared/risk.ts';
import { getDb, newId, persistDb, recordAudit } from '../db/store.ts';

/**
 * Finalizes an attempt (SUBMITTED, AUTO_SUBMITTED, or TERMINATED), runs deterministic auto-grading
 * for all objective questions, preserves manual grading queue for essays, updates risk score,
 * and issues a verifiable receipt ID.
 */
export function finalizeAttempt(
  attemptId: string,
  targetStatus: Extract<AttemptStatus, 'SUBMITTED' | 'AUTO_SUBMITTED' | 'TERMINATED'>,
  actor: { id: string | null; name: string; role: 'ADMIN' | 'TEACHER' | 'PROCTOR' | 'STUDENT' | 'SYSTEM'; ip?: string }
): Attempt | null {
  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === attemptId);
  if (!attempt) return null;

  if (attempt.status === 'SUBMITTED' || attempt.status === 'AUTO_SUBMITTED' || attempt.status === 'TERMINATED') {
    return attempt;
  }

  const nowIso = new Date().toISOString();
  if (attempt.status === 'PAUSED' && attempt.pausedAt) {
    attempt.pausedMs += Math.max(0, Date.now() - new Date(attempt.pausedAt).getTime());
    attempt.pausedAt = null;
  }

  attempt.status = targetStatus;
  attempt.submittedAt = nowIso;
  attempt.receiptId =
    attempt.receiptId || `EG-${crypto.createHash('sha256').update(`${attempt.id}:${nowIso}`).digest('hex').slice(0, 8).toUpperCase()}`;

  const qById = new Map(db.questions.map((q) => [q.id, q]));
  let totalScore = 0;

  for (const fq of attempt.paperJson.questions) {
    const canonical = qById.get(fq.questionId);
    if (!canonical) continue;

    let answer = db.answers.find((a) => a.attemptId === attempt.id && a.questionId === fq.questionId);
    if (!answer) {
      answer = {
        id: newId('ans'),
        attemptId: attempt.id,
        questionId: fq.questionId,
        response: null,
        markedForReview: false,
        visited: false,
        timeSpentMs: 0,
        awardedMarks: null,
        autoGraded: false,
        graderId: null,
        feedback: null,
        gradedAt: null,
        gradeHistory: [],
      };
      db.answers.push(answer);
    }

    const grade = gradeQuestionResponse(canonical, answer.response, fq.marks);
    if (grade.autoGraded) {
      answer.awardedMarks = grade.awardedMarks;
      answer.autoGraded = true;
      answer.feedback = grade.feedback;
      answer.gradedAt = nowIso;
      if (grade.awardedMarks !== null) {
        totalScore += grade.awardedMarks;
      }
    } else if (answer.awardedMarks !== null) {
      totalScore += answer.awardedMarks;
    }
  }

  const events = db.proctorEvents.filter((e) => e.attemptId === attempt.id);
  const risk = calculateRiskScore(events);
  attempt.riskScore = risk.score;
  attempt.violationCount = risk.violationCount;
  attempt.score = Math.round(totalScore * 100) / 100;

  if (targetStatus === 'AUTO_SUBMITTED' || targetStatus === 'TERMINATED') {
    if (attempt.reviewStatus === 'NONE') {
      attempt.reviewStatus = 'SUSPICIOUS';
      attempt.reviewComment =
        targetStatus === 'TERMINATED'
          ? 'Attempt terminated by proctor during live monitoring.'
          : 'Auto-submitted due to timer expiration or maximum violation threshold.';
    }
  }

  persistDb();

  recordAudit({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: `ATTEMPT_${targetStatus}`,
    entity: 'Attempt',
    entityId: attempt.id,
    after: {
      status: attempt.status,
      score: attempt.score,
      maxScore: attempt.maxScore,
      riskScore: attempt.riskScore,
      receiptId: attempt.receiptId,
    },
    ip: actor.ip,
  });

  return attempt;
}

export function recalculateAttemptScore(attemptId: string): number {
  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === attemptId);
  if (!attempt) return 0;
  const attemptAnswers = db.answers.filter((a) => a.attemptId === attemptId);
  const sum = attemptAnswers.reduce((acc, a) => acc + (a.awardedMarks ?? 0), 0);
  attempt.score = Math.round(sum * 100) / 100;
  persistDb();
  return attempt.score;
}
