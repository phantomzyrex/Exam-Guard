import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, AlertTriangle, ExternalLink, FileText } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiFetch, downloadAuthenticatedFile } from '../../lib/api';
import { AppShell } from '../../components/layout/AppShell';
import { Button, EmptyState, Select, SkeletonRows, Surface } from '../../components/ui/Primitives';
import { useUiStore } from '../../store/uiStore';
import { PerformancePdfModal } from './PerformancePdfModal';

interface ExamAnalyticsData {
  examId: string;
  examTitle: string;
  totalAttempts: number;
  completedAttempts: number;
  activeAttempts: number;
  completionRate: number;
  passRate: number;
  passPercentThreshold: number;
  meanScore: number;
  meanPercent: number;
  medianPercent: number;
  stdDevPercent: number;
  highestPercent: number;
  lowestPercent: number;
  avgTimeMinutes: number;
  histogram: Array<{ range: string; count: number }>;
  sectionPerformance: Array<{ sectionId: string; title: string; avgPercent: number; maxMarksPerAttempt: number }>;
}

interface QuestionAnalyticRow {
  questionId: string;
  text: string;
  type: string;
  difficulty: string;
  subject: string;
  attemptsCount: number;
  difficultyIndex: number;
  discriminationIndex: number;
  skipRate: number;
  avgTimeSec: number;
  optionDistribution: Array<{ optionId: string; text: string; count: number; isCorrect: boolean }>;
}

interface IntegrityAnalyticsData {
  totalEvents: number;
  violationsByType: Array<{ type: string; count: number }>;
  riskDistribution: Array<{ tier: string; count: number }>;
  timeHeatmap: Array<{ window: string; events: number; highSeverity: number }>;
  flaggedAttempts: Array<{
    attemptId: string;
    studentName: string;
    studentEmail: string;
    riskScore: number;
    violationCount: number;
    reviewStatus: string;
    status: string;
  }>;
}

interface SimilarityData {
  method: string;
  caveat: string;
  pairs: Array<{
    attemptA: string;
    attemptB: string;
    studentA: string;
    studentB: string;
    identicalWrongCount: number;
    unionWrongCount: number;
    jaccardWrongIndex: number;
    caveat: string;
  }>;
}

