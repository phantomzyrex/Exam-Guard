import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeQuestionResponse } from './grading';
import { generateFrozenPaper, seededShuffle } from './shuffle';
import { calculateRiskScore } from './risk';
import { computeAttemptTimer } from './timer';
import { detectWrongAnswerSimilarity } from './similarity';
import { evaluateMathExpression } from './calculator';
import { PROCTOR_PRESETS } from './constants';
import type { Exam, Question } from './types';

test('gradeQuestionResponse grades SINGLE_MCQ with positive and negative marking', () => {
  const q = {
    type: 'SINGLE_MCQ' as const,
    correctAnswer: { optionId: 'b' },
    marks: 4,
    negativeMarks: 1,
  };
  assert.equal(gradeQuestionResponse(q, { optionId: 'b' }).awardedMarks, 4);
  assert.equal(gradeQuestionResponse(q, { optionId: 'a' }).awardedMarks, -1);
  assert.equal(gradeQuestionResponse(q, null).awardedMarks, 0);
});

test('gradeQuestionResponse grades MULTI_MCQ with partial credit and penalty', () => {
  const q = {
    type: 'MULTI_MCQ' as const,
    correctAnswer: { optionIds: ['a', 'c'] },
    marks: 4,
    negativeMarks: 1,
  };
  assert.equal(gradeQuestionResponse(q, { optionIds: ['a', 'c'] }).awardedMarks, 4);
  assert.equal(gradeQuestionResponse(q, { optionIds: ['a'] }).awardedMarks, 2);
  assert.equal(gradeQuestionResponse(q, { optionIds: ['a', 'b'] }).awardedMarks, 1);
  assert.equal(gradeQuestionResponse(q, { optionIds: ['b', 'd'] }).awardedMarks, -1);
});

test('gradeQuestionResponse grades TRUE_FALSE, NUMERIC tolerance, SHORT_TEXT, and ESSAY', () => {
  const tf = { type: 'TRUE_FALSE' as const, correctAnswer: { booleanValue: true }, marks: 2, negativeMarks: 0.5 };
  assert.equal(gradeQuestionResponse(tf, { booleanValue: true }).awardedMarks, 2);
  assert.equal(gradeQuestionResponse(tf, { booleanValue: false }).awardedMarks, -0.5);

  const num = {
    type: 'NUMERIC' as const,
    correctAnswer: { numericValue: 9.81, tolerance: 0.05 },
    marks: 5,
    negativeMarks: 0,
  };
  assert.equal(gradeQuestionResponse(num, { numericValue: 9.84 }).awardedMarks, 5);
  assert.equal(gradeQuestionResponse(num, { numericValue: 9.7 }).awardedMarks, 0);

  const shortExact = {
    type: 'SHORT_TEXT' as const,
    correctAnswer: { acceptedTexts: ['Binary Search'], caseSensitive: false },
    marks: 3,
    negativeMarks: 0,
  };
  assert.equal(gradeQuestionResponse(shortExact, { textValue: '  binary search ' }).awardedMarks, 3);

  const shortKeywords = {
    type: 'SHORT_TEXT' as const,
    correctAnswer: { keywords: ['deadlock', 'mutex'], caseSensitive: false },
    marks: 4,
    negativeMarks: 0,
  };
  assert.equal(gradeQuestionResponse(shortKeywords, { textValue: 'A mutex can prevent race conditions' }).awardedMarks, 2);
  assert.equal(gradeQuestionResponse(shortKeywords, { textValue: 'Deadlock occurs with improper mutex lock ordering' }).awardedMarks, 4);

  const essay = { type: 'ESSAY' as const, correctAnswer: { rubric: 'Cover CAP theorem' }, marks: 10, negativeMarks: 0 };
  const essayRes = gradeQuestionResponse(essay, { textValue: 'Distributed systems trade consistency...' });
  assert.equal(essayRes.awardedMarks, null);
  assert.equal(essayRes.autoGraded, false);
});

