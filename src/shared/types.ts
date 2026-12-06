export type UserRole = 'ADMIN' | 'TEACHER' | 'PROCTOR' | 'STUDENT';

export type QuestionType =
  | 'SINGLE_MCQ'
  | 'MULTI_MCQ'
  | 'TRUE_FALSE'
  | 'NUMERIC'
  | 'SHORT_TEXT'
  | 'ESSAY';

export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';

export type ExamStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED';

export type ResultPolicy = 'INSTANT' | 'AFTER_WINDOW' | 'MANUAL_RELEASE';

export type StrictnessPreset = 'LOW' | 'MEDIUM' | 'HIGH';

export type AttemptStatus =
  | 'NOT_STARTED'
  | 'ACTIVE'
  | 'PAUSED'
  | 'SUBMITTED'
  | 'AUTO_SUBMITTED'
  | 'TERMINATED';

export type ReviewStatus = 'NONE' | 'CLEARED' | 'SUSPICIOUS' | 'INVALIDATED';

export type EventSeverity = 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH';

export type ProctorEventType =
  | 'TAB_SWITCH'
  | 'WINDOW_BLUR'
  | 'FULLSCREEN_EXIT'
  | 'COPY_PASTE_ATTEMPT'
  | 'CONTEXT_MENU_ATTEMPT'
  | 'SHORTCUT_ATTEMPT'
  | 'DEVTOOLS_HEURISTIC'
  | 'NO_FACE'
  | 'MULTIPLE_FACES'
  | 'FACE_OFF_CENTER'
  | 'LOOKING_AWAY'
  | 'AUDIO_SPIKE'
  | 'CAMERA_REVOKED'
  | 'MIC_REVOKED'
  | 'NETWORK_DROP'
  | 'HEARTBEAT_GAP'
  | 'IP_CHANGE'
  | 'SNAPSHOT_BURST_REQUESTED'
  | 'AUTO_SUBMIT_VIOLATIONS';

export type ProctorActionType =
  | 'WARN'
  | 'PAUSE'
  | 'RESUME'
  | 'EXTEND_TIME'
  | 'FLAG'
  | 'TERMINATE'
  | 'SNAPSHOT_BURST';

export type ReEvaluationStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface User {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  mustChangePassword: boolean;
  isActive: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  createdAt: string;
}

export type PublicUser = Omit<User, 'passwordHash' | 'failedLoginAttempts' | 'lockedUntil'> & {
  batchIds?: string[];
  batchNames?: string[];
};

export interface Batch {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
}

export interface BatchMember {
  id: string;
  batchId: string;
  userId: string;
  joinedAt: string;
}

export interface QuestionOption {
  id: string;
  text: string;
}

export interface CorrectAnswer {
  optionId?: string;
  optionIds?: string[];
  booleanValue?: boolean;
  numericValue?: number;
  tolerance?: number;
  acceptedTexts?: string[];
  keywords?: string[];
  caseSensitive?: boolean;
  rubric?: string;
}

export interface Question {
  id: string;
  authorId: string;
  type: QuestionType;
  text: string;
  imageKey: string | null;
  options: QuestionOption[];
  correctAnswer: CorrectAnswer;
  marks: number;
  negativeMarks: number;
  difficulty: Difficulty;
  subject: string;
  tags: string[];
  explanation: string;
  isArchived: boolean;
  createdAt: string;
}

export interface ProctorConfig {
  preset: StrictnessPreset;
  requireWebcam: boolean;
  requireFullscreen: boolean;
  requireMicrophone: boolean;
  maxViolations: number;
  snapshotIntervalSec: number;
  detectTabSwitch: boolean;
  blockCopyPaste: boolean;
  faceDetectionEnabled: boolean;
  audioThreshold: number;
}

export interface ExamPoolSpec {
  subject?: string;
  tags: string[];
  difficulty?: Difficulty;
  count: number;
}

export interface ExamQuestionSpec {
  id: string;
  sectionId: string;
  questionId: string | null;
  pool: ExamPoolSpec | null;
  marksOverride: number | null;
  order: number;
}

export interface ExamSection {
  id: string;
  examId: string;
  title: string;
  order: number;
  timeLimitMinutes: number | null;
  allowBack: boolean;
  questions: ExamQuestionSpec[];
}

export interface ExamAssignment {
  id: string;
  examId: string;
  batchId: string | null;
  userId: string | null;
}

