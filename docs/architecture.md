# ExamGuard System Architecture

## High-Level Topology

```mermaid
flowchart LR
  subgraph Client["Browser (React 19 + Vite + TypeScript)"]
    UI["Role Workspaces\n(Student / Proctor / Teacher / Admin)"]
    ProctorEngine["Client Proctoring Hook\n(Fullscreen, Visibility, Camera/Mic RMS,\nPeriodic Compressed Snapshots)"]
    OfflineQ["Autosave & Offline Queue"]
  end

  subgraph Server["Node.js 20 + Express + Socket.IO (Port 3000)"]
    API["REST API (/api/*)\nZod Validation + RBAC + Rate Limit"]
    WS["Socket.IO Proctoring Hub\n(JWT Auth, Heartbeats, Live Controls)"]
    Engines["Pure Shared Engines\n(Grading, Risk Score, Timer, Shuffle, Similarity)"]
    Cron["node-cron Jobs\n(Auto-Submit Expired, Retention Cleanup)"]
  end

  subgraph Data["Persistence & Production Services"]
    Store["Local Atomic JSON Store (.data/examguard.json)\n+ Prisma PostgreSQL Schema (prisma/schema.prisma)"]
    Media["Private Media Store (.data/media)\n+ S3/MinIO Presigned Upload Contract"]
    Cache["Redis (Docker Compose: Sessions, Socket.IO Adapter)"]
    Mail["SMTP / MailHog (Password Reset & Notifications)"]
  end

  UI --> API
  ProctorEngine --> WS
  ProctorEngine --> Media
  OfflineQ --> API
  API --> Engines
  WS --> Engines
  API --> Store
  Cron --> Store
  Cron --> Media
  Server -. Docker Production .-> Cache
  Server -. Docker Production .-> Mail
```

## Core Architectural Invariants

1. **Server-Authoritative Timing**: The browser countdown is purely cosmetic. Every answer write (`PUT /api/attempts/:id/answers`) validates `Date.now() <= deadlineMs + graceWindowMs`, accounting for accommodations (`extraTimePercent`), proctor extensions (`extraTimeMs`), and paused intervals (`pausedMs`).
2. **Frozen Per-Attempt Papers**: When a student starts an exam, the server resolves explicit questions plus random section pools using a deterministic Mulberry32 PRNG (`paperSeed`), strips `correctAnswer` and `explanation`, and stores `paperJson` on the `Attempt`. Reloading or reconnecting always returns the identical frozen paper.
3. **Zero Answer-Key Leakage**: `GET /api/student/exams`, `POST /api/exams/:id/start`, and `GET /api/attempts/:id` never return answer keys. Solutions and explanations are exposed only in `GET /api/attempts/:id/result` once `exam.resultsReleased === true`.
4. **Session & Auth Hardening**:
   - Short-lived JWT access tokens live strictly in React/Zustand memory (never `localStorage`).
   - Rotating refresh tokens are stored as SHA-256 hashes server-side and delivered via `httpOnly`, `SameSite=Lax` cookies.
   - Only one active session (`activeSessionId`) is allowed per active attempt; opening the exam in a second tab/browser flags a concurrent login conflict.
5. **Private Media Storage**: Webcam snapshots are uploaded via signed short-lived upload tokens (`POST /api/attempts/:id/snapshots/presign` -> `PUT /api/media/upload/:token`) into path-confined private storage, and served only to authorized roles (`PROCTOR`, `TEACHER`, `ADMIN`) via authenticated media endpoints.

## Deployment & HTTPS Requirement

Browsers restrict `navigator.mediaDevices.getUserMedia()` (webcam & microphone) and `Element.requestFullscreen()` to **secure contexts** (`https://` or `http://localhost`). For any staging or production deployment outside `localhost`, terminate TLS (HTTPS) in front of ExamGuard using Nginx, Caddy, or a managed cloud load balancer, and set `APP_URL=https://your-domain.edu`.
