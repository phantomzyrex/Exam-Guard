import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Clock, ShieldCheck, ArrowRight, FileCheck2, Calendar, TrendingUp } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { motion } from 'motion/react';
import { apiFetch } from '../../lib/api';
import { AppShell } from '../../components/layout/AppShell';
import { Button, EmptyState, SkeletonRows, Surface } from '../../components/ui/Primitives';
import { SPRING_SNAPPY, StaggerContainer, StaggerItem } from '../../components/ui/MotionPrimitives';
import { formatDateTime } from '../../lib/cn';
import type { Accommodation, ProctorConfig } from '../../shared/types';

interface StudentExamItem {
  id: string;
  title: string;
  subject: string;
  instructions: string;
  requiresAccessCode: boolean;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  maxAttempts: number;
  attemptsUsed: number;
  passPercent: number;
  status: string;
  bucket: 'UPCOMING' | 'LIVE' | 'COMPLETED';
  proctorConfig: ProctorConfig;
  accommodation: Accommodation | null;
  activeAttemptId: string | null;
  latestAttempt: {
    id: string;
    status: string;
    submittedAt: string | null;
    receiptId: string | null;
    reviewStatus: string;
    resultsVisible: boolean;
    score: number | null;
    maxScore: number;
  } | null;
}

interface StudentPerformance {
  completedExams: number;
  averagePercent: number;
  trend: Array<{ examTitle: string; date: string; percent: number; passed: boolean }>;
  strengths: Array<{ topic: string; accuracy: number; questionsAttempted: number }>;
  weaknesses: Array<{ topic: string; accuracy: number; questionsAttempted: number }>;
}

