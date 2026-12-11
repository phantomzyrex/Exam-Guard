import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Camera,
  Clock,
  Flag,
  MessageSquareWarning,
  Pause,
  Play,
  PlusCircle,
  Volume2,
  VolumeX,
  X,
  OctagonX,
  ExternalLink,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch } from '../../lib/api';
import { getProctorSocket } from '../../lib/socket';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { AppShell } from '../../components/layout/AppShell';
import { Button, EmptyState, Input, Modal, RiskRing, Select, SkeletonRows, Surface } from '../../components/ui/Primitives';
import { EASE_SMOOTH, StaggerContainer, StaggerItem } from '../../components/ui/MotionPrimitives';
import { ExamBatchModal } from '../../components/modals/ExamBatchModal';
import { cn, formatDateTime, formatDurationMs } from '../../lib/cn';
import { getRiskTier, PROCTOR_EVENT_WEIGHTS } from '../../shared/constants';
import type { ProctorAction, ProctorActionType, ProctorEvent, Snapshot } from '../../shared/types';

interface LiveSessionItem {
  attemptId: string;
  examId: string;
  examTitle: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  batchNames: string[];
  status: string;
  reviewStatus: string;
  currentQuestionNo: number;
  totalQuestions: number;
  remainingMs: number;
  violationCount: number;
  maxViolations: number;
  riskScore: number;
  connectionStatus: 'ONLINE' | 'STALE' | 'ENDED';
  lastHeartbeatAt: string;
  latestSnapshotUrl: string | null;
  latestSnapshotFlagged: boolean;
}

interface TimelineData {
  attempt: { id: string; status: string; riskScore: number; violationCount: number; reviewStatus: string; reviewComment: string | null };
  student: { name: string; email: string } | null;
  exam: { title: string } | null;
  events: ProctorEvent[];
  snapshots: Snapshot[];
  actions: ProctorAction[];
  riskAssessment: { score: number; tier: string; summary: string; contributions: Array<{ label: string; count: number; points: number }> };
}

function playAlertTone() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.16);
  } catch {
    // audio autoplay blocked
  }
}