export interface Accommodation {
  id: string;
  examId: string;
  userId: string;
  extraTimePercent: number;
  waiveWebcam?: boolean;
  waiveFullscreen?: boolean;
  waiveMicrophone?: boolean;
  allowBreaks?: boolean;
  notes: string;
}

export interface Exam {
  id: string;
  ownerId: string;
  title: string;
  subject: string;
  instructions: string;
  accessCode: string | null;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  maxAttempts: number;
  passPercent: number;
  resultPolicy: ResultPolicy;
  resultsReleased: boolean;
  showAnswersAfterResult: boolean;
  showExplanationsAfterResult: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  status: ExamStatus;
  proctorConfig: ProctorConfig;
  sections: ExamSection[];
  createdAt: string;
}

export interface FrozenPaperQuestion {
  questionId: string;
  sectionId: string;
  sectionTitle: string;
  questionNo: number;
  type: QuestionType;
  text: string;
  imageKey: string | null;
  options: QuestionOption[];
  marks: number;
  negativeMarks: number;
  difficulty: Difficulty;
  subject: string;
  tags: string[];
}

export interface FrozenPaperSection {
  sectionId: string;
  title: string;
  order: number;
  timeLimitMinutes: number | null;
  allowBack: boolean;
  questionIds: string[];
}

export interface FrozenPaper {
  seed: string;
  generatedAt: string;
  sections: FrozenPaperSection[];
  questions: FrozenPaperQuestion[];
  maxScore: number;
}

export interface StudentResponse {
  optionId?: string;
  optionIds?: string[];
  booleanValue?: boolean;
  numericValue?: number | null;
  textValue?: string;
}

export interface Answer {
  id: string;
  attemptId: string;
  questionId: string;
  response: StudentResponse | null;
  markedForReview: boolean;
  visited: boolean;
  timeSpentMs: number;
  awardedMarks: number | null;
  autoGraded: boolean;
  graderId: string | null;
  feedback: string | null;
  gradedAt: string | null;
  gradeHistory: Array<{
    previousMarks: number | null;
    newMarks: number;
    graderId: string;
    graderName: string;
    reason: string;
    timestamp: string;
  }>;
}

export interface Attempt {
  id: string;
  examId: string;
  userId: string;
  attemptNo: number;
  seed: string;
  status: AttemptStatus;
  startedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  pausedAt: string | null;
  pausedMs: number;
  extraMs: number;
  paperJson: FrozenPaper;
  score: number | null;
  maxScore: number;
  riskScore: number;
  violationCount: number;
  reviewStatus: ReviewStatus;
  reviewComment: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  consentAt: string;
  systemCheckResult: Record<string, unknown> | null;
  receiptId: string | null;
  ip: string;
  userAgent: string;
  activeSessionToken: string;
  currentQuestionNo: number;
  lastHeartbeatAt: string;
}

export interface ProctorEvent {
  id: string;
  attemptId: string;
  type: ProctorEventType;
  severity: EventSeverity;
  confidence: number;
  metadata: Record<string, unknown>;
  questionNo: number;
  snapshotId: string | null;
  createdAt: string;
}

export interface Snapshot {
  id: string;
  attemptId: string;
  objectKey: string;
  url: string;
  flagged: boolean;
  reason?: string;
  createdAt: string;
}

export interface ProctorAction {
  id: string;
  attemptId: string;
  proctorId: string;
  proctorName: string;
  action: ProctorActionType;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ReEvaluation {
  id: string;
  answerId: string;
  attemptId: string;
  examId: string;
  questionId: string;
  studentId: string;
  studentName: string;
  reason: string;
  status: ReEvaluationStatus;
  response: string | null;
  previousMarks: number | null;
  newMarks: number | null;
  resolvedBy: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  actorName: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  entity: string;
  entityId: string;
  before: unknown;
  after: unknown;
  ip: string;
  createdAt: string;
}

export interface SystemSettings {
  institutionName: string;
  logoText: string;
  retentionDays: number;
  graceWindowSeconds: number;
  allowStudentSelfRegistration: boolean;
  requireAdminApprovalForRegistration: boolean;
  defaultProctorPreset: StrictnessPreset;
  emailTemplates: {
    resultReleasedSubject: string;
    resultReleasedBody: string;
    passwordResetSubject: string;
  };
}
