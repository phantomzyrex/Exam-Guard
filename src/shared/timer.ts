import type { AttemptStatus } from './types';

export interface TimerInput {
  startedAt: string;
  durationMinutes: number;
  extraTimePercent?: number;
  pausedMs: number;
  extraMs: number;
  pausedAt: string | null;
  status: AttemptStatus;
  examEndsAt?: string;
}

export interface ComputedTimer {
  deadlineAt: string;
  remainingMs: number;
  isExpired: boolean;
  isWithinGraceWindow: boolean;
  effectiveDurationMs: number;
}

/**
 * Server-authoritative timer calculation.
 * Computes the effective deadline and exact remaining milliseconds at `nowMs`.
 * Accounts for accommodations (extraTimePercent), proctor extensions (extraMs),
 * accumulated paused durations (pausedMs), and an active pause (pausedAt).
 */
export function computeAttemptTimer(
  input: TimerInput,
  nowMs: number = Date.now(),
  graceWindowSeconds: number = 15
): ComputedTimer {
  const startMs = new Date(input.startedAt).getTime();
  const extraPercent = Math.max(0, input.extraTimePercent ?? 0);
  const baseDurationMs = Math.round(input.durationMinutes * 60_000 * (1 + extraPercent / 100));

  const activePauseDelta =
    input.status === 'PAUSED' && input.pausedAt
      ? Math.max(0, nowMs - new Date(input.pausedAt).getTime())
      : 0;

  const totalPausedMs = Math.max(0, input.pausedMs) + activePauseDelta;
  const totalExtraMs = Math.max(0, input.extraMs);

  let deadlineMs = startMs + baseDurationMs + totalPausedMs + totalExtraMs;

  // Hard cap at exam window close unless proctor explicitly added extraMs beyond it
  if (input.examEndsAt && totalExtraMs === 0 && extraPercent === 0) {
    const windowEndMs = new Date(input.examEndsAt).getTime();
    if (!Number.isNaN(windowEndMs) && windowEndMs < deadlineMs) {
      deadlineMs = windowEndMs;
    }
  }

  const remainingMs =
    input.status === 'ACTIVE' || input.status === 'PAUSED'
      ? Math.max(0, deadlineMs - nowMs)
      : 0;

  const graceMs = Math.max(0, graceWindowSeconds) * 1000;
  const isExpired = nowMs > deadlineMs && input.status === 'ACTIVE';
  const isWithinGraceWindow = nowMs <= deadlineMs + graceMs;

  return {
    deadlineAt: new Date(deadlineMs).toISOString(),
    remainingMs,
    isExpired,
    isWithinGraceWindow,
    effectiveDurationMs: baseDurationMs + totalExtraMs,
  };
}
