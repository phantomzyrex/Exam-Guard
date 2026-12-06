import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createExamGuardApp } from '../server.ts';
import { getDb, persistDb } from './db/store.ts';
import { runRetentionCleanup } from './jobs/scheduler.ts';

async function apiReq(
  baseUrl: string,
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = { 'X-Requested-With': 'ExamGuard' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

test('ExamGuard API integration: auth, RBAC, anti-leakage, resume idempotency, deadline enforcement, retention cleanup', async (t) => {
  const app = await createExamGuardApp({ withVite: false });
  const httpServer = http.createServer(app);

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = httpServer.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  t.after(async () => {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  });

  // 1. Health endpoint works
  const health = await apiReq(baseUrl, '/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.status, 'ok');

  // 2. Login as student7 (fresh on exam-dsa-live), student6, and admin
  const student5Login = await apiReq(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'student7@examguard.edu', password: 'Student@1234' },
  });
  assert.equal(student5Login.status, 200);
  const student5Token: string = student5Login.json.accessToken;
  const student5Id: string = student5Login.json.user.id;
  assert.ok(student5Token);

  // Ensure student7 starts clean on exam-dsa-live
  {
    const dbInit = getDb();
    dbInit.attempts = dbInit.attempts.filter((a) => !(a.examId === 'exam-dsa-live' && a.userId === student5Id));
    persistDb();
  }

  const student6Login = await apiReq(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'student6@examguard.edu', password: 'Student@1234' },
  });
  assert.equal(student6Login.status, 200);
  const student6Token: string = student6Login.json.accessToken;

  const adminLogin = await apiReq(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@examguard.edu', password: 'Admin@1234' },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken: string = adminLogin.json.accessToken;

  // 3. RBAC enforcement: student cannot access admin settings or question bank
  const forbiddenAdmin = await apiReq(baseUrl, '/api/settings', { token: student5Token });
  assert.equal(forbiddenAdmin.status, 403);

  const forbiddenBank = await apiReq(baseUrl, '/api/questions', { token: student5Token });
  assert.equal(forbiddenBank.status, 403);

  // 4. Starting an exam generates a frozen paper stripped of correctAnswer keys, and resuming returns the exact same paper
  const startRes = await apiReq(baseUrl, '/api/exams/exam-dsa-live/start', {
    method: 'POST',
    token: student5Token,
    body: {
      consentAccepted: true,
      systemCheckResult: {
        browserSupported: true,
        networkOnline: true,
        fullscreenSupported: true,
        webcamReady: true,
        micReady: true,
      },
    },
  });
  assert.equal(startRes.status, 201);
  const attemptId: string = startRes.json.attemptId;
  assert.ok(attemptId);

  const fetchPaper1 = await apiReq(baseUrl, `/api/attempts/${attemptId}`, { token: student5Token });
  assert.equal(fetchPaper1.status, 200);
  const firstQuestionIds = fetchPaper1.json.paper.questions.map((q: any) => q.questionId);
  assert.ok(firstQuestionIds.length > 0);

  // Ensure NO answer keys leaked into the attempt payload
  for (const q of fetchPaper1.json.paper.questions) {
    assert.equal('correctAnswer' in q, false);
    assert.equal('explanation' in q, false);
  }

  // Resume returns identical attempt ID & question order
  const resumeRes = await apiReq(baseUrl, '/api/exams/exam-dsa-live/start', {
    method: 'POST',
    token: student5Token,
    body: { consentAccepted: true },
  });
  assert.equal(resumeRes.status, 200);
  assert.equal(resumeRes.json.resumed, true);
  assert.equal(resumeRes.json.attemptId, attemptId);

  const fetchPaper2 = await apiReq(baseUrl, `/api/attempts/${attemptId}`, { token: student5Token });
  const resumedQuestionIds = fetchPaper2.json.paper.questions.map((q: any) => q.questionId);
  assert.deepEqual(resumedQuestionIds, firstQuestionIds);

  // 5. Cross-student isolation: student6 cannot read or save answers to student5's attempt
  const hijackRead = await apiReq(baseUrl, `/api/attempts/${attemptId}`, { token: student6Token });
  assert.equal(hijackRead.status, 403);

  const hijackSave = await apiReq(baseUrl, `/api/attempts/${attemptId}/answers/${firstQuestionIds[0]}`, {
    method: 'PUT',
    token: student6Token,
    body: { response: { optionId: 'a' } },
  });
  assert.equal(hijackSave.status, 403);

  // 6. Server-authoritative timer: reject answer saves once attempt deadline + grace window has passed
  const db = getDb();
  const att = db.attempts.find((a) => a.id === attemptId)!;
  att.startedAt = new Date(Date.now() - 180 * 60_000).toISOString();
  persistDb();

  const lateSave = await apiReq(baseUrl, `/api/attempts/${attemptId}/answers/${firstQuestionIds[0]}`, {
    method: 'PUT',
    token: student5Token,
    body: { response: { optionId: 'a' } },
  });
  assert.equal(lateSave.status, 409);
  assert.equal(lateSave.json.error.code, 'DEADLINE_EXCEEDED');

  // Clean up test attempt so seed remains clean
  db.attempts = db.attempts.filter((a) => a.id !== attemptId);
  db.answers = db.answers.filter((a) => a.attemptId !== attemptId);
  db.proctorEvents = db.proctorEvents.filter((e) => e.attemptId !== attemptId);

  // 7. Data retention cleanup deletes expired snapshots older than retention window
  db.snapshots.push({
    id: 'snap-expired-test',
    attemptId: 'att-fin-1',
    objectKey: 'expired-nonexistent.jpg',
    url: '/api/media/expired-nonexistent.jpg',
    flagged: false,
    reason: 'PERIODIC',
    createdAt: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString(),
  });
  persistDb();

  const retentionRes = await apiReq(baseUrl, '/api/admin/retention/run', {
    method: 'POST',
    token: adminToken,
    body: { days: 30 },
  });
  assert.equal(retentionRes.status, 200);
  assert.ok(retentionRes.json.deletedSnapshots >= 1);
  assert.equal(getDb().snapshots.some((s) => s.id === 'snap-expired-test'), false);

  // Also verify direct scheduler function works idempotently
  const secondRun = runRetentionCleanup(30);
  assert.equal(secondRun.deletedSnapshots, 0);
});
