# ExamGuard REST & Socket.IO API Reference

All protected REST endpoints require `Authorization: Bearer <accessToken>`. Cookie-authenticated mutations require the `X-Requested-With: ExamGuard` header. Error responses use a consistent structure: `{ "error": { "code": "ERROR_CODE", "message": "Human readable message" } }`.

## 1. Authentication (`/api/auth`)
- `POST /api/auth/register` — Student self-registration (if enabled in settings).
- `POST /api/auth/login` — Authenticate with email/password; returns `{ user, accessToken }` and sets httpOnly `eg_refresh` cookie. Enforces account lockout after repeated failures.
- `POST /api/auth/refresh` — Rotate httpOnly refresh cookie and return fresh `{ user, accessToken }`.
- `POST /api/auth/logout` — Revoke current refresh token and clear cookie.
- `POST /api/auth/forgot-password` — Generate single-use password reset token.
- `POST /api/auth/reset-password` — Reset password using token.
- `POST /api/auth/change-password` — Change authenticated user's password (clears `mustChangePassword`).
- `GET /api/auth/me` — Return current authenticated user profile.

## 2. Users, Batches, Audit & Settings (`/api`)
- `GET /api/settings/public` — Institution name, logo text, retention days, self-registration toggle.
- `GET /api/users`, `POST /api/users`, `PATCH /api/users/:id`, `DELETE /api/users/:id` — Admin user management.
- `POST /api/users/import` — Bulk CSV import (`name,email,role,batch`).
- `GET /api/batches`, `POST /api/batches`, `POST /api/batches/:id/members`, `DELETE /api/batches/:id/members/:userId` — Batch cohort management.
- `GET /api/audit-logs` — Filterable immutable audit log explorer (Admin).
- `GET /api/settings`, `PUT /api/settings` — Platform settings & retention configuration (Admin).
- `DELETE /api/attempts/:id/media` — Immediately purge snapshots for an attempt (Admin).
- `POST /api/admin/retention/run` — Execute data retention cleanup job immediately (Admin).
- `GET /api/admin/analytics` — Platform-wide operational KPIs (Admin).
- `GET /api/my/data-export`, `POST /api/my/data-deletion-request` — Candidate privacy self-service.

## 3. Question Bank (`/api/questions`)
- `GET /api/questions` — Filter by `search`, `subject`, `difficulty`, `type`, `tag`, `includeArchived`.
- `POST /api/questions` — Create question (`SINGLE_MCQ`, `MULTI_MCQ`, `TRUE_FALSE`, `NUMERIC`, `SHORT_TEXT`, `ESSAY`).
- `PUT /api/questions/:id` — Update question.
- `POST /api/questions/:id/duplicate` — Clone question.
- `PATCH /api/questions/:id/archive` — Archive / unarchive question.
- `POST /api/questions/import` — Bulk CSV import.
- `GET /api/questions/export` — Export active bank as CSV.

## 4. Exams & Accommodations (`/api/exams`)
- `GET /api/exams`, `GET /api/exams/:id`, `POST /api/exams`, `PUT /api/exams/:id` — Exam authoring with sections, explicit questions, random pools, proctor presets, and batch assignments.
- `POST /api/exams/:id/publish`, `POST /api/exams/:id/unpublish`, `POST /api/exams/:id/clone` — Exam lifecycle.
- `POST /api/exams/:id/release-results` — Release graded results and explanations to students.
- `GET /api/exams/:id/accommodations`, `POST /api/exams/:id/accommodations` — Per-student extra time % and webcam/mic/fullscreen waivers.
- `GET /api/exams/:id/analytics`, `GET /api/exams/:id/analytics/questions`, `GET /api/exams/:id/analytics/integrity`, `GET /api/exams/:id/analytics/similarity` — Exam analytics & wrong-answer similarity.
- `GET /api/exams/:id/export.csv` — Export exam results as CSV.

## 5. Student Examination Flow (`/api/student`, `/api/exams/:id/start`, `/api/attempts`)
- `GET /api/student/exams` — Assigned exams grouped with active/completed attempt summaries and personal performance trends.
- `POST /api/exams/:id/start` — Verify window, consent, accommodations; create or idempotently resume frozen paper (no answer keys).
- `GET /api/attempts/:id` — Resume active attempt state, server-calculated remaining time, and saved answers.
- `PUT /api/attempts/:id/answers` — Autosave answer + flag + time spent (strictly enforces deadline + grace window).
- `POST /api/attempts/:id/proctor-events` — Log proctoring signal, recalculate risk score, enforce auto-submit threshold.
- `POST /api/attempts/:id/snapshots/presign` — Mint signed upload URL for compressed JPEG snapshot.
- `PUT /api/media/upload/:token` — Upload compressed JPEG snapshot via signed token.
- `GET /api/media/:objectKey` — Serve private snapshot (restricted to `PROCTOR`, `TEACHER`, `ADMIN`).
- `POST /api/attempts/:id/submit` — Finalize attempt, run objective auto-grader, generate receipt ID.
- `GET /api/attempts/:id/result` — Candidate result breakdown (explanations hidden until `resultsReleased`).
- `GET /api/attempts/:id/report.pdf` — Download server-generated PDF candidate report card.
- `POST /api/attempts/:id/re-evaluation` — Request question re-evaluation.

## 6. Proctoring & Manual Grading (`/api/proctor`, `/api/grading`)
- `GET /api/proctor/live` — All active/paused attempts with risk scores, latest snapshot, and violation counts.
- `GET /api/proctor/attempts/:id/review` — Full post-exam review dossier (events, risk breakdown, snapshots, proctor actions).
- `POST /api/proctor/attempts/:id/action` — Live control (`WARN`, `PAUSE`, `RESUME`, `EXTEND_TIME`, `FLAG`, `TERMINATE`, `SNAPSHOT_BURST`).
- `POST /api/proctor/attempts/:id/review-decision` — Finalize `CLEARED`, `SUSPICIOUS`, or `INVALIDATED` with mandatory comment.
- `GET /api/grading/queue` — Pending subjective essays + open re-evaluation requests.
- `PUT /api/grading/answers/:answerId` — Award marks + comment (appends to immutable `GradeHistory` and recalculates score).
- `POST /api/grading/re-evaluations/:id/resolve` — Approve or reject re-evaluation request.

## 7. Socket.IO Real-Time Protocol (Namespace `/`)
Authenticate with `{ auth: { token: "<accessToken>" } }`:
- Student -> Server: `attempt:join`, `attempt:heartbeat` (every 5s), `proctor:event`
- Proctor -> Server: `proctor:subscribe`, `proctor:action`
- Server -> Proctor: `proctor:session_update`, `proctor:alert`
- Server -> Student: `exam:warning`, `exam:paused`, `exam:resumed`, `exam:time_extended`, `exam:terminated`, `exam:snapshot_request`, `exam:session_conflict`
