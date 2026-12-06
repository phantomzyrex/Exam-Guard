import http from 'k6/http';
import { check, sleep } from 'k6';

/**
 * ExamGuard Load Test (k6)
 * Simulates 300 concurrent candidates authenticating, starting/resuming an exam,
 * autosaving answers, and logging periodic proctor events.
 *
 * Run:
 *   BASE_URL=http://localhost:3000 k6 run tests/load/k6-examguard.js
 */
export const options = {
  stages: [
    { duration: '20s', target: 100 },
    { duration: '40s', target: 300 },
    { duration: '30s', target: 300 },
    { duration: '15s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<350'],
    http_req_failed: ['rate<0.02'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

export default function () {
  const studentIdx = ((__VU - 1) % 10) + 1;
  const email = `student${studentIdx}@examguard.edu`;

  const loginRes = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email, password: 'Student@1234' }),
    { headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ExamGuard' } }
  );

  const okLogin = check(loginRes, { 'login 200': (r) => r.status === 200 });
  if (!okLogin) {
    sleep(1);
    return;
  }

  const token = loginRes.json('accessToken');
  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    'X-Requested-With': 'ExamGuard',
  };

  const examsRes = http.get(`${BASE_URL}/api/student/exams`, { headers: authHeaders });
  check(examsRes, { 'student exams 200': (r) => r.status === 200 });

  const startRes = http.post(
    `${BASE_URL}/api/exams/exam-dsa-live/start`,
    JSON.stringify({
      consentAccepted: true,
      systemCheck: {
        browserSupported: true,
        networkOnline: true,
        fullscreenSupported: true,
        webcamReady: true,
        micReady: true,
        checkedAt: new Date().toISOString(),
      },
    }),
    { headers: authHeaders }
  );

  if (startRes.status === 200 || startRes.status === 201) {
    const attemptId = startRes.json('attemptId');
    const paperRes = attemptId
      ? http.get(`${BASE_URL}/api/attempts/${attemptId}`, { headers: authHeaders })
      : null;
    const firstQ = paperRes ? paperRes.json('paper.questions.0.questionId') : null;

    if (attemptId && firstQ) {
      const saveRes = http.put(
        `${BASE_URL}/api/attempts/${attemptId}/answers/${firstQ}`,
        JSON.stringify({
          response: { optionId: 'a' },
          markedForReview: false,
          timeSpentDeltaMs: 2500,
        }),
        { headers: authHeaders }
      );
      check(saveRes, { 'autosave 200': (r) => r.status === 200 });

      const evRes = http.post(
        `${BASE_URL}/api/attempts/${attemptId}/proctor-events`,
        JSON.stringify({ type: 'WINDOW_BLUR', metadata: { source: 'k6-load-test' } }),
        { headers: authHeaders }
      );
      check(evRes, { 'proctor event 201': (r) => r.status === 201 });
    }
  }

  sleep(2);
}
