import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, Download, ArrowLeft, MessageSquarePlus, ShieldAlert } from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../../lib/api';
import { AppShell } from '../../components/layout/AppShell';
import { Button, Modal, SafeMarkdown, SkeletonRows, Surface, Textarea } from '../../components/ui/Primitives';
import { useUiStore } from '../../store/uiStore';
import { formatDateTime } from '../../lib/cn';
import type { CorrectAnswer, QuestionOption, ReEvaluation, StudentResponse } from '../../shared/types';

interface AttemptResultPayload {
  released: boolean;
  underReview?: boolean;
  attemptId?: string;
  examTitle: string;
  status: string;
  submittedAt: string | null;
  receiptId: string | null;
  score?: number | null;
  maxScore?: number;
  percent?: number | null;
  passPercent?: number;
  passed?: boolean | null;
  reviewStatus?: string;
  reviewComment?: string | null;
  pendingManualCount?: number;
  message?: string;
  sections?: Array<{ sectionId: string; title: string; earnedMarks: number; maxMarks: number; questionCount: number }>;
  questions?: Array<{
    questionNo: number;
    questionId: string;
    answerId: string | null;
    type: string;
    text: string;
    options: QuestionOption[];
    marks: number;
    response: StudentResponse | null;
    awardedMarks: number | null;
    feedback: string | null;
    correctAnswer: CorrectAnswer | null;
    explanation: string | null;
    reEvaluation: ReEvaluation | null;
  }>;
}

function formatResponseSummary(resp: StudentResponse | null, options: QuestionOption[]): string {
  if (!resp) return 'No answer submitted';
  if (resp.optionId) return options.find((o) => o.id === resp.optionId)?.text ?? resp.optionId;
  if (resp.optionIds?.length) {
    return resp.optionIds.map((id) => options.find((o) => o.id === id)?.text ?? id).join(', ');
  }
  if (typeof resp.booleanValue === 'boolean') return resp.booleanValue ? 'True' : 'False';
  if (resp.numericValue !== null && resp.numericValue !== undefined) return String(resp.numericValue);
  if (resp.textValue) return resp.textValue;
  return 'No answer submitted';
}