test('seededShuffle and generateFrozenPaper are deterministic per seed and strip answers', () => {
  const arr = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'];
  assert.deepEqual(seededShuffle(arr, 'seed-alpha'), seededShuffle(arr, 'seed-alpha'));
  assert.notDeepEqual(seededShuffle(arr, 'seed-alpha'), seededShuffle(arr, 'seed-beta'));

  const bank: Question[] = Array.from({ length: 6 }, (_, i) => ({
    id: `q-${i + 1}`,
    authorId: 't1',
    type: 'SINGLE_MCQ',
    text: `Question ${i + 1}`,
    imageKey: null,
    options: [
      { id: 'a', text: 'Option A' },
      { id: 'b', text: 'Option B' },
      { id: 'c', text: 'Option C' },
      { id: 'd', text: 'Option D' },
    ],
    correctAnswer: { optionId: 'a' },
    marks: 2,
    negativeMarks: 0.5,
    difficulty: i < 3 ? 'EASY' : 'MEDIUM',
    subject: 'Algorithms',
    tags: ['sorting'],
    explanation: 'Secret explanation',
    isArchived: false,
    createdAt: new Date().toISOString(),
  }));

  const exam: Exam = {
    id: 'ex-1',
    ownerId: 't1',
    title: 'Algo Quiz',
    subject: 'Algorithms',
    instructions: '',
    accessCode: null,
    startsAt: new Date(Date.now() - 60000).toISOString(),
    endsAt: new Date(Date.now() + 3600000).toISOString(),
    durationMinutes: 30,
    maxAttempts: 1,
    passPercent: 50,
    resultPolicy: 'MANUAL_RELEASE',
    resultsReleased: false,
    showAnswersAfterResult: true,
    showExplanationsAfterResult: true,
    shuffleQuestions: true,
    shuffleOptions: true,
    status: 'PUBLISHED',
    proctorConfig: PROCTOR_PRESETS.MEDIUM,
    sections: [
      {
        id: 'sec-1',
        examId: 'ex-1',
        title: 'Core',
        order: 0,
        timeLimitMinutes: null,
        allowBack: true,
        questions: [
          { id: 'eq-1', sectionId: 'sec-1', questionId: null, pool: { tags: ['sorting'], count: 4 }, marksOverride: null, order: 0 },
        ],
      },
    ],
    createdAt: new Date().toISOString(),
  };

  const p1a = generateFrozenPaper(exam, bank, 'student-1-seed');
  const p1b = generateFrozenPaper(exam, bank, 'student-1-seed');
  const p2 = generateFrozenPaper(exam, bank, 'student-2-seed');

  assert.deepEqual(p1a.questions.map((q) => q.questionId), p1b.questions.map((q) => q.questionId));
  assert.deepEqual(p1a.questions[0].options, p1b.questions[0].options);
  assert.equal(p1a.questions.length, 4);
  assert.equal('correctAnswer' in p1a.questions[0], false);
  assert.equal('explanation' in p1a.questions[0], false);
  // Different students get different question or option ordering
  const sameOrder =
    JSON.stringify(p1a.questions.map((q) => [q.questionId, q.options.map((o) => o.id)])) ===
    JSON.stringify(p2.questions.map((q) => [q.questionId, q.options.map((o) => o.id)]));
  assert.equal(sameOrder, false);
});

test('calculateRiskScore escalates with high severity and repeated violations', () => {
  const clean = calculateRiskScore([]);
  assert.equal(clean.score, 0);
  assert.equal(clean.tier, 'LOW');

  const moderate = calculateRiskScore([{ type: 'TAB_SWITCH', confidence: 1 }, { type: 'WINDOW_BLUR', confidence: 0.9 }]);
  assert.ok(moderate.score > 20 && moderate.score < 60);
  assert.equal(moderate.violationCount, 2);

  const high = calculateRiskScore([
    { type: 'MULTIPLE_FACES', confidence: 0.95 },
    { type: 'TAB_SWITCH', confidence: 1 },
    { type: 'TAB_SWITCH', confidence: 1 },
    { type: 'FULLSCREEN_EXIT', confidence: 1 },
    { type: 'CAMERA_REVOKED', confidence: 1 },
  ]);
  assert.equal(high.tier, 'HIGH');
  assert.ok(high.score >= 55);
  assert.equal(high.contributions[0].count >= 1, true);
});

