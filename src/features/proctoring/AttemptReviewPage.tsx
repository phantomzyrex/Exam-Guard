import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, AlertTriangle, CheckCircle2, ShieldAlert, Ban } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useUiStore } from '../../store/uiStore';
import { AppShell } from '../../components/layout/AppShell';
import { Button, RiskRing, SafeMarkdown, SkeletonRows, Surface, Textarea } from '../../components/ui/Primitives';
import { formatDateTime } from '../../lib/cn';
import { PROCTOR_EVENT_WEIGHTS } from '../../shared/constants';
import type { ProctorAction, ProctorEvent, ReviewStatus, Snapshot } from '../../shared/types';

interface FullReviewPayload {
  attempt: {
    id: string;
    status: string;
    startedAt: string;
    submittedAt: string | null;
    score: number | null;
    maxScore: number;
    riskScore: number;
    violationCount: number;
    reviewStatus: ReviewStatus;
    reviewComment: string | null;
    receiptId: string | null;
  };
  student: { id: string; name: string; email: string } | null;
  exam: { id: string; title: string; durationMinutes: number } | null;
  events: ProctorEvent[];
  snapshots: Snapshot[];
  actions: ProctorAction[];
  riskAssessment: {
    score: number;
    tier: string;
    summary: string;
    contributions: Array<{ type: string; label: string; count: number; points: number; severity: string }>;
  };
  answerSheet: Array<{
    questionNo: number;
    questionId: string;
    type: string;
    text: string;
    marks: number;
    response: unknown;
    timeSpentMs: number;
    awardedMarks: number | null;
    feedback: string | null;
  }>;
}