export function AttemptResultPage() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const queryClient = useQueryClient();
  const addToast = useUiStore((s) => s.addToast);

  const [reEvalTarget, setReEvalTarget] = useState<{ answerId: string; questionNo: number } | null>(null);
  const [reEvalReason, setReEvalReason] = useState('');
  const [submittingReEval, setSubmittingReEval] = useState(false);

  const resultQuery = useQuery({
    queryKey: ['attempt-result', attemptId],
    queryFn: () => apiFetch<AttemptResultPayload>(`/api/attempts/${attemptId}/result`),
    enabled: Boolean(attemptId),
  });

  const handleDownloadPdf = async () => {
    if (!attemptId) return;
    try {
      await downloadAuthenticatedFile(
        `/api/attempts/${attemptId}/report.pdf`,
        `ExamGuard-Report-${resultQuery.data?.receiptId || attemptId}.pdf`
      );
      addToast({ title: 'PDF report card downloaded', variant: 'success' });
    } catch (err) {
      addToast({ title: 'Download failed', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    }
  };

  const handleSubmitReEval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reEvalTarget || reEvalReason.trim().length < 5) return;
    setSubmittingReEval(true);
    try {
      await apiFetch(`/api/answers/${reEvalTarget.answerId}/re-evaluation`, {
        method: 'POST',
        body: JSON.stringify({ reason: reEvalReason.trim() }),
      });
      addToast({ title: 'Re-evaluation requested', description: 'Your instructor will review this question.', variant: 'success' });
      setReEvalTarget(null);
      setReEvalReason('');
      queryClient.invalidateQueries({ queryKey: ['attempt-result', attemptId] });
    } catch (err) {
      addToast({ title: 'Request failed', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    } finally {
      setSubmittingReEval(false);
    }
  };

  const r = resultQuery.data;

  return (
    <AppShell
      title="Submission Receipt & Result"
      breadcrumb={`Student Portal / ${r?.examTitle || 'Result'}`}
      primaryAction={
        <div className="flex items-center gap-2">
          {r?.released && !r.underReview && (
            <Button variant="outline" size="sm" onClick={handleDownloadPdf}>
              <Download className="w-4 h-4" />
              Download PDF Report
            </Button>
          )}
          <Link to="/student">
            <Button variant="outline" size="sm">
              <ArrowLeft className="w-4 h-4" />
              My Exams
            </Button>
          </Link>
        </div>
      }
    >
      {resultQuery.isLoading ? (
        <SkeletonRows count={5} />
      ) : !r ? (
        <Surface className="p-8 text-center text-sm text-slate-500">Result unavailable.</Surface>
      ) : (
        <div className="max-w-4xl space-y-6">
          {/* Receipt Banner */}
          <Surface className="p-6 sm:p-8 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Submission Recorded ({r.status.replace('_', ' ')})</span>
                </div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">{r.examTitle}</h2>
                <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2 font-mono tabular-nums">
                  <span>Receipt ID: {r.receiptId || attemptId}</span>
                  <span aria-hidden="true">·</span>
                  <span>Submitted {formatDateTime(r.submittedAt)}</span>
                </div>
              </div>

              {r.released && !r.underReview && r.score !== null && r.score !== undefined && (
                <div className="text-right">
                  <div className="font-mono text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {r.score} / {r.maxScore}
                  </div>
                  <div className="text-xs font-semibold mt-0.5">
                    <span className="font-mono tabular-nums">{r.percent}%</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className={r.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                      {r.passed ? 'Passed' : 'Below Pass Threshold'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {!r.released && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 flex items-start gap-3">
                <Clock className="w-5 h-5 text-[#0E7C5D] dark:text-[#47E2B5] shrink-0 mt-0.5" />
                <div className="text-sm text-slate-700 dark:text-slate-300">
                  {r.message || 'Results are held until released by your instructor.'}
                </div>
              </div>
            )}

            {r.released && r.underReview && (
              <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-sm text-amber-950 dark:text-amber-200">
                  <strong>Attempt Under Integrity Review:</strong> Your submission is currently being reviewed by a proctor or instructor. Scores and answer keys will appear once a human review decision is recorded.
                </div>
              </div>
            )}

            {r.released && !r.underReview && (r.pendingManualCount ?? 0) > 0 && (
              <div className="text-xs text-amber-700 dark:text-amber-400">
                Note: {r.pendingManualCount} subjective essay response(s) are pending manual rubric grading. Your score will update once grading completes.
              </div>
            )}
          </Surface>

          {/* Section Breakdown */}
          {r.released && !r.underReview && r.sections && r.sections.length > 0 && (
            <Surface className="p-6 space-y-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Section-Wise Breakdown</h3>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {r.sections.map((sec) => (
                  <div key={sec.sectionId} className="py-3 flex items-center justify-between text-sm">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">{sec.title}</div>
                      <div className="text-xs text-slate-500">{sec.questionCount} questions</div>
                    </div>
                    <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                      {sec.earnedMarks} / {sec.maxMarks}
                    </div>
                  </div>
                ))}
              </div>
            </Surface>
          )}

          {/* Question-by-Question Review & Re-Evaluation */}
          {r.released && !r.underReview && r.questions && (
            <div className="space-y-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Question Evaluation</h3>
              {r.questions.map((q) => (
                <Surface key={q.questionId} className="p-5 sm:p-6 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                      Q{q.questionNo} · {q.type.replace('_', ' ')}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                        {q.awardedMarks === null ? 'Pending manual grade' : `${q.awardedMarks} / ${q.marks} marks`}
                      </span>
                      {q.answerId && q.awardedMarks !== null && !q.reEvaluation && (
                        <button
                          type="button"
                          onClick={() => setReEvalTarget({ answerId: q.answerId!, questionNo: q.questionNo })}
                          className="inline-flex items-center gap-1 text-[#0E7C5D] dark:text-[#47E2B5] hover:underline font-medium cursor-pointer"
                        >
                          <MessageSquarePlus className="w-3.5 h-3.5" />
                          Request Re-Evaluation
                        </button>
                      )}
                    </div>
                  </div>

                  <SafeMarkdown text={q.text} className="text-sm text-slate-900 dark:text-slate-100" />

                  <div className="text-xs space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">Your Answer: </span>
                      <span className="text-slate-600 dark:text-slate-400">{formatResponseSummary(q.response, q.options)}</span>
                    </div>
                    {q.feedback && (
                      <div>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Grader Feedback: </span>
                        <span className="text-slate-600 dark:text-slate-400">{q.feedback}</span>
                      </div>
                    )}
                    {q.explanation && (
                      <div>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Explanation: </span>
                        <span className="text-slate-600 dark:text-slate-400">{q.explanation}</span>
                      </div>
                    )}
                    {q.reEvaluation && (
                      <div className="pt-1 text-[#0E7C5D] dark:text-[#47E2B5]">
                        Re-evaluation status: <strong>{q.reEvaluation.status}</strong>
                        {q.reEvaluation.response ? ` — ${q.reEvaluation.response}` : ' (awaiting teacher response)'}
                      </div>
                    )}
                  </div>
                </Surface>
              ))}
            </div>
          )}
        </div>
      )}

      <Modal
        open={Boolean(reEvalTarget)}
        onClose={() => setReEvalTarget(null)}
        title={`Request Re-Evaluation for Q${reEvalTarget?.questionNo ?? ''}`}
        description="Provide a specific academic rationale for why your response should be reviewed."
      >
        <form onSubmit={handleSubmitReEval} className="space-y-4">
          <Textarea
            rows={4}
            required
            minLength={5}
            value={reEvalReason}
            onChange={(e) => setReEvalReason(e.target.value)}
            placeholder="Explain which rubric point or calculation warrants a second look..."
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReEvalTarget(null)}>Cancel</Button>
            <Button type="submit" disabled={submittingReEval}>
              {submittingReEval ? 'Submitting...' : 'Submit Request'}
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
