# Proctoring Architecture, Risk Scoring & Privacy Policy

## 1. Monitored Signals & Weighted Risk Formula

ExamGuard computes a transparent, explainable **Risk Score (0–100)** on every attempt from server-verified `ProctorEvent` records (`src/shared/risk.ts`). Each event type carries a base weight multiplied by its severity factor (`LOW: 0.75`, `MEDIUM: 1.0`, `HIGH: 1.4`), then capped at `100`.

| Event Type | Default Severity | Base Weight | Description |
| :--- | :--- | ---: | :--- |
| `TAB_SWITCH` | HIGH | 14 | Browser `visibilitychange` detected hidden document |
| `FULLSCREEN_EXIT` | HIGH | 12 | Candidate exited fullscreen during required lockdown |
| `MULTIPLE_FACES` | HIGH | 22 | More than one face detected in camera frame |
| `NO_FACE` | MEDIUM | 10 | No face visible / camera occluded beyond grace threshold |
| `LOOKING_AWAY` | LOW | 5 | Sustained gaze / head deviation outside workspace |
| `COPY_PASTE` | MEDIUM | 8 | Copy, cut, paste, or print-screen shortcut attempted |
| `WINDOW_BLUR` | MEDIUM | 7 | Browser window lost OS focus |
| `DEVTOOLS_ATTEMPT` | HIGH | 18 | DevTools shortcut (`F12`, `Ctrl+Shift+I`) or viewport heuristic |
| `AUDIO_SPIKE` | MEDIUM | 8 | Microphone RMS amplitude exceeded ambient threshold (no audio recorded) |
| `CONCURRENT_LOGIN` | HIGH | 25 | Second device/tab attempted to hijack an active attempt |
| `NETWORK_OFFLINE` | LOW | 3 | Transient candidate network drop (informational, not punitive alone) |
| `CAMERA_OFF` | HIGH | 16 | Camera stream ended or muted unexpectedly |

### Risk Tiers
- **LOW (0–24)**: Routine session; no manual review required unless randomly audited.
- **MEDIUM (25–59)**: Elevated signals; highlighted in Proctor Console for contextual inspection.
- **HIGH (60–100)**: High-priority review; triggers audible alert in Proctor Console and surfaces at the top of the review queue.

### Proctoring Presets
- **LOW**: Relaxed open-book / lab quiz (no webcam, mic, or fullscreen requirement; max 12 violations; no auto-submit).
- **MEDIUM**: Standard summative exam (fullscreen + webcam snapshots every 45s + tab/copy blocking; max 6 violations; auto-submit optional).
- **HIGH**: High-stakes proctored exam (fullscreen + webcam + mic RMS monitoring + 25s snapshots; max 4 violations; auto-submit enabled).

## 2. Privacy, Consent & Data Retention

- **Explicit Pre-Exam Consent**: Candidates must view the exact list of active monitoring rules and actively check consent before an attempt is created (`consentAt` timestamp recorded on the attempt).
- **No Continuous Video or Audio Recording**: ExamGuard never streams or archives continuous video or audio. Only compressed low-resolution JPEG snapshots (periodic or event-triggered) and numeric RMS audio spikes are stored.
- **Automated Retention**: A scheduled `node-cron` job (`server/jobs/scheduler.ts`) runs daily to delete webcam snapshots and prune raw event metadata older than the configured retention period (`SystemSettings.retentionDays`, default 30 days). Admins can also delete an attempt's media immediately or trigger cleanup on demand.
- **Self-Service Privacy**: Every authenticated user can export their personal exam records (`GET /api/my/data-export`) and log a compliance deletion request (`POST /api/my/data-deletion-request`) from `/privacy`.

## 3. Fairness & False-Positive Safeguards

- **Accommodations**: Teachers/Admins can grant per-student extra time (`extraTimePercent`) and waivers for webcam, microphone, or fullscreen (`ExamAccommodation`).
- **Human-in-the-Loop Decisions**: Automated risk scores and wrong-answer Jaccard similarity pairs are **investigative signals, never automated verdicts**. Every `CLEARED`, `SUSPICIOUS`, or `INVALIDATED` post-exam decision requires a mandatory human reviewer comment recorded in the audit trail.