test('computeAttemptTimer accounts for accommodations, pauses, proctor extensions, and grace window', () => {
  const startedAt = '2026-12-06T10:00:00.000Z';
  const now = new Date('2026-12-06T10:30:00.000Z').getTime();

  // 60m + 25% accommodation = 75m + 5m paused + 10m proctor extra = 90m total -> 60m remaining at +30m
  const result = computeAttemptTimer(
    {
      startedAt,
      durationMinutes: 60,
      extraTimePercent: 25,
      pausedMs: 5 * 60_000,
      extraMs: 10 * 60_000,
      pausedAt: null,
      status: 'ACTIVE',
    },
    now,
    15
  );
  assert.equal(result.remainingMs, 60 * 60_000);
  assert.equal(result.isExpired, false);
  assert.equal(result.isWithinGraceWindow, true);

  // Check grace window rejection past deadline + 15s
  const deadlineMs = new Date(result.deadlineAt).getTime();
  const insideGrace = computeAttemptTimer(
    { startedAt, durationMinutes: 60, extraTimePercent: 25, pausedMs: 5 * 60_000, extraMs: 10 * 60_000, pausedAt: null, status: 'ACTIVE' },
    deadlineMs + 10_000,
    15
  );
  assert.equal(insideGrace.isExpired, true);
  assert.equal(insideGrace.isWithinGraceWindow, true);

  const pastGrace = computeAttemptTimer(
    { startedAt, durationMinutes: 60, extraTimePercent: 25, pausedMs: 5 * 60_000, extraMs: 10 * 60_000, pausedAt: null, status: 'ACTIVE' },
    deadlineMs + 20_000,
    15
  );
  assert.equal(pastGrace.isWithinGraceWindow, false);
});

test('detectWrongAnswerSimilarity flags identical wrong answer pairs with caveats', () => {
  const pairs = detectWrongAnswerSimilarity(
    [
      { attemptId: 'a1', userId: 'u1', studentName: 'Alice', wrongAnswers: { q1: 'opt-d', q2: 'opt-b', q3: '42' } },
      { attemptId: 'a2', userId: 'u2', studentName: 'Bob', wrongAnswers: { q1: 'opt-d', q2: 'opt-b', q3: '42' } },
      { attemptId: 'a3', userId: 'u3', studentName: 'Cara', wrongAnswers: { q1: 'opt-c', q4: 'opt-a' } },
    ],
    { minIdenticalWrong: 2, minSimilarityScore: 0.5 }
  );
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].identicalWrongCount, 3);
  assert.equal(pairs[0].jaccardWrongIndex, 1);
  assert.match(pairs[0].caveat, /Indicator only/i);
});

test('evaluateMathExpression evaluates scientific expressions safely without eval', () => {
  const r1 = evaluateMathExpression('sqrt(144) + 2^3');
  assert.equal(r1.ok, true);
  if (r1.ok) assert.equal(r1.value, 20);

  const r2 = evaluateMathExpression('2(3 + 4) - 10 / 2');
  assert.equal(r2.ok, true);
  if (r2.ok) assert.equal(r2.value, 9);

  const r3 = evaluateMathExpression('log2(1024) + log(100)');
  assert.equal(r3.ok, true);
  if (r3.ok) assert.equal(r3.value, 12);

  const r4 = evaluateMathExpression('sin(pi / 2) + cos(0)');
  assert.equal(r4.ok, true);
  if (r4.ok) assert.ok(Math.abs(r4.value - 2) < 1e-9);

  const divZero = evaluateMathExpression('5 / (2 - 2)');
  assert.equal(divZero.ok, false);

  const unsafe = evaluateMathExpression('process.exit(1)');
  assert.equal(unsafe.ok, false);
});

