import type { EventSeverity, ProctorConfig, ProctorEventType, QuestionType, StrictnessPreset } from './types';

export const PROCTOR_EVENT_WEIGHTS: Record<
  ProctorEventType,
  { severity: EventSeverity; baseWeight: number; countsAsViolation: boolean; label: string }
> = {
  TAB_SWITCH: { severity: 'HIGH', baseWeight: 14, countsAsViolation: true, label: 'Tab switch detected' },
  WINDOW_BLUR: { severity: 'MEDIUM', baseWeight: 7, countsAsViolation: true, label: 'Browser window lost focus' },
  FULLSCREEN_EXIT: { severity: 'HIGH', baseWeight: 12, countsAsViolation: true, label: 'Exited fullscreen mode' },
  COPY_PASTE_ATTEMPT: { severity: 'MEDIUM', baseWeight: 10, countsAsViolation: true, label: 'Copy/paste blocked' },
  CONTEXT_MENU_ATTEMPT: { severity: 'LOW', baseWeight: 3, countsAsViolation: false, label: 'Right-click menu blocked' },
  SHORTCUT_ATTEMPT: { severity: 'MEDIUM', baseWeight: 8, countsAsViolation: true, label: 'Restricted shortcut blocked' },
  DEVTOOLS_HEURISTIC: { severity: 'LOW', baseWeight: 6, countsAsViolation: false, label: 'DevTools window heuristic' },
  NO_FACE: { severity: 'MEDIUM', baseWeight: 9, countsAsViolation: true, label: 'No face detected in frame' },
  MULTIPLE_FACES: { severity: 'HIGH', baseWeight: 20, countsAsViolation: true, label: 'Multiple faces detected' },
  FACE_OFF_CENTER: { severity: 'LOW', baseWeight: 4, countsAsViolation: false, label: 'Face off-center or too far' },
  LOOKING_AWAY: { severity: 'MEDIUM', baseWeight: 8, countsAsViolation: true, label: 'Looking away from screen' },
  AUDIO_SPIKE: { severity: 'MEDIUM', baseWeight: 7, countsAsViolation: false, label: 'Sustained ambient speech/noise' },
  CAMERA_REVOKED: { severity: 'HIGH', baseWeight: 18, countsAsViolation: true, label: 'Camera stream lost or revoked' },
  MIC_REVOKED: { severity: 'MEDIUM', baseWeight: 10, countsAsViolation: true, label: 'Microphone access revoked' },
  NETWORK_DROP: { severity: 'LOW', baseWeight: 4, countsAsViolation: false, label: 'Network connection dropped' },
  HEARTBEAT_GAP: { severity: 'MEDIUM', baseWeight: 8, countsAsViolation: false, label: 'Proctoring heartbeat gap' },
  IP_CHANGE: { severity: 'HIGH', baseWeight: 16, countsAsViolation: true, label: 'Client IP address changed' },
  SNAPSHOT_BURST_REQUESTED: { severity: 'INFO', baseWeight: 0, countsAsViolation: false, label: 'Proctor snapshot burst' },
  AUTO_SUBMIT_VIOLATIONS: { severity: 'HIGH', baseWeight: 20, countsAsViolation: false, label: 'Auto-submitted at violation cap' },
};

export const SEVERITY_MULTIPLIER: Record<EventSeverity, number> = {
  INFO: 0,
  LOW: 0.75,
  MEDIUM: 1.0,
  HIGH: 1.35,
};

export const PROCTOR_PRESETS: Record<StrictnessPreset, ProctorConfig> = {
  LOW: {
    preset: 'LOW',
    requireWebcam: false,
    requireFullscreen: true,
    requireMicrophone: false,
    maxViolations: 10,
    snapshotIntervalSec: 60,
    detectTabSwitch: true,
    blockCopyPaste: true,
    faceDetectionEnabled: false,
    audioThreshold: 0.35,
  },
  MEDIUM: {
    preset: 'MEDIUM',
    requireWebcam: true,
    requireFullscreen: true,
    requireMicrophone: true,
    maxViolations: 6,
    snapshotIntervalSec: 30,
    detectTabSwitch: true,
    blockCopyPaste: true,
    faceDetectionEnabled: true,
    audioThreshold: 0.25,
  },
  HIGH: {
    preset: 'HIGH',
    requireWebcam: true,
    requireFullscreen: true,
    requireMicrophone: true,
    maxViolations: 3,
    snapshotIntervalSec: 20,
    detectTabSwitch: true,
    blockCopyPaste: true,
    faceDetectionEnabled: true,
    audioThreshold: 0.18,
  },
};

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  SINGLE_MCQ: 'Single Choice MCQ',
  MULTI_MCQ: 'Multiple Choice MCQ',
  TRUE_FALSE: 'True / False',
  NUMERIC: 'Numeric Answer',
  SHORT_TEXT: 'Short Text',
  ESSAY: 'Long Text / Essay',
};

export const RISK_LEVEL_THRESHOLDS = {
  LOW_MAX: 24,
  MEDIUM_MAX: 54,
};

export function getRiskTier(score: number): 'LOW' | 'MEDIUM' | 'HIGH' {
  if (score <= RISK_LEVEL_THRESHOLDS.LOW_MAX) return 'LOW';
  if (score <= RISK_LEVEL_THRESHOLDS.MEDIUM_MAX) return 'MEDIUM';
  return 'HIGH';
}