export function ProctorDashboardPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const addToast = useUiStore((s) => s.addToast);

  const [examFilter, setExamFilter] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState<'ALL' | 'HIGH' | 'MEDIUM' | 'LOW'>('ALL');
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [selectedAttemptId, setSelectedAttemptId] = useState<string | null>(null);
  const [batchModalOpen, setBatchModalOpen] = useState(false);

  const [actionModal, setActionModal] = useState<{ attemptId: string; studentName: string; action: ProctorActionType } | null>(null);
  const [actionMessage, setActionMessage] = useState('');
  const [extraMinutes, setExtraMinutes] = useState(5);
  const [submittingAction, setSubmittingAction] = useState(false);

  const examsQuery = useQuery({
    queryKey: ['exams-list'],
    queryFn: () => apiFetch<{ exams: Array<{ id: string; title: string }> }>('/api/exams'),
  });

  const batchesQuery = useQuery({
    queryKey: ['batches-list'],
    queryFn: () => apiFetch<{ batches: Array<{ id: string; name: string }> }>('/api/batches'),
  });

  const liveQuery = useQuery({
    queryKey: ['proctor-live', examFilter, batchFilter, includeCompleted],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (examFilter) qs.set('examId', examFilter);
      if (batchFilter) qs.set('batchId', batchFilter);
      if (includeCompleted) qs.set('includeCompleted', 'true');
      return apiFetch<{ sessions: LiveSessionItem[] }>(`/api/proctor/live?${qs.toString()}`);
    },
    refetchInterval: 15_000,
  });

  const timelineQuery = useQuery({
    queryKey: ['attempt-timeline', selectedAttemptId],
    queryFn: () => apiFetch<TimelineData>(`/api/attempts/${selectedAttemptId}/timeline`),
    enabled: Boolean(selectedAttemptId),
    refetchInterval: 8_000,
  });

  // Subscribe to Socket.IO live updates & high-severity event alerts
  useEffect(() => {
    const socket = getProctorSocket();
    if (!socket) return;

    socket.emit('proctor:subscribe', { examId: examFilter || undefined });

    const onUpdate = () => {
      queryClient.invalidateQueries({ queryKey: ['proctor-live'] });
    };

    const onLiveEvent = (payload: { studentName: string; event: ProctorEvent; attemptId: string }) => {
      queryClient.invalidateQueries({ queryKey: ['proctor-live'] });
      if (selectedAttemptId === payload.attemptId) {
        queryClient.invalidateQueries({ queryKey: ['attempt-timeline', selectedAttemptId] });
      }
      if (payload.event.severity === 'HIGH') {
        if (soundEnabled) playAlertTone();
        addToast({
          title: `High-severity alert: ${payload.studentName}`,
          description: PROCTOR_EVENT_WEIGHTS[payload.event.type]?.label || payload.event.type,
          variant: 'danger',
        });
      }
    };

    const onEnded = () => {
      queryClient.invalidateQueries({ queryKey: ['proctor-live'] });
    };

    socket.on('live:attempt-update', onUpdate);
    socket.on('live:event', onLiveEvent);
    socket.on('live:attempt-ended', onEnded);

    return () => {
      socket.off('live:attempt-update', onUpdate);
      socket.off('live:event', onLiveEvent);
      socket.off('live:attempt-ended', onEnded);
    };
  }, [addToast, examFilter, queryClient, selectedAttemptId, soundEnabled]);

  const sessions = useMemo(() => {
    const list = liveQuery.data?.sessions ?? [];
    return list
      .filter((s) => (riskFilter === 'ALL' ? true : getRiskTier(s.riskScore) === riskFilter))
      .sort((a, b) => b.riskScore - a.riskScore || b.violationCount - a.violationCount);
  }, [liveQuery.data?.sessions, riskFilter]);

  const sendDirectAction = async (attemptId: string, action: ProctorActionType, payload: { message?: string; extraMinutes?: number } = {}) => {
    setSubmittingAction(true);
    try {
      await apiFetch(`/api/attempts/${attemptId}/actions`, {
        method: 'POST',
        body: JSON.stringify({ action, ...payload }),
      });
      addToast({ title: `Proctor action sent (${action.replace('_', ' ')})`, variant: 'success' });
      setActionModal(null);
      setActionMessage('');
      queryClient.invalidateQueries({ queryKey: ['proctor-live'] });
      if (selectedAttemptId === attemptId) {
        queryClient.invalidateQueries({ queryKey: ['attempt-timeline', attemptId] });
      }
    } catch (err) {
      addToast({ title: 'Action failed', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    } finally {
      setSubmittingAction(false);
    }
  };

  const activeExamForBatchModal = useMemo(() => {
    const exams = examsQuery.data?.exams ?? [];
    if (examFilter) return exams.find((e) => e.id === examFilter) ?? exams[0] ?? null;
    const firstLiveExamId = liveQuery.data?.sessions[0]?.examId;
    if (firstLiveExamId) return exams.find((e) => e.id === firstLiveExamId) ?? exams[0] ?? null;
    return exams[0] ?? null;
  }, [examFilter, examsQuery.data?.exams, liveQuery.data?.sessions]);

  return (
    <AppShell
      title="Live Proctoring Console"
      breadcrumb="Proctor Workspace / Real-Time Sessions"
      primaryAction={
        <div className="flex items-center gap-2">
          {activeExamForBatchModal && (
            <Button variant="secondary" size="sm" onClick={() => setBatchModalOpen(true)}>
              <Users className="w-4 h-4" />
              Session Batches
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setSoundEnabled((v) => !v)}>
            {soundEnabled ? <Volume2 className="w-4 h-4 text-[#0E7C5D] dark:text-[#47E2B5]" /> : <VolumeX className="w-4 h-4" />}
            {soundEnabled ? 'Alert Sound On' : 'Alert Sound Off'}
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Filters Bar */}
        <Surface className="p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="w-56">
              <Select aria-label="Filter by exam" value={examFilter} onChange={(e) => setExamFilter(e.target.value)}>
                <option value="">All Exams</option>
                {(examsQuery.data?.exams ?? []).map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-44">
              <Select aria-label="Filter by batch" value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)}>
                <option value="">All Batches</option>
                {(batchesQuery.data?.batches ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(['ALL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setRiskFilter(tier)}
                  className={cn(
                    'px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap',
                    riskFilter === tier
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  )}
                >
                  {tier === 'ALL' ? 'All Risk' : `${tier.charAt(0) + tier.slice(1).toLowerCase()} Risk`}
                </button>
              ))}
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeCompleted}
              onChange={(e) => setIncludeCompleted(e.target.checked)}
              className="rounded border-slate-300 text-[#0E7C5D]"
            />
            Show completed attempts for review
          </label>
        </Surface>

        {/* Live Session Cards Grid */}
        {liveQuery.isLoading ? (
          <SkeletonRows count={4} />
        ) : sessions.length === 0 ? (
          <EmptyState
            title="No matching sessions"
            description="Active student examination sessions appear here in real time. Toggle 'Show completed attempts' to review finished sessions."
          />
        ) : (
          <StaggerContainer className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {sessions.map((s) => {
              const isActive = s.status === 'ACTIVE' || s.status === 'PAUSED';
              return (
                <StaggerItem key={s.attemptId}>
                  <Surface
                    className={cn(
                      'overflow-hidden flex flex-col h-full transition-all hover:shadow-md',
                      selectedAttemptId === s.attemptId && 'ring-2 ring-[#47E2B5]'
                    )}
                  >
                  {/* Snapshot Thumbnail */}
                  <div className="relative aspect-[16/10] bg-slate-900 overflow-hidden">
                    {s.latestSnapshotUrl ? (
                      <img
                        src={s.latestSnapshotUrl}
                        alt={`Latest monitoring snapshot of ${s.studentName}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 text-xs gap-1.5">
                        <Camera className="w-5 h-5" />
                        <span>Camera waived or awaiting first snapshot</span>
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent p-3.5 flex items-end justify-between text-white">
                      <div className="min-w-0">
                        <div className="text-sm font-bold truncate">{s.studentName}</div>
                        <div className="text-[11px] text-slate-200 truncate">
                          {s.batchNames.join(', ') || s.studentEmail}
                        </div>
                      </div>
                      <div className="text-right font-mono text-xs tabular-nums shrink-0">
                        <div>{isActive ? formatDurationMs(s.remainingMs) : s.status}</div>
                        <div className="text-[11px] text-slate-300">
                          Q{s.currentQuestionNo}/{s.totalQuestions}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Card Body */}
                  <div className="p-4 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <RiskRing score={s.riskScore} size={46} />
                        <div className="text-right text-xs">
                          <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                            {s.violationCount} / {s.maxViolations} violations
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            {s.connectionStatus === 'ONLINE'
                              ? 'Connected'
                              : s.connectionStatus === 'STALE'
                              ? 'Heartbeat stale'
                              : `Review: ${s.reviewStatus}`}
                          </div>
                        </div>
                      </div>

                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {s.examTitle}
                      </div>
                    </div>

                    {/* Quick Action Bar */}
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        {isActive && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setActionModal({ attemptId: s.attemptId, studentName: s.studentName, action: 'WARN' })}
                              aria-label={`Warn ${s.studentName}`}
                            >
                              <MessageSquareWarning className="w-3.5 h-3.5" />
                              Warn
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                sendDirectAction(s.attemptId, s.status === 'PAUSED' ? 'RESUME' : 'PAUSE')
                              }
                              aria-label={`${s.status === 'PAUSED' ? 'Resume' : 'Pause'} ${s.studentName}`}
                            >
                              {s.status === 'PAUSED' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                              {s.status === 'PAUSED' ? 'Resume' : 'Pause'}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setActionModal({ attemptId: s.attemptId, studentName: s.studentName, action: 'EXTEND_TIME' })}
                              aria-label={`Extend time for ${s.studentName}`}
                            >
                              <PlusCircle className="w-3.5 h-3.5" />
                              +Time
                            </Button>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setSelectedAttemptId(s.attemptId)}
                        >
                          Timeline
                        </Button>
                        <Link to={`/proctor/review/${s.attemptId}`}>
                          <Button size="sm" variant="secondary">
                            Review
                            <ExternalLink className="w-3 h-3" />
                          </Button>
                        </Link>
                      </div>
                    </div>
                  </div>
                </Surface>
                </StaggerItem>
              );
            })}
          </StaggerContainer>
        )}
      </div>

      {/* Slide-Over Student Timeline & Controls Drawer */}
      <AnimatePresence>
        {selectedAttemptId && (
          <div className="fixed inset-0 z-40 flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-slate-950/45 backdrop-blur-[1px]"
              onClick={() => setSelectedAttemptId(null)}
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.28, ease: EASE_SMOOTH }}
              className="relative z-10 w-full max-w-lg bg-white dark:bg-[#1B2329] border-l border-[#D4E6DF] dark:border-[#26323B] h-full flex flex-col shadow-2xl"
            >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {timelineQuery.data?.student?.name || 'Session Timeline'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {timelineQuery.data?.exam?.title || 'Loading session...'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAttemptId(null)}
                aria-label="Close session drawer"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {timelineQuery.isLoading ? (
                <SkeletonRows count={4} />
              ) : timelineQuery.data ? (
                <>
                  {/* Risk Summary & Quick Controls */}
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <RiskRing score={timelineQuery.data.riskAssessment.score} />
                      <Link to={`/proctor/review/${selectedAttemptId}`}>
                        <Button size="sm" variant="outline">Open Full Review Page</Button>
                      </Link>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {timelineQuery.data.riskAssessment.summary}
                    </p>

                    {(timelineQuery.data.attempt.status === 'ACTIVE' || timelineQuery.data.attempt.status === 'PAUSED') && (
                      <div className="grid grid-cols-2 gap-2 pt-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setActionModal({
                              attemptId: selectedAttemptId,
                              studentName: timelineQuery.data?.student?.name || 'Student',
                              action: 'WARN',
                            })
                          }
                        >
                          <MessageSquareWarning className="w-3.5 h-3.5" />
                          Send Warning
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => sendDirectAction(selectedAttemptId, 'SNAPSHOT_BURST')}
                        >
                          <Camera className="w-3.5 h-3.5" />
                          10s Snapshot Burst
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => sendDirectAction(selectedAttemptId, 'FLAG', { message: 'Flagged for post-exam review' })}
                        >
                          <Flag className="w-3.5 h-3.5" />
                          Flag for Review
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() =>
                            setActionModal({
                              attemptId: selectedAttemptId,
                              studentName: timelineQuery.data?.student?.name || 'Student',
                              action: 'TERMINATE',
                            })
                          }
                        >
                          <OctagonX className="w-3.5 h-3.5" />
                          Terminate Session
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* Snapshot Strip */}
                  {timelineQuery.data.snapshots.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-white">Recent Snapshots</h3>
                      <div className="grid grid-cols-2 gap-2.5">
                        {timelineQuery.data.snapshots.slice(0, 4).map((snap) => (
                          <div key={snap.id} className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800">
                            <img
                              src={snap.url}
                              alt={`Snapshot taken at ${formatDateTime(snap.createdAt)}`}
                              referrerPolicy="no-referrer"
                              className="w-full aspect-[4/3] object-cover"
                            />
                            <div className="px-2.5 py-1.5 text-[11px] flex items-center justify-between bg-slate-50 dark:bg-slate-800/70">
                              <span className="font-mono tabular-nums text-slate-500">{formatDateTime(snap.createdAt)}</span>
                              {snap.flagged && <span className="font-semibold text-red-600 dark:text-red-400">Flagged</span>}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Chronological Event Timeline */}
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                      Proctoring Events ({timelineQuery.data.events.length})
                    </h3>
                    {timelineQuery.data.events.length === 0 ? (
                      <p className="text-xs text-slate-500">No proctoring signals recorded for this attempt.</p>
                    ) : (
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
                        {timelineQuery.data.events.map((ev) => (
                          <div key={ev.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                            <div className="space-y-0.5">
                              <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                {ev.severity === 'HIGH' && <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />}
                                <span>{PROCTOR_EVENT_WEIGHTS[ev.type]?.label || ev.type}</span>
                              </div>
                              <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                Q{ev.questionNo} · {ev.severity} · {Math.round(ev.confidence * 100)}% conf.
                              </div>
                            </div>
                            <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                              {formatDateTime(ev.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Proctor Actions Audit */}
                  {timelineQuery.data.actions.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-white">Proctor Interventions</h3>
                      <div className="space-y-2">
                        {timelineQuery.data.actions.map((act) => (
                          <div key={act.id} className="text-xs p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                            <div className="flex justify-between font-medium text-slate-900 dark:text-slate-100">
                              <span>{act.action.replace('_', ' ')} · {act.proctorName}</span>
                              <span className="font-mono text-[11px] text-slate-500">{formatDateTime(act.createdAt)}</span>
                            </div>
                            {Boolean(act.payload?.message) && (
                              <p className="mt-1 text-slate-600 dark:text-slate-400">{String(act.payload.message)}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Action Dialog (Warn / Extend Time / Terminate) */}
      <Modal
        open={Boolean(actionModal)}
        onClose={() => setActionModal(null)}
        title={
          actionModal?.action === 'WARN'
            ? `Send Warning to ${actionModal.studentName}`
            : actionModal?.action === 'EXTEND_TIME'
            ? `Extend Time for ${actionModal.studentName}`
            : `Terminate Session for ${actionModal?.studentName}`
        }
        description="Every proctor intervention is immediately pushed to the student's screen and logged in the audit trail."
      >
        {actionModal && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendDirectAction(actionModal.attemptId, actionModal.action, {
                message: actionMessage.trim() || undefined,
                extraMinutes: actionModal.action === 'EXTEND_TIME' ? extraMinutes : undefined,
              });
            }}
            className="space-y-4"
          >
            {actionModal.action === 'EXTEND_TIME' && (
              <div>
                <label htmlFor="extend-minutes" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Additional Minutes
                </label>
                <Input
                  id="extend-minutes"
                  type="number"
                  min={1}
                  max={120}
                  value={extraMinutes}
                  onChange={(e) => setExtraMinutes(Number(e.target.value))}
                />
              </div>
            )}

            <div>
              <label htmlFor="proctor-msg" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {actionModal.action === 'TERMINATE' ? 'Termination Reason (Mandatory)' : 'Message to Student'}
              </label>
              <Input
                id="proctor-msg"
                required={actionModal.action === 'TERMINATE' || actionModal.action === 'WARN'}
                value={actionMessage}
                onChange={(e) => setActionMessage(e.target.value)}
                placeholder={
                  actionModal.action === 'WARN'
                    ? 'Please keep your face centered in the camera frame and stay on the exam window.'
                    : actionModal.action === 'EXTEND_TIME'
                    ? 'Technical disruption time compensation'
                    : 'Confirmed unauthorized assistance in testing area.'
                }
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setActionModal(null)}>Cancel</Button>
              <Button
                type="submit"
                variant={actionModal.action === 'TERMINATE' ? 'danger' : 'primary'}
                disabled={submittingAction}
              >
                {submittingAction ? 'Applying...' : 'Confirm Action'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
      {/* Exam Session Batch & Roster Modal */}
      <ExamBatchModal
        examId={activeExamForBatchModal?.id ?? null}
        examTitle={activeExamForBatchModal?.title}
        open={batchModalOpen}
        onClose={() => setBatchModalOpen(false)}
        readOnly={user?.role === 'PROCTOR'}
      />
    </AppShell>
  );
}