function CountdownText({ targetIso, prefix }: { targetIso: string; prefix: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const diff = Math.max(0, new Date(targetIso).getTime() - now);
  const days = Math.floor(diff / 86400_000);
  const hrs = Math.floor((diff % 86400_000) / 3600_000);
  const mins = Math.floor((diff % 3600_000) / 60_000);
  const secs = Math.floor((diff % 60_000) / 1000);

  if (diff <= 0) return <span className="font-mono tabular-nums">Window elapsed</span>;
  const parts = days > 0 ? `${days}d ${hrs}h ${mins}m` : `${hrs}h ${mins}m ${secs}s`;
  return (
    <span className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400">
      {prefix} {parts}
    </span>
  );
}

export function StudentDashboard() {
  const [filter, setFilter] = useState<'ALL' | 'LIVE' | 'UPCOMING' | 'COMPLETED'>('ALL');

  const examsQuery = useQuery({
    queryKey: ['student-exams'],
    queryFn: () => apiFetch<{ serverNow: string; exams: StudentExamItem[] }>('/api/my/exams'),
  });

  const perfQuery = useQuery({
    queryKey: ['student-performance'],
    queryFn: () => apiFetch<StudentPerformance>('/api/my/performance'),
  });

  const exams = examsQuery.data?.exams ?? [];
  const filtered = filter === 'ALL' ? exams : exams.filter((e) => e.bucket === filter);

  const liveCount = exams.filter((e) => e.bucket === 'LIVE').length;
  const upcomingCount = exams.filter((e) => e.bucket === 'UPCOMING').length;
  const completedCount = exams.filter((e) => e.bucket === 'COMPLETED').length;

  return (
    <AppShell
      title="My Examinations"
      breadcrumb="Student Portal / Dashboard"
      primaryAction={
        <Link to="/privacy">
          <Button variant="outline" size="sm">Privacy &amp; Monitoring Info</Button>
        </Link>
      }
    >
      <div className="space-y-8">
        {/* Top Summary Row */}
        <StaggerContainer className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StaggerItem>
            <Surface className="p-5 h-full">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Available Now</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">{liveCount}</div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Active exam windows</div>
            </Surface>
          </StaggerItem>
          <StaggerItem>
            <Surface className="p-5 h-full">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Upcoming</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">{upcomingCount}</div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Scheduled assessments</div>
            </Surface>
          </StaggerItem>
          <StaggerItem>
            <Surface className="p-5 h-full">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Completed</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">{completedCount}</div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Submitted exams</div>
            </Surface>
          </StaggerItem>
          <StaggerItem>
            <Surface className="p-5 h-full">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Average Score</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0E7C5D] dark:text-[#47E2B5]">
                {perfQuery.data ? `${perfQuery.data.averagePercent}%` : '—'}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Across released results</div>
            </Surface>
          </StaggerItem>
        </StaggerContainer>

        {/* Filter Bar & Exam List */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Assigned Assessments</h2>
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#E4F2EC] dark:bg-[#1B2329] border border-[#D4E6DF] dark:border-[#26323B]">
              {(['ALL', 'LIVE', 'UPCOMING', 'COMPLETED'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`relative px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    filter === tab
                      ? 'text-[#141A1F] font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {filter === tab && (
                    <motion.span
                      layoutId="student-filter-tab"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-md bg-[#47E2B5] shadow-sm"
                    />
                  )}
                  <span className="relative z-10">
                    {tab === 'ALL' ? 'All Exams' : tab === 'LIVE' ? 'Live Now' : tab === 'UPCOMING' ? 'Upcoming' : 'Completed'}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {examsQuery.isLoading ? (
            <SkeletonRows count={3} />
          ) : filtered.length === 0 ? (
            <EmptyState
              title="No exams in this view"
              description="There are no assessments matching the selected status filter."
            />
          ) : (
            <StaggerContainer key={filter} className="space-y-3">
              {filtered.map((exam) => (
                <StaggerItem key={exam.id}>
                <Surface className="p-5 sm:p-6 transition-shadow hover:shadow-md">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-[#0E7C5D] dark:text-[#47E2B5]">
                          {exam.bucket === 'LIVE' ? 'Live Window' : exam.bucket === 'UPCOMING' ? 'Upcoming' : 'Completed'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{exam.subject}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{exam.durationMinutes} min</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Attempts {exam.attemptsUsed}/{exam.maxAttempts}
                        </span>
                        {exam.proctorConfig.requireWebcam && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Proctored ({exam.proctorConfig.preset})</span>
                          </>
                        )}
                      </div>

                      <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                        {exam.title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5" />
                          Opens {formatDateTime(exam.startsAt)} — Closes {formatDateTime(exam.endsAt)}
                        </span>
                        {exam.bucket === 'UPCOMING' && <CountdownText targetIso={exam.startsAt} prefix="Starts in" />}
                        {exam.bucket === 'LIVE' && <CountdownText targetIso={exam.endsAt} prefix="Window closes in" />}
                      </div>

                      {exam.accommodation && (
                        <div className="inline-flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 pt-1">
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Accommodation active: +{exam.accommodation.extraTimePercent}% extra time
                            {exam.accommodation.waiveWebcam ? ' · webcam waived' : ''}
                            {exam.accommodation.waiveMicrophone ? ' · mic waived' : ''}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      {exam.activeAttemptId ? (
                        <Link to={`/student/attempt/${exam.activeAttemptId}`}>
                          <Button>
                            Resume Active Exam
                            <ArrowRight className="w-4 h-4" />
                          </Button>
                        </Link>
                      ) : exam.bucket === 'LIVE' && exam.attemptsUsed < exam.maxAttempts ? (
                        <Link to={`/student/exam/${exam.id}/check`}>
                          <Button>
                            Start System Check
                            <ArrowRight className="w-4 h-4" />
                          </Button>
                        </Link>
                      ) : null}

                      {exam.latestAttempt && (
                        <Link to={`/student/attempt/${exam.latestAttempt.id}/result`}>
                          <Button variant="outline">
                            <FileCheck2 className="w-4 h-4" />
                            {exam.latestAttempt.resultsVisible
                              ? `View Result (${exam.latestAttempt.score ?? 'Pending'}/${exam.latestAttempt.maxScore})`
                              : 'View Receipt'}
                          </Button>
                        </Link>
                      )}

                      {exam.bucket === 'UPCOMING' && (
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <Clock className="w-3.5 h-3.5" />
                          Opens at scheduled time
                        </span>
                      )}
                    </div>
                  </div>
                </Surface>
                </StaggerItem>
              ))}
            </StaggerContainer>
          )}
        </section>

        {/* Student Personal Performance Trend & Topic Breakdown */}
        {perfQuery.data && perfQuery.data.completedExams > 0 && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Surface className="lg:col-span-7 p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-[#0E7C5D] dark:text-[#47E2B5]" />
                    Performance Trend
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Score percentage across your completed exams</p>
                </div>
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={perfQuery.data.trend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#D4E6DF" />
                    <XAxis dataKey="examTitle" tick={{ fontSize: 11 }} tickFormatter={(v: string) => v.slice(0, 14)} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
                    <Tooltip formatter={(val) => [`${val}%`, 'Score']} />
                    <Area type="monotone" dataKey="percent" stroke="#0E7C5D" fill="#47E2B5" fillOpacity={0.28} strokeWidth={2.5} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Surface>

            <Surface className="lg:col-span-5 p-6 space-y-5">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Topic Strengths &amp; Focus Areas</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Calculated from released exam papers</p>
              </div>

              <div className="space-y-3">
                <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Strengths (≥ 70%)</div>
                {perfQuery.data.strengths.length === 0 ? (
                  <p className="text-xs text-slate-500">Complete more released assessments to identify topic strengths.</p>
                ) : (
                  <div className="space-y-2">
                    {perfQuery.data.strengths.map((t) => (
                      <div key={t.topic} className="flex items-center justify-between text-sm">
                        <span className="text-slate-700 dark:text-slate-300 capitalize">{t.topic}</span>
                        <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {t.accuracy}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">Needs Review (&lt; 70%)</div>
                {perfQuery.data.weaknesses.length === 0 ? (
                  <p className="text-xs text-slate-500">No weak topics flagged across your released results.</p>
                ) : (
                  <div className="space-y-2">
                    {perfQuery.data.weaknesses.map((t) => (
                      <div key={t.topic} className="flex items-center justify-between text-sm">
                        <span className="text-slate-700 dark:text-slate-300 capitalize">{t.topic}</span>
                        <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                          {t.accuracy}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Surface>
          </section>
        )}
      </div>
    </AppShell>
  );
}