export function AttemptReviewPage() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const queryClient = useQueryClient();
  const addToast = useUiStore((s) => s.addToast);

  const [decision, setDecision] = useState<'CLEARED' | 'SUSPICIOUS' | 'INVALIDATED'>('CLEARED');
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);

  const reviewQuery = useQuery({
    queryKey: ['attempt-review', attemptId],
    queryFn: () => apiFetch<FullReviewPayload>(`/api/attempts/${attemptId}/timeline`),
    enabled: Boolean(attemptId),
  });

  const handleSubmitDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attemptId || comment.trim().length < 4) return;
    setSaving(true);
    try {
      await apiFetch(`/api/attempts/${attemptId}/review`, {
        method: 'POST',
        body: JSON.stringify({ reviewStatus: decision, reviewComment: comment.trim() }),
      });
      addToast({ title: `Attempt marked as ${decision}`, variant: 'success' });
      queryClient.invalidateQueries({ queryKey: ['attempt-review', attemptId] });
      queryClient.invalidateQueries({ queryKey: ['proctor-live'] });
    } catch (err) {
      addToast({ title: 'Unable to save decision', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const d = reviewQuery.data;

  return (
    <AppShell
      title="Post-Exam Integrity Review"
      breadcrumb={`Proctoring / Review / ${d?.student?.name || attemptId}`}
      primaryAction={
        <Link to="/proctor">
          <Button variant="outline" size="sm">
            <ArrowLeft className="w-4 h-4" />
            Back to Proctoring
          </Button>
        </Link>
      }
    >
      {reviewQuery.isLoading ? (
        <SkeletonRows count={6} />
      ) : !d ? (
        <Surface className="p-8 text-center text-sm text-slate-500">Attempt not found.</Surface>
      ) : (
        <div className="space-y-6">
          {/* Top Overview & Human Decision Workflow */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <Surface className="lg:col-span-7 p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">{d.student?.name}</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {d.student?.email} · {d.exam?.title}
                  </p>
                  <div className="mt-2 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                    Status: {d.attempt.status} · Score: {d.attempt.score ?? 'Pending'}/{d.attempt.maxScore} · Current Review: {d.attempt.reviewStatus}
                  </div>
                </div>
                <RiskRing score={d.riskAssessment.score} size={54} />
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Explainable Risk Score Breakdown</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">{d.riskAssessment.summary}</p>
                {d.riskAssessment.contributions.length > 0 && (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {d.riskAssessment.contributions.map((c) => (
                      <div key={c.type} className="py-2 flex items-center justify-between text-xs">
                        <span className="text-slate-800 dark:text-slate-200">
                          {c.label} <span className="text-slate-500">({c.count}x · {c.severity})</span>
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          +{c.points} raw pts
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Surface>

            {/* Decision Form */}
            <Surface className="lg:col-span-5 p-6 space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Record Final Review Decision</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Automated proctoring events are signals only. A human reviewer must record the final status with a mandatory rationale.
                </p>
              </div>

              {d.attempt.reviewComment && (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    Current Status: {d.attempt.reviewStatus}
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-400">{d.attempt.reviewComment}</p>
                </div>
              )}

              <form onSubmit={handleSubmitDecision} className="space-y-4">
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { value: 'CLEARED' as const, label: 'Cleared', icon: CheckCircle2 },
                    { value: 'SUSPICIOUS' as const, label: 'Suspicious', icon: ShieldAlert },
                    { value: 'INVALIDATED' as const, label: 'Invalidated', icon: Ban },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = decision === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDecision(opt.value)}
                        className={`flex flex-col items-center gap-1 py-3 px-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? opt.value === 'CLEARED'
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : opt.value === 'SUSPICIOUS'
                              ? 'border-amber-600 bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                              : 'border-red-600 bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-300'
                            : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <label htmlFor="review-comment" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Mandatory Review Comment
                  </label>
                  <Textarea
                    id="review-comment"
                    rows={3}
                    required
                    minLength={4}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Document what you observed in the event timeline and snapshots..."
                  />
                </div>

                <Button type="submit" disabled={saving || comment.trim().length < 4} className="w-full">
                  {saving ? 'Recording Decision...' : `Save Decision: ${decision}`}
                </Button>
              </form>
            </Surface>
          </div>

          {/* Snapshot Gallery */}
          <Surface className="p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Snapshot Gallery ({d.snapshots.length})
            </h3>
            {d.snapshots.length === 0 ? (
              <p className="text-sm text-slate-500">No webcam snapshots stored for this attempt (or deleted by retention policy).</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {d.snapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className={`rounded-lg overflow-hidden border ${
                      snap.flagged ? 'border-red-500 ring-1 ring-red-500/40' : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <img
                      src={snap.url}
                      alt={`Webcam snapshot at ${formatDateTime(snap.createdAt)}`}
                      referrerPolicy="no-referrer"
                      className="w-full aspect-[4/3] object-cover"
                    />
                    <div className="p-2.5 text-xs bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between">
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {formatDateTime(snap.createdAt)}
                      </span>
                      {snap.flagged ? (
                        <span className="font-semibold text-red-700 dark:text-red-400">Flagged</span>
                      ) : (
                        <span className="text-slate-500">Routine</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Surface>

          {/* Event Timeline & Answer Sheet */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <Surface className="lg:col-span-5 p-6 space-y-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Event Timeline ({d.events.length})
              </h3>
              {d.events.length === 0 ? (
                <p className="text-sm text-slate-500">No anomalous events recorded.</p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {d.events.map((ev) => (
                    <div key={ev.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          {ev.severity === 'HIGH' && <AlertTriangle className="w-3.5 h-3.5 text-red-600" />}
                          {PROCTOR_EVENT_WEIGHTS[ev.type]?.label || ev.type}
                        </div>
                        <div className="font-mono text-slate-500 tabular-nums">
                          Q{ev.questionNo} · {ev.severity} · {Math.round(ev.confidence * 100)}% conf.
                        </div>
                      </div>
                      <span className="font-mono text-slate-500 tabular-nums shrink-0">{formatDateTime(ev.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Surface>

            <Surface className="lg:col-span-7 p-6 space-y-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Answer Sheet &amp; Time Spent Per Question
              </h3>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {d.answerSheet.map((item) => (
                  <div key={item.questionId} className="py-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                        Q{item.questionNo} · {item.type.replace('_', ' ')}
                      </span>
                      <span className="font-mono tabular-nums">
                        {Math.round(item.timeSpentMs / 1000)}s spent · {item.awardedMarks ?? 'Pending'} / {item.marks} marks
                      </span>
                    </div>
                    <SafeMarkdown text={item.text} className="text-xs text-slate-700 dark:text-slate-300" />
                    <div className="text-xs text-slate-500 font-mono">
                      Response: {item.response ? JSON.stringify(item.response) : 'Unanswered'}
                    </div>
                  </div>
                ))}
              </div>
            </Surface>
          </div>
        </div>
      )}
    </AppShell>
  );
}
