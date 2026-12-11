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

  // 8. Dual Sign-Up: Both TEACHER and STUDENT can register cleanly, while ADMIN self-registration is rejected
  const uniqueSuffix = Date.now();
  const teacherReg = await apiReq(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Prof. Maya Test',
      email: `maya.teacher.${uniqueSuffix}@examguard.edu`,
      password: 'Password@1234',
      role: 'TEACHER',
    },
  });
  assert.equal(teacherReg.status, 201);
  assert.equal(teacherReg.json.user.role, 'TEACHER');
  assert.ok(teacherReg.json.accessToken);

  const studentReg = await apiReq(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Liam Student Test',
      email: `liam.student.${uniqueSuffix}@examguard.edu`,
      password: 'Password@1234',
      role: 'STUDENT',
    },
  });
  assert.equal(studentReg.status, 201);
  assert.equal(studentReg.json.user.role, 'STUDENT');
  assert.ok(studentReg.json.accessToken);

  const adminEscalation = await apiReq(baseUrl, '/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Blocked Escalation',
      email: `blocked.admin.${uniqueSuffix}@examguard.edu`,
      password: 'Password@1234',
      role: 'ADMIN',
    },
  });
  assert.equal(adminEscalation.status, 400);

  // 9. Exam Session Batch Roster & Bulk CSV Import + Removal (Teacher / Admin)
  const teacherLogin = await apiReq(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'teacher@examguard.edu', password: 'Teacher@1234' },
  });
  assert.equal(teacherLogin.status, 200);
  const teacherToken: string = teacherLogin.json.accessToken;

  const rosterBefore = await apiReq(baseUrl, '/api/exams/exam-dsa-live/roster', { token: teacherToken });
  assert.equal(rosterBefore.status, 200);
  assert.ok(Array.isArray(rosterBefore.json.students));
  assert.ok(Array.isArray(rosterBefore.json.allBatches));

  // Student cannot access exam roster or bulk import
  const forbiddenRoster = await apiReq(baseUrl, '/api/exams/exam-dsa-live/roster', { token: student5Token });
  assert.equal(forbiddenRoster.status, 403);

  const testBatchName = `Test CSV Batch ${uniqueSuffix}`;
  const csvStudentEmail = `csv.student.${uniqueSuffix}@examguard.edu`;
  const csvImportRes = await apiReq(baseUrl, '/api/exams/exam-dsa-live/roster/import-csv', {
    method: 'POST',
    token: teacherToken,
    body: {
      defaultBatchName: testBatchName,
      csvText: `name,email,batch,extraTimePercent\nCSV Candidate,${csvStudentEmail},${testBatchName},20`,
    },
  });
  assert.equal(csvImportRes.status, 201);
  assert.equal(csvImportRes.json.createdUsers, 1);
  assert.equal(csvImportRes.json.accommodationsApplied, 1);

  const rosterAfter = await apiReq(baseUrl, '/api/exams/exam-dsa-live/roster', { token: teacherToken });
  assert.equal(rosterAfter.status, 200);
  const importedStudent = rosterAfter.json.students.find((s: any) => s.email === csvStudentEmail);
  assert.ok(importedStudent);
  assert.equal(importedStudent.accommodation?.extraTimePercent, 20);

  // Remove imported student from exam roster
  const removeRes = await apiReq(
    baseUrl,
    `/api/exams/exam-dsa-live/roster/students/${importedStudent.userId}`,
    { method: 'DELETE', token: teacherToken }
  );
  assert.equal(removeRes.status, 200);

  // 10. 4-Graph Student Performance Dataset & PDF Export
  const perfDatasetRes = await apiReq(baseUrl, '/api/exams/exam-os-final/performance-dataset', { token: teacherToken });
  assert.equal(perfDatasetRes.status, 200);
  assert.ok(Array.isArray(perfDatasetRes.json.histogram) && perfDatasetRes.json.histogram.length === 10);
  assert.ok(Array.isArray(perfDatasetRes.json.studentLeaderboard) && perfDatasetRes.json.studentLeaderboard.length > 0);
  assert.ok(Array.isArray(perfDatasetRes.json.topicMastery) && perfDatasetRes.json.topicMastery.length > 0);
  assert.ok(Array.isArray(perfDatasetRes.json.scatterPoints) && perfDatasetRes.json.scatterPoints.length > 0);

  const forbiddenPerf = await apiReq(baseUrl, '/api/exams/exam-os-final/performance-dataset', { token: student5Token });
  assert.equal(forbiddenPerf.status, 403);

  // Valid 1x1 PNG data URL to verify real pdfkit image embedding + PDF binary header
  const validPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const pdfHttpRes = await fetch(`${baseUrl}/api/exams/exam-os-final/performance-report.pdf`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'ExamGuard',
      Authorization: `Bearer ${teacherToken}`,
    },
    body: JSON.stringify({
      graphs: { histogram: validPng, leaderboard: validPng, radar: validPng, scatter: validPng },
    }),
  });
  assert.equal(pdfHttpRes.status, 200);
  assert.match(pdfHttpRes.headers.get('content-type') || '', /application\/pdf/);
  const pdfBuf = Buffer.from(await pdfHttpRes.arrayBuffer());
  assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(pdfBuf.length > 1000);

  const badPdfRes = await apiReq(baseUrl, '/api/exams/exam-os-final/performance-report.pdf', {
    method: 'POST',
    token: teacherToken,
    body: { graphs: { histogram: 'not-a-png', leaderboard: validPng, radar: validPng, scatter: validPng } },
  });
  assert.equal(badPdfRes.status, 400);

  // Clean up test registered users & CSV test batch/records
  const dbFinal = getDb();
  const createdBatch = dbFinal.batches.find((b) => b.name === testBatchName);
  dbFinal.users = dbFinal.users.filter(
    (u) =>
      u.id !== teacherReg.json.user.id &&
      u.id !== studentReg.json.user.id &&
      u.email !== csvStudentEmail
  );
  dbFinal.batchMembers = dbFinal.batchMembers.filter(
    (bm) =>
      bm.userId !== studentReg.json.user.id &&
      bm.userId !== importedStudent.userId &&
      (!createdBatch || bm.batchId !== createdBatch.id)
  );
  if (createdBatch) {
    dbFinal.batches = dbFinal.batches.filter((b) => b.id !== createdBatch.id);
    dbFinal.examAssignments = dbFinal.examAssignments.filter((ea) => ea.batchId !== createdBatch.id);
  }
  dbFinal.accommodations = dbFinal.accommodations.filter((ac) => ac.userId !== importedStudent.userId);
  persistDb();
});

