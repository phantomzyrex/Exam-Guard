import { detectWrongAnswerSimilarity, type StudentWrongAnswerProfile } from '../../src/shared/similarity.ts';
import { getRiskTier } from '../../src/shared/constants.ts';
import type { Answer, Attempt, Exam, Question } from '../../src/shared/types.ts';
import { getDb } from '../db/store.ts';
import { getMediaStorageBytes } from '../utils/storage.ts';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function median(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function stddev(values: number[], avg: number): number {
  if (values.length <= 1) return 0;
  const variance = values.reduce((acc, v) => acc + (v - avg) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

export function computeExamAnalytics(examId: string) {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === examId);
  if (!exam) return null;

  const allAttempts = db.attempts.filter((a) => a.examId === examId);
  const completed = allAttempts.filter((a) => a.status === 'SUBMITTED' || a.status === 'AUTO_SUBMITTED' || a.status === 'TERMINATED');

  const percentages = completed
    .map((a) => (a.maxScore > 0 && a.score !== null ? (a.score / a.maxScore) * 100 : 0))
    .sort((a, b) => a - b);

  const rawScores = completed.map((a) => a.score ?? 0).sort((a, b) => a - b);
  const meanPct = percentages.length ? percentages.reduce((s, v) => s + v, 0) / percentages.length : 0;
  const meanRaw = rawScores.length ? rawScores.reduce((s, v) => s + v, 0) / rawScores.length : 0;
  const passedCount = percentages.filter((p) => p >= exam.passPercent).length;

  const avgTimeMinutes = completed.length
    ? completed.reduce((acc, a) => {
        const end = a.submittedAt ? new Date(a.submittedAt).getTime() : Date.now();
        const dur = Math.max(1, (end - new Date(a.startedAt).getTime() - a.pausedMs) / 60_000);
        return acc + dur;
      }, 0) / completed.length
    : 0;

  // Score distribution histogram (10% buckets)
  const buckets = Array.from({ length: 10 }, (_, idx) => ({
    range: `${idx * 10}-${idx === 9 ? 100 : (idx + 1) * 10 - 1}%`,
    min: idx * 10,
    max: idx === 9 ? 100 : (idx + 1) * 10,
    count: 0,
  }));
  for (const pct of percentages) {
    const idx = Math.min(9, Math.max(0, Math.floor(pct / 10)));
    buckets[idx].count++;
  }

  // Section-wise performance
  const sectionStats = exam.sections.map((sec) => {
    let earnedSum = 0;
    let maxSum = 0;
    for (const att of completed) {
      const secQs = att.paperJson.questions.filter((q) => q.sectionId === sec.id);
      for (const fq of secQs) {
        maxSum += fq.marks;
        const ans = db.answers.find((a) => a.attemptId === att.id && a.questionId === fq.questionId);
        earnedSum += Math.max(0, ans?.awardedMarks ?? 0);
      }
    }
    return {
      sectionId: sec.id,
      title: sec.title,
      avgPercent: maxSum > 0 ? round2((earnedSum / maxSum) * 100) : 0,
      maxMarksPerAttempt: completed[0]?.paperJson.questions
        .filter((q) => q.sectionId === sec.id)
        .reduce((s, q) => s + q.marks, 0) ?? 0,
    };
  });

  return {
    examId: exam.id,
    examTitle: exam.title,
    totalAttempts: allAttempts.length,
    completedAttempts: completed.length,
    activeAttempts: allAttempts.filter((a) => a.status === 'ACTIVE' || a.status === 'PAUSED').length,
    completionRate: allAttempts.length > 0 ? round2((completed.length / allAttempts.length) * 100) : 0,
    passRate: completed.length > 0 ? round2((passedCount / completed.length) * 100) : 0,
    passPercentThreshold: exam.passPercent,
    meanScore: round2(meanRaw),
    meanPercent: round2(meanPct),
    medianPercent: round2(median(percentages)),
    stdDevPercent: round2(stddev(percentages, meanPct)),
    highestPercent: percentages.length ? round2(percentages[percentages.length - 1]) : 0,
    lowestPercent: percentages.length ? round2(percentages[0]) : 0,
    avgTimeMinutes: round2(avgTimeMinutes),
    histogram: buckets,
    sectionPerformance: sectionStats,
  };
}

export function computeQuestionAnalytics(examId: string) {
  const db = getDb();
  const completed = db.attempts
    .filter((a) => a.examId === examId && (a.status === 'SUBMITTED' || a.status === 'AUTO_SUBMITTED' || a.status === 'TERMINATED'))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

  if (completed.length === 0) return [];

  // Top 27% vs bottom 27% for psychometric discrimination index
  const groupSize = Math.max(1, Math.round(completed.length * 0.27));
  const topIds = new Set(completed.slice(0, groupSize).map((a) => a.id));
  const bottomIds = new Set(completed.slice(-groupSize).map((a) => a.id));

  const qIds = new Set<string>();
  completed.forEach((a) => a.paperJson.questions.forEach((q) => qIds.add(q.questionId)));

  const qById = new Map(db.questions.map((q) => [q.id, q]));

  return Array.from(qIds).map((qId) => {
    const q = qById.get(qId);
    const relevantAttempts = completed.filter((a) => a.paperJson.questions.some((fq) => fq.questionId === qId));
    const answers = relevantAttempts
      .map((a) => db.answers.find((ans) => ans.attemptId === a.id && ans.questionId === qId))
      .filter((x): x is Answer => Boolean(x));

    const maxMarks = q?.marks ?? 4;
    const correctCount = answers.filter((a) => (a.awardedMarks ?? 0) >= maxMarks * 0.99).length;
    const skippedCount = answers.filter((a) => !a.response).length;
    const avgTimeSec = answers.length ? answers.reduce((s, a) => s + a.timeSpentMs, 0) / answers.length / 1000 : 0;

    const topCorrect = answers.filter((a) => topIds.has(a.attemptId) && (a.awardedMarks ?? 0) >= maxMarks * 0.99).length;
    const bottomCorrect = answers.filter((a) => bottomIds.has(a.attemptId) && (a.awardedMarks ?? 0) >= maxMarks * 0.99).length;
    const discriminationIndex = round2((topCorrect - bottomCorrect) / groupSize);

    // Option selection distribution for MCQs
    const optionDistribution: Array<{ optionId: string; text: string; count: number; isCorrect: boolean }> = [];
    if (q && (q.type === 'SINGLE_MCQ' || q.type === 'MULTI_MCQ')) {
      for (const opt of q.options) {
        const count = answers.filter((a) => {
          if (!a.response) return false;
          if (q.type === 'SINGLE_MCQ') return a.response.optionId === opt.id;
          return a.response.optionIds?.includes(opt.id) ?? false;
        }).length;
        const isCorrect =
          q.type === 'SINGLE_MCQ'
            ? q.correctAnswer.optionId === opt.id
            : q.correctAnswer.optionIds?.includes(opt.id) ?? false;
        optionDistribution.push({ optionId: opt.id, text: opt.text, count, isCorrect });
      }
    }

    return {
      questionId: qId,
      text: q?.text ?? 'Deleted question',
      type: q?.type ?? 'SINGLE_MCQ',
      difficulty: q?.difficulty ?? 'MEDIUM',
      subject: q?.subject ?? 'General',
      attemptsCount: relevantAttempts.length,
      difficultyIndex: relevantAttempts.length ? round2((correctCount / relevantAttempts.length) * 100) : 0,
      discriminationIndex,
      skipRate: relevantAttempts.length ? round2((skippedCount / relevantAttempts.length) * 100) : 0,
      avgTimeSec: round2(avgTimeSec),
      optionDistribution,
    };
  });
}

export function computeIntegrityAnalytics(examId: string) {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === examId);
  const attempts = db.attempts.filter((a) => a.examId === examId);
  const attemptIds = new Set(attempts.map((a) => a.id));
  const events = db.proctorEvents.filter((e) => attemptIds.has(e.attemptId));

  const byTypeMap = new Map<string, number>();
  for (const ev of events) {
    byTypeMap.set(ev.type, (byTypeMap.get(ev.type) ?? 0) + 1);
  }

  const riskDistribution = { LOW: 0, MEDIUM: 0, HIGH: 0 };
  for (const a of attempts) {
    riskDistribution[getRiskTier(a.riskScore)]++;
  }

  // Time-of-exam violation heatmap (6 equal time segments across exam duration)
  const durationMin = exam?.durationMinutes ?? 60;
  const binCount = 6;
  const binSizeMin = Math.max(1, Math.ceil(durationMin / binCount));
  const heatmap = Array.from({ length: binCount }, (_, idx) => ({
    window: `${idx * binSizeMin}–${(idx + 1) * binSizeMin}m`,
    events: 0,
    highSeverity: 0,
  }));

  const attemptById = new Map(attempts.map((a) => [a.id, a]));
  for (const ev of events) {
    const att = attemptById.get(ev.attemptId);
    if (!att) continue;
    const elapsedMin = Math.max(0, (new Date(ev.createdAt).getTime() - new Date(att.startedAt).getTime()) / 60_000);
    const binIdx = Math.min(binCount - 1, Math.floor(elapsedMin / binSizeMin));
    heatmap[binIdx].events++;
    if (ev.severity === 'HIGH') heatmap[binIdx].highSeverity++;
  }

  const flaggedAttempts = attempts
    .filter((a) => a.riskScore >= 25 || a.reviewStatus === 'SUSPICIOUS' || a.reviewStatus === 'INVALIDATED')
    .map((a) => {
      const student = db.users.find((u) => u.id === a.userId);
      return {
        attemptId: a.id,
        studentName: student?.name ?? 'Unknown',
        studentEmail: student?.email ?? '',
        riskScore: a.riskScore,
        violationCount: a.violationCount,
        reviewStatus: a.reviewStatus,
        status: a.status,
      };
    })
    .sort((a, b) => b.riskScore - a.riskScore);

  return {
    totalEvents: events.length,
    violationsByType: Array.from(byTypeMap.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count),
    riskDistribution: [
      { tier: 'LOW', count: riskDistribution.LOW },
      { tier: 'MEDIUM', count: riskDistribution.MEDIUM },
      { tier: 'HIGH', count: riskDistribution.HIGH },
    ],
    timeHeatmap: heatmap,
    flaggedAttempts,
  };
}

export function computeExamSimilarity(examId: string) {
  const db = getDb();
  const attempts = db.attempts.filter(
    (a) => a.examId === examId && (a.status === 'SUBMITTED' || a.status === 'AUTO_SUBMITTED' || a.status === 'TERMINATED')
  );
  const qById = new Map(db.questions.map((q) => [q.id, q]));

  const profiles: StudentWrongAnswerProfile[] = attempts.map((att) => {
    const student = db.users.find((u) => u.id === att.userId);
    const wrongAnswers: Record<string, string> = {};
    const attAnswers = db.answers.filter((a) => a.attemptId === att.id);

    for (const ans of attAnswers) {
      const q = qById.get(ans.questionId);
      if (!q || q.type === 'ESSAY' || !ans.response) continue;
      if ((ans.awardedMarks ?? 0) < q.marks) {
        if (q.type === 'SINGLE_MCQ' && ans.response.optionId) {
          wrongAnswers[q.id] = `opt:${ans.response.optionId}`;
        } else if (q.type === 'MULTI_MCQ' && ans.response.optionIds?.length) {
          wrongAnswers[q.id] = `opts:${[...ans.response.optionIds].sort().join(',')}`;
        } else if (q.type === 'TRUE_FALSE' && typeof ans.response.booleanValue === 'boolean') {
          wrongAnswers[q.id] = `bool:${ans.response.booleanValue}`;
        } else if (q.type === 'NUMERIC' && ans.response.numericValue !== null && ans.response.numericValue !== undefined) {
          wrongAnswers[q.id] = `num:${ans.response.numericValue}`;
        } else if (q.type === 'SHORT_TEXT' && ans.response.textValue?.trim()) {
          wrongAnswers[q.id] = `txt:${ans.response.textValue.trim().toLowerCase()}`;
        }
      }
    }

    return {
      attemptId: att.id,
      userId: att.userId,
      studentName: student?.name ?? 'Unknown',
      wrongAnswers,
    };
  });

  return {
    method: 'Wrong-Answer Jaccard Index across objective items where both students chose the exact same incorrect answer.',
    caveat:
      'High wrong-answer similarity is strictly an investigative indicator, never standalone proof of misconduct. Strong MCQ distractors or common classroom misconceptions frequently cause independent students to select the same wrong option.',
    pairs: detectWrongAnswerSimilarity(profiles, { minIdenticalWrong: 2, minSimilarityScore: 0.4 }),
  };
}

export function computeStudentPerformance(userId: string) {
  const db = getDb();
  const attempts = db.attempts
    .filter((a) => a.userId === userId && (a.status === 'SUBMITTED' || a.status === 'AUTO_SUBMITTED' || a.status === 'TERMINATED'))
    .sort((a, b) => new Date(a.submittedAt ?? a.startedAt).getTime() - new Date(b.submittedAt ?? b.startedAt).getTime());

  const trend = attempts.map((a) => {
    const exam = db.exams.find((e) => e.id === a.examId);
    const pct = a.maxScore > 0 && a.score !== null ? round2((a.score / a.maxScore) * 100) : 0;
    return {
      attemptId: a.id,
      examId: a.examId,
      examTitle: exam?.title ?? 'Exam',
      date: a.submittedAt ?? a.startedAt,
      score: a.score ?? 0,
      maxScore: a.maxScore,
      percent: pct,
      passed: pct >= (exam?.passPercent ?? 50),
    };
  });

  const topicMap = new Map<string, { earned: number; possible: number; questions: number }>();
  const qById = new Map(db.questions.map((q) => [q.id, q]));

  for (const att of attempts) {
    const exam = db.exams.find((e) => e.id === att.examId);
    if (!exam?.resultsReleased) continue;
    for (const fq of att.paperJson.questions) {
      const ans = db.answers.find((a) => a.attemptId === att.id && a.questionId === fq.questionId);
      const q = qById.get(fq.questionId);
      const topics = q?.tags?.length ? q.tags : [fq.subject];
      for (const topic of topics) {
        const cur = topicMap.get(topic) ?? { earned: 0, possible: 0, questions: 0 };
        cur.earned += Math.max(0, ans?.awardedMarks ?? 0);
        cur.possible += fq.marks;
        cur.questions += 1;
        topicMap.set(topic, cur);
      }
    }
  }

  const topics = Array.from(topicMap.entries())
    .map(([topic, stats]) => ({
      topic,
      accuracy: stats.possible > 0 ? round2((stats.earned / stats.possible) * 100) : 0,
      questionsAttempted: stats.questions,
    }))
    .sort((a, b) => b.accuracy - a.accuracy);

  return {
    completedExams: trend.length,
    averagePercent: trend.length ? round2(trend.reduce((s, t) => s + t.percent, 0) / trend.length) : 0,
    trend,
    strengths: topics.filter((t) => t.accuracy >= 70).slice(0, 5),
    weaknesses: [...topics].reverse().filter((t) => t.accuracy < 70).slice(0, 5),
    allTopics: topics,
  };
}

export function computeAdminAnalytics() {
  const db = getDb();
  const activeExams = db.exams.filter((e) => e.status === 'PUBLISHED');
  const concurrentAttempts = db.attempts.filter((a) => a.status === 'ACTIVE' || a.status === 'PAUSED');
  const roleBreakdown = ['ADMIN', 'TEACHER', 'PROCTOR', 'STUDENT'].map((role) => ({
    role,
    count: db.users.filter((u) => u.role === role).length,
  }));

  let seededSnapshotBytes = 0;
  for (const snap of db.snapshots) {
    if (snap.url.startsWith('/src/assets/')) {
      seededSnapshotBytes += 28_400; // Approximate compressed JPEG footprint per seeded snapshot
    }
  }

  return {
    totalUsers: db.users.length,
    totalBatches: db.batches.length,
    totalQuestions: db.questions.filter((q) => !q.isArchived).length,
    totalExams: db.exams.length,
    activeExamsCount: activeExams.length,
    concurrentAttemptsCount: concurrentAttempts.length,
    totalAttempts: db.attempts.length,
    totalProctorEvents: db.proctorEvents.length,
    totalSnapshots: db.snapshots.length,
    storageBytes: getMediaStorageBytes() + seededSnapshotBytes,
    retentionDays: db.settings.retentionDays,
    roleBreakdown,
  };
}

export interface PerformanceReportDataset {
  institutionName: string;
  generatedAt: string;
  exam: {
    id: string;
    title: string;
    subject: string;
    passPercent: number;
    durationMinutes: number;
  };
  summary: {
    totalStudents: number;
    completedCount: number;
    meanPercent: number;
    medianPercent: number;
    passRate: number;
    highestPercent: number;
    lowestPercent: number;
    avgTimeMinutes: number;
  };
  histogram: Array<{ range: string; count: number }>;
  studentLeaderboard: Array<{
    studentName: string;
    studentEmail: string;
    score: number;
    maxScore: number;
    percent: number;
    passed: boolean;
    timeMinutes: number;
    riskScore: number;
    riskTier: 'LOW' | 'MEDIUM' | 'HIGH';
    violationCount: number;
    status: string;
  }>;
  topicMastery: Array<{
    label: string;
    avgPercent: number;
    questionCount: number;
  }>;
  scatterPoints: Array<{
    studentName: string;
    initials: string;
    timeMinutes: number;
    percent: number;
    riskScore: number;
    riskTier: 'LOW' | 'MEDIUM' | 'HIGH';
  }>;
}

export function computePerformanceReportDataset(examId: string): PerformanceReportDataset | null {
  const db = getDb();
  const isAll = examId === 'ALL';
  const exam = isAll ? null : db.exams.find((e) => e.id === examId);
  if (!isAll && !exam) return null;

  const targetAttempts = db.attempts.filter((a) => (isAll ? true : a.examId === examId));
  const completedAttempts = targetAttempts.filter(
    (a) => a.status === 'SUBMITTED' || a.status === 'AUTO_SUBMITTED' || a.status === 'TERMINATED'
  );
  // Fall back to all attempts (including active ones) if none are finalized yet so live exams still render real data
  const scoredPool = completedAttempts.length > 0 ? completedAttempts : targetAttempts;
  const passThreshold = exam?.passPercent ?? 50;

  const examById = new Map(db.exams.map((e) => [e.id, e]));
  const userById = new Map(db.users.map((u) => [u.id, u]));
  const qById = new Map(db.questions.map((q) => [q.id, q]));

  // Aggregate per student (best/latest attempt for selected exam, or mean across exams if ALL)
  const byStudent = new Map<
    string,
    {
      studentName: string;
      studentEmail: string;
      scoreSum: number;
      maxScoreSum: number;
      timeSum: number;
      riskMax: number;
      violationsSum: number;
      count: number;
      latestStatus: string;
      anyInvalidated: boolean;
    }
  >();

  for (const att of scoredPool) {
    const user = userById.get(att.userId);
    const name = user?.name ?? 'Unknown Student';
    const email = user?.email ?? '';
    const endMs = att.submittedAt ? new Date(att.submittedAt).getTime() : Date.now();
    const durationMin = Math.max(1, round2((endMs - new Date(att.startedAt).getTime() - att.pausedMs) / 60_000));
    const maxScore = Math.max(1, att.maxScore || att.paperJson.maxScore || 1);
    const earned = att.score ?? db.answers
      .filter((a) => a.attemptId === att.id)
      .reduce((s, a) => s + Math.max(0, a.awardedMarks ?? 0), 0);

    const existing = byStudent.get(att.userId);
    if (!existing) {
      byStudent.set(att.userId, {
        studentName: name,
        studentEmail: email,
        scoreSum: Math.max(0, earned),
        maxScoreSum: maxScore,
        timeSum: durationMin,
        riskMax: att.riskScore,
        violationsSum: att.violationCount,
        count: 1,
        latestStatus: att.status,
        anyInvalidated: att.reviewStatus === 'INVALIDATED',
      });
    } else {
      existing.scoreSum += Math.max(0, earned);
      existing.maxScoreSum += maxScore;
      existing.timeSum += durationMin;
      existing.riskMax = Math.max(existing.riskMax, att.riskScore);
      existing.violationsSum += att.violationCount;
      existing.count += 1;
      existing.latestStatus = att.status;
      if (att.reviewStatus === 'INVALIDATED') existing.anyInvalidated = true;
    }
  }

  const studentLeaderboard = Array.from(byStudent.values())
    .map((s) => {
      const pct = s.maxScoreSum > 0 ? round2((s.scoreSum / s.maxScoreSum) * 100) : 0;
      return {
        studentName: s.studentName,
        studentEmail: s.studentEmail,
        score: round2(s.scoreSum),
        maxScore: round2(s.maxScoreSum),
        percent: pct,
        passed: pct >= passThreshold && !s.anyInvalidated,
        timeMinutes: round2(s.timeSum / s.count),
        riskScore: s.riskMax,
        riskTier: getRiskTier(s.riskMax),
        violationCount: s.violationsSum,
        status: s.latestStatus,
      };
    })
    .sort((a, b) => b.percent - a.percent || a.timeMinutes - b.timeMinutes);

  const sortedPcts = studentLeaderboard.map((s) => s.percent).sort((a, b) => a - b);
  const meanPercent = sortedPcts.length
    ? round2(sortedPcts.reduce((acc, v) => acc + v, 0) / sortedPcts.length)
    : 0;
  const passCount = studentLeaderboard.filter((s) => s.passed).length;
  const avgTimeMinutes = studentLeaderboard.length
    ? round2(studentLeaderboard.reduce((acc, s) => acc + s.timeMinutes, 0) / studentLeaderboard.length)
    : 0;

  // 10-bucket histogram
  const histogram = Array.from({ length: 10 }, (_, idx) => ({
    range: `${idx * 10}-${idx === 9 ? 100 : (idx + 1) * 10 - 1}%`,
    count: 0,
  }));
  for (const pct of sortedPcts) {
    const idx = Math.min(9, Math.max(0, Math.floor(pct / 10)));
    histogram[idx].count++;
  }

  // Topic & section mastery for Radar Chart (3 to 6 distinct competency axes)
  const masteryMap = new Map<string, { earned: number; possible: number; questions: number }>();
  for (const att of scoredPool) {
    for (const fq of att.paperJson.questions) {
      const ans = db.answers.find((a) => a.attemptId === att.id && a.questionId === fq.questionId);
      const q = qById.get(fq.questionId);
      const labels = q?.tags?.length ? [q.tags[0]] : [fq.sectionTitle || fq.subject];
      for (const rawLabel of labels) {
        const label = rawLabel
          .replace(/[-_]/g, ' ')
          .replace(/\b\w/g, (ch) => ch.toUpperCase());
        const cur = masteryMap.get(label) ?? { earned: 0, possible: 0, questions: 0 };
        cur.earned += Math.max(0, ans?.awardedMarks ?? 0);
        cur.possible += fq.marks;
        cur.questions += 1;
        masteryMap.set(label, cur);
      }
    }
  }

  let topicMastery = Array.from(masteryMap.entries())
    .map(([label, st]) => ({
      label,
      avgPercent: st.possible > 0 ? round2((st.earned / st.possible) * 100) : 0,
      questionCount: st.questions,
    }))
    .sort((a, b) => b.questionCount - a.questionCount)
    .slice(0, 6);

  // If fewer than 3 distinct topics, fall back to section averages so Radar polygon always has >=3 vertices
  if (topicMastery.length < 3 && exam) {
    const secFallback = computeExamAnalytics(exam.id)?.sectionPerformance ?? [];
    for (const sec of secFallback) {
      if (!topicMastery.some((t) => t.label.toLowerCase() === sec.title.toLowerCase())) {
        topicMastery.push({ label: sec.title, avgPercent: sec.avgPercent, questionCount: 1 });
      }
    }
  }

  const scatterPoints = studentLeaderboard.map((s) => {
    const parts = s.studentName.trim().split(/\s+/);
    const initials =
      parts.length >= 2
        ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
        : s.studentName.slice(0, 2).toUpperCase();
    return {
      studentName: s.studentName,
      initials,
      timeMinutes: s.timeMinutes,
      percent: s.percent,
      riskScore: s.riskScore,
      riskTier: s.riskTier,
    };
  });

  const avgDuration = isAll
    ? Math.round(
        Array.from(examById.values()).reduce((sum, e) => sum + e.durationMinutes, 0) /
          Math.max(1, examById.size)
      )
    : exam!.durationMinutes;

  return {
    institutionName: db.settings.institutionName,
    generatedAt: new Date().toISOString(),
    exam: {
      id: isAll ? 'ALL' : exam!.id,
      title: isAll ? 'All Examinations — Cohort Performance Summary' : exam!.title,
      subject: isAll ? 'All Subjects' : exam!.subject,
      passPercent: passThreshold,
      durationMinutes: avgDuration,
    },
    summary: {
      totalStudents: studentLeaderboard.length,
      completedCount: completedAttempts.length,
      meanPercent,
      medianPercent: round2(median(sortedPcts)),
      passRate: studentLeaderboard.length > 0 ? round2((passCount / studentLeaderboard.length) * 100) : 0,
      highestPercent: sortedPcts.length ? round2(sortedPcts[sortedPcts.length - 1]) : 0,
      lowestPercent: sortedPcts.length ? round2(sortedPcts[0]) : 0,
      avgTimeMinutes,
    },
    histogram,
    studentLeaderboard,
    topicMastery,
    scatterPoints,
  };
}

