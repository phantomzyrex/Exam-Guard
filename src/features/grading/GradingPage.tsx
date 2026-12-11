import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ArrowRight, History, Send } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useUiStore } from '../../store/uiStore';
import { AppShell } from '../../components/layout/AppShell';
import { Button, EmptyState, Input, SafeMarkdown, Select, SkeletonRows, Surface, Textarea } from '../../components/ui/Primitives';
import { formatDateTime } from '../../lib/cn';
import type { ReEvaluation } from '../../shared/types';

interface GradingItem {
  answerId: string;
  attemptId: string;
  studentName: string;
  studentEmail: string;
  questionId: string;
  questionType: string;
  questionText: string;
  rubric: string;
  maxMarks: number;
  responseText: string;
  awardedMarks: number | null;
  feedback: string;
  gradedAt: string | null;
  gradeHistory: Array<{
    previousMarks: number | null;
    newMarks: number;
    graderName: string;
    reason: string;
    timestamp: string;
  }>;
}

export function GradingPage() {
  const queryClient = useQueryClient();
  const addToast = useUiStore((s) => s.addToast);

  const [selectedExamId, setSelectedExamId] = useState('exam-os-final');
  const [tab, setTab] = useState<'MANUAL' | 'REEVAL'>('MANUAL');
  const [activeIdx, setActiveIdx] = useState(0);
  const [marksInput, setMarksInput] = useState('');
  const [feedbackInput, setFeedbackInput] = useState('');
  const [saving, setSaving] = useState(false);

  // Re-eval resolution inputs
  const [reEvalReply, setReEvalReply] = useState<Record<string, { marks: string; response: string }>>({});

  const examsQuery = useQuery({
    queryKey: ['exams-list'],
    queryFn: () => apiFetch<{ exams: Array<{ id: string; title: string; resultsReleased: boolean }> }>('/api/exams'),
  });

  const queueQuery = useQuery({
    queryKey: ['grading-queue', selectedExamId],
    queryFn: () =>
      apiFetch<{ examTitle: string; resultsReleased: boolean; items: GradingItem[]; reEvaluations: ReEvaluation[] }>(
        `/api/exams/${selectedExamId}/grading-queue`
      ),
    enabled: Boolean(selectedExamId),
  });

  const items = queueQuery.data?.items ?? [];
  const reEvaluations = queueQuery.data?.reEvaluations ?? [];
  const currentItem = items[activeIdx] ?? null;

  useEffect(() => {
    if (currentItem) {
      setMarksInput(currentItem.awardedMarks !== null ? String(currentItem.awardedMarks) : '');
      setFeedbackInput(currentItem.feedback || '');
    }
  }, [currentItem?.answerId]);

  const handleSaveGrade = async (moveNextUngraded: boolean) => {
    if (!currentItem) return;
    const numeric = Number(marksInput);
    if (Number.isNaN(numeric) || numeric < 0 || numeric > currentItem.maxMarks) {
      addToast({ title: `Marks must be between 0 and ${currentItem.maxMarks}`, variant: 'danger' });
      return;
    }

    setSaving(true);
    try {
      await apiFetch(`/api/answers/${currentItem.answerId}/grade`, {
        method: 'PUT',
        body: JSON.stringify({
          awardedMarks: numeric,
          feedback: feedbackInput.trim(),
        }),
      });
      addToast({ title: `Saved ${numeric}/${currentItem.maxMarks} for ${currentItem.studentName}`, variant: 'success' });
      await queryClient.invalidateQueries({ queryKey: ['grading-queue', selectedExamId] });

      if (moveNextUngraded) {
        const nextIdx = items.findIndex((it, idx) => idx > activeIdx && it.awardedMarks === null);
        if (nextIdx >= 0) setActiveIdx(nextIdx);
        else if (activeIdx + 1 < items.length) setActiveIdx(activeIdx + 1);
      }
    } catch (err) {
      addToast({ title: 'Could not save grade', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  // Keyboard shortcut Ctrl+Enter to save & advance
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && tab === 'MANUAL' && currentItem) {
        e.preventDefault();
        handleSaveGrade(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleReleaseResults = async () => {
    await apiFetch(`/api/exams/${selectedExamId}/release-results`, { method: 'POST' });
    addToast({ title: 'Results released to students', description: 'Email notifications queued.', variant: 'success' });
    queryClient.invalidateQueries({ queryKey: ['grading-queue', selectedExamId] });
    queryClient.invalidateQueries({ queryKey: ['exams-list'] });
  };

  const handleResolveReEval = async (req: ReEvaluation, status: 'APPROVED' | 'REJECTED') => {
    const state = reEvalReply[req.id] || { marks: String(req.previousMarks ?? ''), response: '' };
    if (state.response.trim().length < 3) {
      addToast({ title: 'Please provide a response explaining your decision', variant: 'warning' });
      return;
    }
    try {
      await apiFetch(`/api/re-evaluations/${req.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          response: state.response.trim(),
          newMarks: status === 'APPROVED' && state.marks !== '' ? Number(state.marks) : undefined,
        }),
      });
      addToast({ title: `Re-evaluation ${status.toLowerCase()}`, variant: 'success' });
      queryClient.invalidateQueries({ queryKey: ['grading-queue', selectedExamId] });
    } catch (err) {
      addToast({ title: 'Failed to update re-evaluation', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    }
  };

  const ungradedCount = items.filter((i) => i.awardedMarks === null).length;
  const pendingReEvals = reEvaluations.filter((r) => r.status === 'PENDING').length;

  return (
    <AppShell
      title="Manual Grading & Re-Evaluations"
      breadcrumb="Teacher Workspace / Grading Queue"
      primaryAction={
        <Button size="sm" onClick={handleReleaseResults} disabled={queueQuery.data?.resultsReleased}>
          <Send className="w-4 h-4" />
          {queueQuery.data?.resultsReleased ? 'Results Released' : 'Release Results'}
        </Button>
      }
    >
      <div className="space-y-6">
        {/* Selector & Tabs */}
        <Surface className="p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-72">
              <Select
                aria-label="Select exam for grading"
                value={selectedExamId}
                onChange={(e) => {
                  setSelectedExamId(e.target.value);
                  setActiveIdx(0);
                }}
              >
                {(examsQuery.data?.exams ?? []).map((ex) => (
                  <option key={ex.id} value={ex.id}>{ex.title}</option>
                ))}
              </Select>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setTab('MANUAL')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  tab === 'MANUAL'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Manual Queue ({ungradedCount} ungraded)
              </button>
              <button
                type="button"
                onClick={() => setTab('REEVAL')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  tab === 'REEVAL'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Re-Evaluation Requests ({pendingReEvals} pending)
              </button>
            </div>
          </div>

          <span className="text-xs text-slate-500 font-mono">Tip: Ctrl+Enter saves &amp; jumps to next ungraded</span>
        </Surface>

        {queueQuery.isLoading ? (
          <SkeletonRows count={5} />
        ) : tab === 'MANUAL' ? (
          items.length === 0 ? (
            <EmptyState
              title="No subjective submissions yet"
              description="Essay and short-text answers from submitted attempts appear here for rubric grading."
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Queue List */}
              <Surface className="lg:col-span-3 divide-y divide-slate-200 dark:divide-slate-800 max-h-[680px] overflow-y-auto">
                {items.map((it, idx) => (
                  <button
                    key={it.answerId}
                    type="button"
                    onClick={() => setActiveIdx(idx)}
                    className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                      idx === activeIdx
                        ? 'bg-[#E5F9F2] dark:bg-[#47E2B5]/15'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900 dark:text-white truncate">{it.studentName}</span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          it.awardedMarks === null
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {it.awardedMarks === null ? 'Ungraded' : `${it.awardedMarks}/${it.maxMarks}`}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">{it.questionType} · {it.questionText}</div>
                  </button>
                ))}
              </Surface>

              {/* Split-Screen Grading Workspace */}
              {currentItem && (
                <div className="lg:col-span-9 grid grid-cols-1 xl:grid-cols-12 gap-6">
                  {/* Answer + Rubric */}
                  <Surface className="xl:col-span-7 p-6 space-y-5">
                    <div>
                      <div className="text-xs text-slate-500">
                        {currentItem.studentName} · {currentItem.studentEmail} · Max {currentItem.maxMarks} marks
                      </div>
                      <h2 className="mt-1.5 text-base font-bold text-slate-900 dark:text-white">Question Prompt</h2>
                      <SafeMarkdown text={currentItem.questionText} className="mt-1 text-sm text-slate-700 dark:text-slate-300" />
                    </div>

                    <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                      <h3 className="text-xs font-semibold text-slate-500 mb-2">Student Response</h3>
                      <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                        {currentItem.responseText || '(No response submitted)'}
                      </div>
                    </div>

                    <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                      <h3 className="text-xs font-semibold text-[#0E7C5D] dark:text-[#47E2B5] mb-1.5">Grading Rubric</h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{currentItem.rubric}</p>
                    </div>
                  </Surface>

                  {/* Score Input & Change History */}
                  <Surface className="xl:col-span-5 p-6 space-y-5">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">Award Marks &amp; Feedback</h3>
                    <div className="space-y-4">
                      <div>
                        <label htmlFor="grade-marks" className="block text-xs font-medium mb-1">
                          Marks (0 – {currentItem.maxMarks})
                        </label>
                        <Input
                          id="grade-marks"
                          type="number"
                          step="0.5"
                          min={0}
                          max={currentItem.maxMarks}
                          value={marksInput}
                          onChange={(e) => setMarksInput(e.target.value)}
                          className="font-mono text-base tabular-nums"
                        />
                      </div>

                      <div>
                        <label htmlFor="grade-feedback" className="block text-xs font-medium mb-1">
                          Feedback Comments
                        </label>
                        <Textarea
                          id="grade-feedback"
                          rows={4}
                          value={feedbackInput}
                          onChange={(e) => setFeedbackInput(e.target.value)}
                          placeholder="Specific feedback aligned to rubric criteria..."
                        />
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" onClick={() => handleSaveGrade(false)} disabled={saving}>
                          <CheckCircle2 className="w-4 h-4" />
                          Save Grade
                        </Button>
                        <Button onClick={() => handleSaveGrade(true)} disabled={saving}>
                          Save &amp; Next Ungraded
                          <ArrowRight className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>

                    {/* Full Before/After Grade History */}
                    {currentItem.gradeHistory.length > 0 && (
                      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                        <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                          <History className="w-3.5 h-3.5" />
                          Grade Change History
                        </div>
                        <div className="space-y-2">
                          {currentItem.gradeHistory.map((h, i) => (
                            <div key={i} className="text-xs p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                              <div className="flex justify-between font-mono tabular-nums">
                                <span>
                                  {h.previousMarks === null ? 'Ungraded' : h.previousMarks} → <strong>{h.newMarks}</strong>
                                </span>
                                <span className="text-slate-500">{formatDateTime(h.timestamp)}</span>
                              </div>
                              <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                                {h.graderName}: {h.reason}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </Surface>
                </div>
              )}
            </div>
          )
        ) : (
          /* Re-Evaluation Queue */
          <div className="space-y-4">
            {reEvaluations.length === 0 ? (
              <EmptyState
                title="No re-evaluation requests"
                description="Student grade re-evaluation requests for this exam will appear here."
              />
            ) : (
              reEvaluations.map((req) => {
                const draft = reEvalReply[req.id] || { marks: String(req.previousMarks ?? ''), response: '' };
                return (
                  <Surface key={req.id} className="p-5 sm:p-6 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {req.status} · Requested {formatDateTime(req.createdAt)} · Previous Marks: {req.previousMarks ?? '—'}
                        </div>
                        <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">{req.studentName}</h3>
                        <p className="mt-1.5 text-sm text-slate-700 dark:text-slate-300">{req.reason}</p>
                      </div>
                    </div>

                    {req.status === 'PENDING' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 items-end">
                        <div className="sm:col-span-3">
                          <label className="block text-xs font-medium mb-1">Revised Marks (if approving)</label>
                          <Input
                            type="number"
                            step="0.5"
                            value={draft.marks}
                            onChange={(e) => setReEvalReply((prev) => ({ ...prev, [req.id]: { ...draft, marks: e.target.value } }))}
                            className="font-mono"
                          />
                        </div>
                        <div className="sm:col-span-6">
                          <label className="block text-xs font-medium mb-1">Instructor Response</label>
                          <Input
                            value={draft.response}
                            onChange={(e) => setReEvalReply((prev) => ({ ...prev, [req.id]: { ...draft, response: e.target.value } }))}
                            placeholder="Explain grade adjustment or why original score stands..."
                          />
                        </div>
                        <div className="sm:col-span-3 flex gap-2">
                          <Button size="sm" onClick={() => handleResolveReEval(req, 'APPROVED')}>Approve</Button>
                          <Button size="sm" variant="outline" onClick={() => handleResolveReEval(req, 'REJECTED')}>Reject</Button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800">
                        Resolved ({req.status}) · New Marks: <span className="font-mono font-semibold">{req.newMarks ?? req.previousMarks}</span> · {req.response}
                      </div>
                    )}
                  </Surface>
                );
              })
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
