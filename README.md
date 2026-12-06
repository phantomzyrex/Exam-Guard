# ExamGuard — Online Examination & Proctoring Platform

ExamGuard is a full-stack online examination and proctoring platform featuring timed tests, deterministic question randomization, client-side lockdown & webcam/audio monitoring, real-time Socket.IO proctoring controls, automatic & manual rubric grading, psychometric/integrity analytics, and privacy-respecting data retention.

## Architecture Overview

```mermaid
flowchart LR
  Student["Student Exam Workspace\n(Lockdown + Autosave + Heartbeat)"] -->|REST + Socket.IO| Server["ExamGuard Server\n(Node 20 + Express + Socket.IO)"]
  Proctor["Live Proctor Console\n(Risk Rings + Live Actions)"] -->|Socket.IO + REST| Server
  Teacher["Teacher & Admin Suite\n(Question Bank, Builder, Grading, Analytics)"] -->|REST| Server
  Server --> Data["Persistent Store + Prisma PostgreSQL Schema\n+ Private Media Storage + Cron Jobs"]
```

Detailed documentation:
- [System Architecture](docs/architecture.md)
- [Proctoring, Risk Score & Privacy](docs/proctoring-and-risk-score.md)
- [REST & Socket.IO API Reference](docs/api.md)
- [Security & Threat Model](docs/threat-model.md)

## Quick Start (Local Development)

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env

# 3. Start full-stack dev server (Express API + Socket.IO + Vite SPA on http://localhost:3000)
npm run dev
```

## Quick Start (Docker Compose — Full Production Stack)

Includes ExamGuard (`app`), PostgreSQL 16 (`postgres`), Redis 7 (`redis`), MinIO S3 (`minio`), and MailHog (`mailhog`):

```bash
docker-compose up --build
```

- ExamGuard Web & API: `http://localhost:3000`
- MinIO Console: `http://localhost:9001` (`minioadmin` / `minioadmin`)
- MailHog Inbox: `http://localhost:8025`

> **Deployment Note (HTTPS Required):** Browsers restrict webcam (`getUserMedia`), microphone, and Fullscreen APIs to secure contexts (`https://` or `http://localhost`). Always serve ExamGuard behind HTTPS in staging and production.

## Testing & Verification Commands

```bash
# TypeScript type-check
npm run lint

# Unit tests (grading, shuffle, risk score, server timer, wrong-answer similarity)
# + API integration tests (auth, RBAC, anti-leakage, resume idempotency, deadline enforcement, retention)
npx tsx --test src/shared/engines.test.ts server/api.integration.test.ts

# Production build
npm run build

# Load test (requires k6 installed and server running on port 3000)
k6 run tests/load/k6-examguard.js
```

## Seeded Demo Credentials

| Role | Email | Password | Notes |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin@examguard.edu` | `Admin@1234` | Full platform governance, users, batches, audit logs, retention |
| **Teacher** | `teacher@examguard.edu` | `Teacher@1234` | Question bank (40 items), exams, grading queue (2 essays + 1 re-eval), analytics |
| **Proctor** | `proctor@examguard.edu` | `Proctor@1234` | Live Proctoring Console with 3 active sessions & risk review |
| **Student (Standard)** | `student1@examguard.edu` | `Student@1234` | Assigned to Live Midterm (webcam required) + Completed OS Final |
| **Student (Accommodated)** | `student2@examguard.edu` | `Student@1234` | Seeded accommodation (+25% time, webcam/mic waived) for camera-free testing |
| **Students 3–10** | `student3@examguard.edu` .. `student10@examguard.edu` | `Student@1234` | Cohort members across `CSE-A 2026` and `CSE-B 2026` |

## Engineering Assumptions & Scope Notes
- **Runtime Storage**: The workspace runs zero-config out of the box with an atomic persistent JSON relational store (`.data/examguard.json`) and private media directory (`.data/media/`) so live preview requires no external credentials, while `prisma/schema.prisma` and `docker-compose.yml` ship the complete PostgreSQL, Redis, MinIO, and MailHog deployment stack.
- **Client-Side Vision**: Camera presence, occlusion, and frame snapshot capture execute natively in-browser via HTML5 Canvas and Web Audio RMS analysis with zero external upload of raw video/audio streams. On-device MediaPipe WASM FaceDetector/FaceLandmarker bundles can be dropped into `public/models/` to extend head-pose estimation without backend changes.
- **Future Scope**: SAML/OIDC institutional SSO, LTI 1.3 LMS gradebook sync (Canvas/Moodle), Redis Streams fan-out for >5,000 concurrent proctored seats, and multi-region S3 replication.