export function AnalyticsPage() {
  const addToast = useUiStore((s) => s.addToast);
  const [selectedExamId, setSelectedExamId] = useState('exam-os-final');
  const [tab, setTab] = useState<'OVERVIEW' | 'QUESTIONS' | 'INTEGRITY' | 'SIMILARITY'>('OVERVIEW');
  const [pdfModalOpen, setPdfModalOpen] = useState(false);

  const examsQuery = useQuery({
    queryKey: ['exams-list'],
    queryFn: () => apiFetch<{ exams: Array<{ id: string; title: string }> }>('/api/exams'),
  });

  const overviewQuery = useQuery({
    queryKey: ['analytics-overview', selectedExamId],
    queryFn: () => apiFetch<ExamAnalyticsData>(`/api/exams/${selectedExamId}/analytics`),
    enabled: Boolean(selectedExamId),
  });

  const qAnalyticsQuery = useQuery({
    queryKey: ['analytics-questions', selectedExamId],
    queryFn: () => apiFetch<{ questions: QuestionAnalyticRow[] }>(`/api/exams/${selectedExamId}/questions-analytics`),
    enabled: Boolean(selectedExamId) && tab === 'QUESTIONS',
  });

  const integrityQuery = useQuery({
    queryKey: ['analytics-integrity', selectedExamId],
    queryFn: () => apiFetch<IntegrityAnalyticsData>(`/api/exams/${selectedExamId}/integrity`),
    enabled: Boolean(selectedExamId) && tab === 'INTEGRITY',
  });

  const similarityQuery = useQuery({
    queryKey: ['analytics-similarity', selectedExamId],
    queryFn: () => apiFetch<SimilarityData>(`/api/exams/${selectedExamId}/similarity`),
    enabled: Boolean(selectedExamId) && tab === 'SIMILARITY',
  });

  const handleCsvExport = async () => {
    try {
      await downloadAuthenticatedFile(`/api/exams/${selectedExamId}/results.csv`, `examguard-results-${selectedExamId}.csv`);
      addToast({ title: 'Results CSV exported', variant: 'success' });
    } catch (err) {
      addToast({ title: 'Export failed', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    }
  };

  const ov = overviewQuery.data;

  return (
    <AppShell
      title="Exam & Integrity Analytics"
      breadcrumb="Analytics / Psychometrics & Proctoring"
      primaryAction={
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => setPdfModalOpen(true)}>
            <FileText className="w-4 h-4" />
            Performance PDF (4 Graphs)
          </Button>
          <Button variant="outline" size="sm" onClick={handleCsvExport}>
            <Download className="w-4 h-4" />
            Export CSV
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Controls */}
        <Surface className="p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="w-80">
            <Select
              aria-label="Select exam for analytics"
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
            >
              {(examsQuery.data?.exams ?? []).map((ex) => (
                <option key={ex.id} value={ex.id}>{ex.title}</option>
              ))}
            </Select>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {([
              ['OVERVIEW', 'Exam Overview'],
              ['QUESTIONS', 'Question Analytics'],
              ['INTEGRITY', 'Integrity Signals'],
              ['SIMILARITY', 'Answer Similarity'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  tab === id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </Surface>

        {/* Tab 1: Exam Overview */}
        {tab === 'OVERVIEW' && (
          overviewQuery.isLoading ? (
            <SkeletonRows count={5} />
          ) : !ov ? (
            <EmptyState title="No analytics available" description="Select an exam with attempts." />
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <Surface className="p-5">
                  <div className="text-xs text-slate-500">Mean / Median</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {ov.meanPercent}% / {ov.medianPercent}%
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">SD {ov.stdDevPercent}%</div>
                </Surface>
                <Surface className="p-5">
                  <div className="text-xs text-slate-500">Pass Rate</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {ov.passRate}%
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">Threshold {ov.passPercentThreshold}%</div>
                </Surface>
                <Surface className="p-5">
                  <div className="text-xs text-slate-500">Completion Rate</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {ov.completionRate}%
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                    {ov.completedAttempts}/{ov.totalAttempts} submitted
                  </div>
                </Surface>
                <Surface className="p-5">
                  <div className="text-xs text-slate-500">Avg Time Taken</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {ov.avgTimeMinutes} min
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">Completed attempts</div>
                </Surface>
                <Surface className="p-5">
                  <div className="text-xs text-slate-500">Score Range</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {ov.lowestPercent}–{ov.highestPercent}%
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">Min to Max</div>
                </Surface>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <Surface className="lg:col-span-7 p-6">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white mb-4">Score Distribution Histogram</h2>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={ov.histogram}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="range" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="count" name="Students" fill="#26C296" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Surface>

                <Surface className="lg:col-span-5 p-6">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white mb-4">Section-Wise Performance</h2>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={ov.sectionPerformance} layout="vertical">
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
                        <YAxis type="category" dataKey="title" width={130} tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(v) => [`${v}%`, 'Avg Accuracy']} />
                        <Bar dataKey="avgPercent" fill="#192024" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Surface>
              </div>
            </div>
          )
        )}

        {/* Tab 2: Question Analytics */}
        {tab === 'QUESTIONS' && (
          qAnalyticsQuery.isLoading ? (
            <SkeletonRows count={5} />
          ) : (qAnalyticsQuery.data?.questions.length ?? 0) === 0 ? (
            <EmptyState title="No completed question data" description="Item psychometrics appear once students submit attempts." />
          ) : (
            <Surface className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="py-3 px-4 font-semibold">Question &amp; Distractor Breakdown</th>
                    <th className="py-3 px-4 font-semibold text-right">Difficulty Index</th>
                    <th className="py-3 px-4 font-semibold text-right">Discrimination (27%)</th>
                    <th className="py-3 px-4 font-semibold text-right">Skip Rate</th>
                    <th className="py-3 px-4 font-semibold text-right">Avg Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {qAnalyticsQuery.data!.questions.map((q) => (
                    <tr key={q.questionId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                      <td className="py-3.5 px-4 max-w-xl">
                        <div className="text-xs text-slate-500">{q.type.replace('_', ' ')} · {q.difficulty} · {q.subject}</div>
                        <div className="text-slate-900 dark:text-slate-100 mt-0.5">{q.text}</div>
                        {q.optionDistribution.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                            {q.optionDistribution.map((opt) => (
                              <span key={opt.optionId} className={opt.isCorrect ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}>
                                [{opt.optionId.toUpperCase()}{opt.isCorrect ? ' ✓' : ''}]: {opt.count}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">{q.difficultyIndex}%</td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        <span className={q.discriminationIndex >= 0.3 ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : q.discriminationIndex < 0 ? 'text-red-600' : ''}>
                          {q.discriminationIndex.toFixed(2)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">{q.skipRate}%</td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">{q.avgTimeSec}s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Surface>
          )
        )}

        {/* Tab 3: Integrity Analytics */}
        {tab === 'INTEGRITY' && (
          integrityQuery.isLoading ? (
            <SkeletonRows count={5} />
          ) : integrityQuery.data ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Surface className="p-6">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white mb-4">Violations by Signal Type</h2>
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={integrityQuery.data.violationsByType}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="type" tick={{ fontSize: 10 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="count" name="Events" fill="#D97706" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Surface>

                <Surface className="p-6">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white mb-4">Time-of-Exam Violation Heatmap</h2>
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={integrityQuery.data.timeHeatmap}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="window" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="events" name="All Signals" fill="#64748B" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="highSeverity" name="High Severity" fill="#DC2626" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Surface>
              </div>

              <Surface className="p-6 space-y-4">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Flagged Attempts ({integrityQuery.data.flaggedAttempts.length})
                </h2>
                {integrityQuery.data.flaggedAttempts.length === 0 ? (
                  <p className="text-sm text-slate-500">No flagged attempts recorded for this exam.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {integrityQuery.data.flaggedAttempts.map((fa) => (
                      <div key={fa.attemptId} className="py-3 flex flex-wrap items-center justify-between gap-4 text-sm">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">{fa.studentName}</div>
                          <div className="text-xs text-slate-500 font-mono tabular-nums">
                            Risk {fa.riskScore}/100 · {fa.violationCount} violations · Review: {fa.reviewStatus}
                          </div>
                        </div>
                        <Link to={`/proctor/review/${fa.attemptId}`}>
                          <Button size="sm" variant="outline">
                            Open Review
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Button>
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
              </Surface>
            </div>
          ) : null
        )}

        {/* Tab 4: Wrong-Answer Similarity Check */}
        {tab === 'SIMILARITY' && (
          similarityQuery.isLoading ? (
            <SkeletonRows count={4} />
          ) : similarityQuery.data ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-950 dark:text-amber-200 space-y-1 leading-relaxed">
                  <div className="font-semibold">Statistical Indicator Only — Never Standalone Proof</div>
                  <p>{similarityQuery.data.caveat}</p>
                  <p className="text-amber-800 dark:text-amber-300">Method: {similarityQuery.data.method}</p>
                </div>
              </div>

              {similarityQuery.data.pairs.length === 0 ? (
                <EmptyState
                  title="No unusually similar wrong-answer pairs detected"
                  description="No student pairs exceeded the shared identical wrong-answer threshold for this exam."
                />
              ) : (
                <Surface className="divide-y divide-slate-200 dark:divide-slate-800">
                  {similarityQuery.data.pairs.map((p, idx) => (
                    <div key={idx} className="p-5 flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="text-sm font-bold text-slate-900 dark:text-white">
                          {p.studentA} &amp; {p.studentB}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                          {p.identicalWrongCount} identical wrong answers out of {p.unionWrongCount} combined wrong items · Jaccard Index{' '}
                          <strong>{(p.jaccardWrongIndex * 100).toFixed(1)}%</strong>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Link to={`/proctor/review/${p.attemptA}`}>
                          <Button size="sm" variant="outline">Review {p.studentA.split(' ')[0]}</Button>
                        </Link>
                        <Link to={`/proctor/review/${p.attemptB}`}>
                          <Button size="sm" variant="outline">Review {p.studentB.split(' ')[0]}</Button>
                        </Link>
                      </div>
                    </div>
                  ))}
                </Surface>
              )}
            </div>
          ) : null
        )}
      </div>

      <PerformancePdfModal
        open={pdfModalOpen}
        onClose={() => setPdfModalOpen(false)}
        initialExamId={selectedExamId}
        exams={examsQuery.data?.exams ?? []}
      />
    </AppShell>
  );
}
