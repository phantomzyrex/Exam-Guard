import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const registerSchema = z.object({
  name: z.string().min(2, 'Full name is required').max(120),
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  role: z.enum(['STUDENT', 'TEACHER']).default('STUDENT'),
  batchId: z.string().optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

export const createUserSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(6).max(128).optional(),
  role: z.enum(['ADMIN', 'TEACHER', 'PROCTOR', 'STUDENT']),
  batchIds: z.array(z.string()).optional(),
  mustChangePassword: z.boolean().optional(),
});

export const createBatchSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(300).optional(),
});

export const questionSchema = z.object({
  type: z.enum(['SINGLE_MCQ', 'MULTI_MCQ', 'TRUE_FALSE', 'NUMERIC', 'SHORT_TEXT', 'ESSAY']),
  text: z.string().min(4, 'Question text must be at least 4 characters').max(5000),
  imageKey: z.string().nullable().optional(),
  options: z
    .array(
      z.object({
        id: z.string().min(1),
        text: z.string().min(1),
      })
    )
    .default([]),
  correctAnswer: z.object({
    optionId: z.string().optional(),
    optionIds: z.array(z.string()).optional(),
    booleanValue: z.boolean().optional(),
    numericValue: z.number().optional(),
    tolerance: z.number().min(0).optional(),
    acceptedTexts: z.array(z.string()).optional(),
    keywords: z.array(z.string()).optional(),
    caseSensitive: z.boolean().optional(),
    rubric: z.string().optional(),
  }),
  marks: z.number().positive().max(100),
  negativeMarks: z.number().min(0).max(50).default(0),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']),
  subject: z.string().min(1).max(80),
  tags: z.array(z.string().min(1).max(40)).default([]),
  explanation: z.string().max(2000).default(''),
});

export const proctorConfigSchema = z.object({
  preset: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  requireWebcam: z.boolean(),
  requireFullscreen: z.boolean(),
  requireMicrophone: z.boolean(),
  maxViolations: z.number().int().min(1).max(50),
  snapshotIntervalSec: z.number().int().min(10).max(300),
  detectTabSwitch: z.boolean(),
  blockCopyPaste: z.boolean(),
  faceDetectionEnabled: z.boolean(),
  audioThreshold: z.number().min(0.05).max(1),
});

export const examCreateSchema = z.object({
  title: z.string().min(3, 'Exam title is required').max(180),
  subject: z.string().min(1).max(80).default('General'),
  instructions: z.string().max(5000).default(''),
  accessCode: z.string().max(40).nullable().optional(),
  startsAt: z.string().min(1),
  endsAt: z.string().min(1),
  durationMinutes: z.number().int().min(5).max(480),
  maxAttempts: z.number().int().min(1).max(10).default(1),
  passPercent: z.number().min(0).max(100).default(50),
  resultPolicy: z.enum(['INSTANT', 'AFTER_WINDOW', 'MANUAL_RELEASE']).default('MANUAL_RELEASE'),
  showAnswersAfterResult: z.boolean().default(true),
  showExplanationsAfterResult: z.boolean().default(true),
  shuffleQuestions: z.boolean().default(true),
  shuffleOptions: z.boolean().default(true),
  proctorConfig: proctorConfigSchema,
  sections: z
    .array(
      z.object({
        id: z.string().optional(),
        title: z.string().min(1).max(120),
        order: z.number().int().min(0),
        timeLimitMinutes: z.number().int().positive().nullable().optional(),
        allowBack: z.boolean().default(true),
        questions: z.array(
          z.object({
            id: z.string().optional(),
            questionId: z.string().nullable().optional(),
            pool: z
              .object({
                subject: z.string().optional(),
                tags: z.array(z.string()).default([]),
                difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional(),
                count: z.number().int().min(1).max(100),
              })
              .nullable()
              .optional(),
            marksOverride: z.number().positive().nullable().optional(),
            order: z.number().int().min(0),
          })
        ),
      })
    )
    .min(1, 'At least one section is required'),
});

export const startAttemptSchema = z.object({
  accessCode: z.string().optional(),
  consentAccepted: z.literal(true, { message: 'Explicit monitoring consent is required' }),
  systemCheckResult: z.record(z.string(), z.unknown()).optional(),
});

export const saveAnswerSchema = z.object({
  response: z
    .object({
      optionId: z.string().optional(),
      optionIds: z.array(z.string()).optional(),
      booleanValue: z.boolean().optional(),
      numericValue: z.number().nullable().optional(),
      textValue: z.string().max(15000).optional(),
    })
    .nullable(),
  markedForReview: z.boolean().optional(),
  timeSpentDeltaMs: z.number().min(0).max(3600000).optional(),
  currentQuestionNo: z.number().int().min(1).optional(),
});

export const proctorEventBatchSchema = z.object({
  events: z
    .array(
      z.object({
        type: z.enum([
          'TAB_SWITCH',
          'WINDOW_BLUR',
          'FULLSCREEN_EXIT',
          'COPY_PASTE_ATTEMPT',
          'CONTEXT_MENU_ATTEMPT',
          'SHORTCUT_ATTEMPT',
          'DEVTOOLS_HEURISTIC',
          'NO_FACE',
          'MULTIPLE_FACES',
          'FACE_OFF_CENTER',
          'LOOKING_AWAY',
          'AUDIO_SPIKE',
          'CAMERA_REVOKED',
          'MIC_REVOKED',
          'NETWORK_DROP',
          'HEARTBEAT_GAP',
          'IP_CHANGE',
          'SNAPSHOT_BURST_REQUESTED',
          'AUTO_SUBMIT_VIOLATIONS',
        ]),
        confidence: z.number().min(0).max(1).default(1),
        questionNo: z.number().int().min(1).default(1),
        metadata: z.record(z.string(), z.unknown()).default({}),
        snapshotId: z.string().nullable().optional(),
        clientTimestamp: z.string().optional(),
      })
    )
    .min(1)
    .max(50),
});

export const proctorActionSchema = z.object({
  action: z.enum(['WARN', 'PAUSE', 'RESUME', 'EXTEND_TIME', 'FLAG', 'TERMINATE', 'SNAPSHOT_BURST']),
  message: z.string().max(500).optional(),
  extraMinutes: z.number().int().min(1).max(180).optional(),
  reason: z.string().max(500).optional(),
});

export const reviewDecisionSchema = z.object({
  reviewStatus: z.enum(['CLEARED', 'SUSPICIOUS', 'INVALIDATED']),
  reviewComment: z.string().min(4, 'A mandatory review comment is required').max(1500),
});

export const manualGradeSchema = z.object({
  awardedMarks: z.number().min(0),
  feedback: z.string().max(2000).default(''),
  reason: z.string().max(500).optional(),
});

export const reEvaluationRequestSchema = z.object({
  reason: z.string().min(5, 'Please explain why you are requesting a re-evaluation').max(1500),
});

export const reEvaluationResolveSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
  response: z.string().min(3).max(1500),
  newMarks: z.number().min(0).optional(),
});

export const accommodationSchema = z.object({
  userId: z.string().min(1),
  extraTimePercent: z.number().min(0).max(200).default(0),
  waiveWebcam: z.boolean().optional(),
  waiveFullscreen: z.boolean().optional(),
  waiveMicrophone: z.boolean().optional(),
  allowBreaks: z.boolean().optional(),
  notes: z.string().max(500).default(''),
});
