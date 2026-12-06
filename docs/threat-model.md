# ExamGuard Security & Threat Model

## 1. Trust Boundaries

ExamGuard enforces a strict boundary between the **untrusted candidate browser** and the **authoritative server**:
- The browser is treated as potentially compromised. It is **never** trusted for timekeeping, grading, question selection, answer-key secrecy, or role authorization.
- All business-critical checks (exam time windows, attempt limits, answer grading, deadline + grace window enforcement, risk scoring, and RBAC) execute exclusively on the server.

## 2. Threat Matrix & Implemented Mitigations

| Threat | Mitigation in ExamGuard |
| :--- | :--- |
| **Inspecting network/DOM for answer keys** | Server strips `correctAnswer`, `explanation`, and `rubric` when freezing `paperJson`. Solutions are only returned after `exam.resultsReleased === true`. |
| **Manipulating browser clock to gain extra time** | Deadlines are computed server-side from `startedAt + duration + accommodation + extraTimeMs + pausedMs`. Late `PUT /answers` requests return `410 TIME_EXPIRED`. |
| **Cross-student attempt hijacking (IDOR)** | Every `/api/attempts/:id/*` handler verifies `attempt.userId === req.user.id` for students and validates staff roles explicitly. |
| **Concurrent login / second-device proxy taking** | Each attempt tracks `activeSessionId`; simultaneous sessions emit `CONCURRENT_LOGIN` and alert live proctors. |
| **XSS / stored script injection in questions or essays** | `SafeMarkdown` renders formatted text purely via React nodes without `dangerouslySetInnerHTML`. Helmet security headers restrict MIME sniffing and framing. |
| **Token theft via `localStorage`** | Access tokens live strictly in JS memory; refresh tokens use `httpOnly`, `SameSite=Lax` cookies with rotation on every refresh. |
| **Brute-force password attacks** | `express-rate-limit` throttles `/api/auth` routes; accounts lock temporarily after 5 consecutive failed logins. |
| **Path traversal on uploaded snapshots** | Snapshot uploads use HMAC-signed single-purpose tokens and `path.resolve` confinement inside `.data/media/`. Direct media reads require authenticated staff roles. |
| **Unauthorized grade tampering** | Manual grading requires `TEACHER` or `ADMIN`, appends every edit to immutable `GradeHistory`, and logs to `AuditLog`. |

## 3. Honest Limitations of Browser-Based Proctoring

No web application running inside a standard browser sandbox can provide OS-level kernel lockdown:
- A candidate using a **second physical device** (phone/tablet out of camera view) or **hardware HDMI splitter** cannot be detected purely through browser APIs.
- Virtual cameras or external virtual machines may evade basic camera checks.
- **Recommended Institutional Defense-in-Depth**: Combine ExamGuard's proctoring signals with randomized question pools, short per-item time budgets, higher-order essay/rubric questions, live human proctors, and post-exam review of high-risk sessions rather than relying on automated scores alone.
