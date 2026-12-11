import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Copy, Eye, Globe, EyeOff, ShieldCheck, Trash2, CheckCircle2, ArrowRight, ArrowLeft, Users } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useUiStore } from '../../store/uiStore';
import { AppShell } from '../../components/layout/AppShell';
import {
  Button,
  EmptyState,
  Input,
  Modal,
  SafeMarkdown,
  Select,
  SkeletonRows,
  Surface,
  Textarea,
} from '../../components/ui/Primitives';
import { StaggerContainer, StaggerItem } from '../../components/ui/MotionPrimitives';
import { ExamBatchModal } from '../../components/modals/ExamBatchModal';
import { formatDateTime } from '../../lib/cn';
import { PROCTOR_PRESETS, QUESTION_TYPE_LABELS } from '../../shared/constants';
import type { Exam, FrozenPaper, ProctorConfig, PublicUser, Question, ResultPolicy, StrictnessPreset } from '../../shared/types';

interface ExamRow extends Exam {
  assignedBatchIds: string[];
  assignedUserIds: string[];
  attemptCount: number;
  activeAttemptCount: number;
  completedAttemptCount: number;
  pendingGradingCount: number;
}

interface WizardSection {
  title: string;
  allowBack: boolean;
  timeLimitMinutes: number | null;
  questionIds: string[];
  pools: Array<{ tags: string; difficulty: '' | 'EASY' | 'MEDIUM' | 'HARD'; count: number }>;
}

export function ExamsPage() {
  const queryClient = useQueryClient();
  const addToast = useUiStore((s) => s.addToast);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [previewData, setPreviewData] = useState<{ exam: Exam; paper: FrozenPaper } | null>(null);
  const [accExam, setAccExam] = useState<ExamRow | null>(null);
  const [batchExam, setBatchExam] = useState<ExamRow | null>(null);

  // Accommodation form state
  const [accUserId, setAccUserId] = useState('');
  const [accExtraPct, setAccExtraPct] = useState(25);
  const [accWaiveCam, setAccWaiveCam] = useState(false);
  const [accWaiveMic, setAccWaiveMic] = useState(false);
  const [accWaiveFs, setAccWaiveFs] = useState(false);
  const [accNotes, setAccNotes] = useState('');

  // 5-Step Exam Wizard State
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('Algorithms');
  const [instructions, setInstructions] = useState('Read each prompt carefully. All objective questions are auto-graded upon submission.');
  const [accessCode, setAccessCode] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [maxAttempts, setMaxAttempts] = useState(1);
  const [passPercent, setPassPercent] = useState(50);
  const [resultPolicy, setResultPolicy] = useState<ResultPolicy>('INSTANT');
  const [showAnswers, setShowAnswers] = useState(true);
  const [showExplanations, setShowExplanations] = useState(true);
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [startsAt, setStartsAt] = useState(() => new Date(Date.now() - 5 * 60_000).toISOString().slice(0, 16));
  const [endsAt, setEndsAt] = useState(() => new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 16));
  const [proctorConfig, setProctorConfig] = useState<ProctorConfig>({ ...PROCTOR_PRESETS.MEDIUM });
  const [sections, setSections] = useState<WizardSection[]>([
    { title: 'Section 1: Core Assessment', allowBack: true, timeLimitMinutes: null, questionIds: [], pools: [] },
  ]);
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>(['batch-cse-a']);
  const [savingExam, setSavingExam] = useState(false);

  const examsQuery = useQuery({
    queryKey: ['exams-list'],
    queryFn: () => apiFetch<{ exams: ExamRow[] }>('/api/exams'),
  });

  const questionsQuery = useQuery({
    queryKey: ['questions-for-builder'],
    queryFn: () => apiFetch<{ questions: Question[] }>('/api/questions'),
  });

  const batchesQuery = useQuery({
    queryKey: ['batches-list'],
    queryFn: () => apiFetch<{ batches: Array<{ id: string; name: string; memberCount: number }> }>('/api/batches'),
  });

  const studentsQuery = useQuery({
    queryKey: ['students-list'],
    queryFn: () => apiFetch<{ users: PublicUser[] }>('/api/users?role=STUDENT'),
  });

  const applyPreset = (preset: StrictnessPreset) => {
    setProctorConfig({ ...PROCTOR_PRESETS[preset] });
  };

  const resetWizard = () => {
    setStep(1);
    setTitle('');
    setSubject('Algorithms');
    setAccessCode('');
    setDurationMinutes(45);
    setProctorConfig({ ...PROCTOR_PRESETS.MEDIUM });
    setSections([{ title: 'Section 1: Core Assessment', allowBack: true, timeLimitMinutes: null, questionIds: [], pools: [] }]);
    setSelectedBatchIds(batchesQuery.data?.batches[0] ? [batchesQuery.data.batches[0].id] : []);
    setWizardOpen(true);
  };

  const handleCreateExam = async (publishImmediately: boolean) => {
    setSavingExam(true);
    try {
      const payload = {
        title: title.trim(),
        subject: subject.trim() || 'General',
        instructions,
        accessCode: accessCode.trim() || null,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        durationMinutes: Number(durationMinutes),
        maxAttempts: Number(maxAttempts),
        passPercent: Number(passPercent),
        resultPolicy,
        showAnswersAfterResult: showAnswers,
        showExplanationsAfterResult: showExplanations,
        shuffleQuestions,
        shuffleOptions,
        proctorConfig,
        batchIds: selectedBatchIds,
        sections: sections.map((sec, sIdx) => ({
          title: sec.title.trim() || `Section ${sIdx + 1}`,
          order: sIdx,
          timeLimitMinutes: sec.timeLimitMinutes,
          allowBack: sec.allowBack,
          questions: [
            ...sec.questionIds.map((qId, idx) => ({ questionId: qId, pool: null, marksOverride: null, order: idx })),
            ...sec.pools.map((p, pIdx) => ({
              questionId: null,
              pool: {
                tags: p.tags
                  .split(',')
                  .map((t) => t.trim())
                  .filter(Boolean),
                difficulty: p.difficulty || undefined,
                count: Number(p.count) || 1,
              },
              marksOverride: null,
              order: sec.questionIds.length + pIdx,
            })),
          ],
        })),
      };

      const res = await apiFetch<{ exam: Exam }>('/api/exams', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (publishImmediately) {
        await apiFetch(`/api/exams/${res.exam.id}/publish`, { method: 'POST' });
      }

      addToast({
        title: publishImmediately ? 'Exam created and published' : 'Exam saved as draft',
        variant: 'success',
      });
      setWizardOpen(false);
      queryClient.invalidateQueries({ queryKey: ['exams-list'] });
    } catch (err) {
      addToast({ title: 'Could not create exam', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    } finally {
      setSavingExam(false);
    }
  };

  const handleTogglePublish = async (exam: ExamRow) => {
    try {
      const endpoint = exam.status === 'PUBLISHED' ? `/api/exams/${exam.id}/unpublish` : `/api/exams/${exam.id}/publish`;
      await apiFetch(endpoint, { method: 'POST' });
      addToast({ title: exam.status === 'PUBLISHED' ? 'Exam unpublished' : 'Exam published', variant: 'success' });
      queryClient.invalidateQueries({ queryKey: ['exams-list'] });
    } catch (err) {
      addToast({ title: 'Status change failed', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    }
  };

  const handleClone = async (id: string) => {
    await apiFetch(`/api/exams/${id}/clone`, { method: 'POST' });
    addToast({ title: 'Exam cloned as draft', variant: 'success' });
    queryClient.invalidateQueries({ queryKey: ['exams-list'] });
  };

  const handlePreview = async (id: string) => {
    const res = await apiFetch<{ exam: Exam; paper: FrozenPaper }>(`/api/exams/${id}/preview`);
    setPreviewData(res);
  };

  const handleSaveAccommodation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accExam || !accUserId) return;
    try {
      await apiFetch(`/api/exams/${accExam.id}/accommodations`, {
        method: 'PUT',
        body: JSON.stringify({
          userId: accUserId,
          extraTimePercent: Number(accExtraPct),
          waiveWebcam: accWaiveCam,
          waiveMicrophone: accWaiveMic,
          waiveFullscreen: accWaiveFs,
          notes: accNotes,
        }),
      });
      addToast({ title: 'Student accommodation saved & audited', variant: 'success' });
      setAccExam(null);
      setAccNotes('');
    } catch (err) {
      addToast({ title: 'Failed to save accommodation', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    }
  };

  const exams = examsQuery.data?.exams ?? [];
  const bank = questionsQuery.data?.questions ?? [];

  return (
    <AppShell
      title="Examinations"
      breadcrumb="Teacher Workspace / Exams"
      primaryAction={
        <Button size="sm" onClick={resetWizard}>
          <Plus className="w-4 h-4" />
          Create Exam
        </Button>
      }
    >
      <div className="space-y-4">
        {examsQuery.isLoading ? (
          <SkeletonRows count={4} />
        ) : exams.length === 0 ? (
          <EmptyState
            title="No exams created yet"
            description="Launch the step-by-step exam builder to assemble sections, random question pools, and proctoring policies."
            action={<Button onClick={resetWizard}>Create First Exam</Button>}
          />
        ) : (
          <StaggerContainer className="space-y-4">
            {exams.map((ex) => (
              <StaggerItem key={ex.id}>
                <Surface className="p-5 sm:p-6 transition-shadow hover:shadow-md">
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span
                          className={`font-semibold ${
                            ex.status === 'PUBLISHED'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : ex.status === 'CLOSED'
                              ? 'text-slate-600 dark:text-slate-300'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {ex.status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{ex.subject}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{ex.durationMinutes} min</span>
                        <span aria-hidden="true">·</span>
                        <span>Proctoring: {ex.proctorConfig.preset}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {ex.activeAttemptCount} live / {ex.completedAttemptCount} submitted
                        </span>
                      </div>
                      <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">{ex.title}</h2>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Window: {formatDateTime(ex.startsAt)} — {formatDateTime(ex.endsAt)} · Pass {ex.passPercent}% · Policy: {ex.resultPolicy.replace('_', ' ')}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button variant="secondary" size="sm" onClick={() => setBatchExam(ex)}>
                        <Users className="w-3.5 h-3.5" />
                        Batch Roster
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => handlePreview(ex.id)}>
                        <Eye className="w-3.5 h-3.5" />
                        Student Preview
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setAccExam(ex);
                          setAccUserId(studentsQuery.data?.users[0]?.id || '');
                        }}
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Accommodations
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => handleClone(ex.id)}>
                        <Copy className="w-3.5 h-3.5" />
                        Clone
                      </Button>
                      {ex.status !== 'CLOSED' && (
                        <Button
                          size="sm"
                          variant={ex.status === 'PUBLISHED' ? 'outline' : 'primary'}
                          onClick={() => handleTogglePublish(ex)}
                        >
                          {ex.status === 'PUBLISHED' ? (
                            <>
                              <EyeOff className="w-3.5 h-3.5" />
                              Unpublish
                            </>
                          ) : (
                            <>
                              <Globe className="w-3.5 h-3.5" />
                              Publish
                            </>
                          )}
                        </Button>
                      )}
                    </div>
                  </div>
                </Surface>
              </StaggerItem>
            ))}
          </StaggerContainer>
        )}
      </div>

      {/* 5-Step Exam Creation Wizard Modal */}
      <Modal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        title="Exam Creation Wizard"
        description={`Step ${step} of 5 — ${
          ['Exam Details & Schedule', 'Sections, Questions & Random Pools', 'Proctoring Policy', 'Assign Batches', 'Review & Publish'][step - 1]
        }`}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-6">
          {/* Step Progress */}
          <div className="grid grid-cols-5 gap-2 text-xs">
            {['1. Details', '2. Sections', '3. Proctoring', '4. Assign', '5. Review'].map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => setStep(idx + 1)}
                className={`py-2 px-2 rounded-lg font-medium text-center transition-colors cursor-pointer ${
                  step === idx + 1
                    ? 'bg-[#191F26] text-[#47E2B5] dark:bg-[#47E2B5] dark:text-[#141A1F]'
                    : step > idx + 1
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Step 1: Details */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Exam Title</label>
                  <Input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. CS305: Database Systems Quiz 2" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Subject</label>
                  <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Candidate Instructions</label>
                <Textarea rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Duration (min)</label>
                  <Input type="number" min={5} max={480} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Max Attempts</label>
                  <Input type="number" min={1} max={10} value={maxAttempts} onChange={(e) => setMaxAttempts(Number(e.target.value))} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Pass %</label>
                  <Input type="number" min={0} max={100} value={passPercent} onChange={(e) => setPassPercent(Number(e.target.value))} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Access Code (opt.)</label>
                  <Input value={accessCode} onChange={(e) => setAccessCode(e.target.value)} placeholder="Optional" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Window Opens</label>
                  <Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Window Closes</label>
                  <Input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Result Release Policy</label>
                  <Select value={resultPolicy} onChange={(e) => setResultPolicy(e.target.value as ResultPolicy)}>
                    <option value="INSTANT">Show Instantly</option>
                    <option value="AFTER_WINDOW">After Window Closes</option>
                    <option value="MANUAL_RELEASE">After Teacher Release</option>
                  </Select>
                </div>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={shuffleQuestions} onChange={(e) => setShuffleQuestions(e.target.checked)} />
                  Shuffle question order (per-attempt seed)
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={shuffleOptions} onChange={(e) => setShuffleOptions(e.target.checked)} />
                  Shuffle MCQ options
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={showAnswers} onChange={(e) => setShowAnswers(e.target.checked)} />
                  Show answers after release
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={showExplanations} onChange={(e) => setShowExplanations(e.target.checked)} />
                  Show explanations
                </label>
              </div>
            </div>
          )}

          {/* Step 2: Sections, Specific Questions & Random Pools */}
          {step === 2 && (
            <div className="space-y-5">
              {sections.map((sec, sIdx) => (
                <div key={sIdx} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Input
                      value={sec.title}
                      onChange={(e) =>
                        setSections((prev) => prev.map((s, i) => (i === sIdx ? { ...s, title: e.target.value } : s)))
                      }
                      className="max-w-xs font-semibold"
                    />
                    <div className="flex items-center gap-3 text-xs">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={sec.allowBack}
                          onChange={(e) =>
                            setSections((prev) => prev.map((s, i) => (i === sIdx ? { ...s, allowBack: e.target.checked } : s)))
                          }
                        />
                        Allow going back
                      </label>
                      {sections.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setSections((prev) => prev.filter((_, i) => i !== sIdx))}
                          className="text-red-600 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Specific Question Picker */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Pick Specific Questions ({sec.questionIds.length} selected)
                    </div>
                    <div className="max-h-44 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                      {bank.slice(0, 20).map((q) => {
                        const checked = sec.questionIds.includes(q.id);
                        return (
                          <label key={q.id} className="flex items-start gap-2.5 px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSections((prev) =>
                                  prev.map((s, i) =>
                                    i === sIdx
                                      ? {
                                          ...s,
                                          questionIds: checked
                                            ? s.questionIds.filter((id) => id !== q.id)
                                            : [...s.questionIds, q.id],
                                        }
                                      : s
                                  )
                                )
                              }
                              className="mt-0.5"
                            />
                            <span className="flex-1 truncate text-slate-800 dark:text-slate-200">
                              <span className="font-mono text-slate-500 mr-1.5">[{q.difficulty}]</span>
                              {q.text}
                            </span>
                            <span className="font-mono text-slate-500 shrink-0">+{q.marks}m</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Random Question Pool Rules */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Random Draw Pools (drawn per student attempt)
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setSections((prev) =>
                            prev.map((s, i) =>
                              i === sIdx ? { ...s, pools: [...s.pools, { tags: 'graphs, trees', difficulty: 'MEDIUM', count: 3 }] } : s
                            )
                          )
                        }
                      >
                        Add Random Pool
                      </Button>
                    </div>
                    {sec.pools.map((pool, pIdx) => (
                      <div key={pIdx} className="grid grid-cols-12 gap-2 items-center">
                        <Input
                          className="col-span-5 text-xs"
                          value={pool.tags}
                          onChange={(e) =>
                            setSections((prev) =>
                              prev.map((s, i) =>
                                i === sIdx
                                  ? { ...s, pools: s.pools.map((p, j) => (j === pIdx ? { ...p, tags: e.target.value } : p)) }
                                  : s
                              )
                            )
                          }
                          placeholder="Tags (e.g. trees, sorting)"
                        />
                        <Select
                          className="col-span-4 text-xs"
                          value={pool.difficulty}
                          onChange={(e) =>
                            setSections((prev) =>
                              prev.map((s, i) =>
                                i === sIdx
                                  ? {
                                      ...s,
                                      pools: s.pools.map((p, j) =>
                                        j === pIdx ? { ...p, difficulty: e.target.value as '' | 'EASY' | 'MEDIUM' | 'HARD' } : p
                                      ),
                                    }
                                  : s
                              )
                            )
                          }
                        >
                          <option value="">Any Difficulty</option>
                          <option value="EASY">Easy</option>
                          <option value="MEDIUM">Medium</option>
                          <option value="HARD">Hard</option>
                        </Select>
                        <Input
                          type="number"
                          min={1}
                          max={20}
                          className="col-span-2 text-xs font-mono"
                          value={pool.count}
                          onChange={(e) =>
                            setSections((prev) =>
                              prev.map((s, i) =>
                                i === sIdx
                                  ? { ...s, pools: s.pools.map((p, j) => (j === pIdx ? { ...p, count: Number(e.target.value) } : p)) }
                                  : s
                              )
                            )
                          }
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setSections((prev) =>
                              prev.map((s, i) => (i === sIdx ? { ...s, pools: s.pools.filter((_, j) => j !== pIdx) } : s))
                            )
                          }
                          className="col-span-1 text-red-600 cursor-pointer"
                          aria-label="Remove pool"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setSections((prev) => [
                    ...prev,
                    { title: `Section ${prev.length + 1}`, allowBack: true, timeLimitMinutes: null, questionIds: [], pools: [] },
                  ])
                }
              >
                <Plus className="w-4 h-4" />
                Add Section
              </Button>
            </div>
          )}

          {/* Step 3: Proctoring Presets */}
          {step === 3 && (
            <div className="space-y-5">
              <div className="grid grid-cols-3 gap-3">
                {(['LOW', 'MEDIUM', 'HIGH'] as const).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                      proctorConfig.preset === preset
                        ? 'border-[#0E7C5D] bg-[#E8FAF3] dark:bg-[#47E2B5]/15 dark:border-[#47E2B5]'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="text-sm font-bold text-slate-900 dark:text-white">{preset} Strictness</div>
                    <div className="text-xs text-slate-500 mt-1">
                      {preset === 'LOW'
                        ? 'Fullscreen + tab/copy lockdown, no webcam'
                        : preset === 'MEDIUM'
                        ? 'Webcam (30s) + mic level + 6 max violations'
                        : 'Webcam (20s) + strict face/mic + 3 max violations'}
                    </div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm pt-2">
                {[
                  { key: 'requireWebcam' as const, label: 'Require webcam & snapshots' },
                  { key: 'requireFullscreen' as const, label: 'Require fullscreen mode' },
                  { key: 'requireMicrophone' as const, label: 'Monitor microphone volume (no recording)' },
                  { key: 'detectTabSwitch' as const, label: 'Detect tab switches & window blur' },
                  { key: 'blockCopyPaste' as const, label: 'Block copy/paste & restricted shortcuts' },
                  { key: 'faceDetectionEnabled' as const, label: 'In-browser face presence analysis' },
                ].map((opt) => (
                  <label key={opt.key} className="flex items-center gap-2.5 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={proctorConfig[opt.key]}
                      onChange={(e) => setProctorConfig((p) => ({ ...p, [opt.key]: e.target.checked }))}
                    />
                    {opt.label}
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Max Violations Before Auto-Submit</label>
                  <Input
                    type="number"
                    min={1}
                    max={50}
                    value={proctorConfig.maxViolations}
                    onChange={(e) => setProctorConfig((p) => ({ ...p, maxViolations: Number(e.target.value) }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Snapshot Interval (seconds)</label>
                  <Input
                    type="number"
                    min={10}
                    max={300}
                    value={proctorConfig.snapshotIntervalSec}
                    onChange={(e) => setProctorConfig((p) => ({ ...p, snapshotIntervalSec: Number(e.target.value) }))}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Step 4: Assign Batches */}
          {step === 4 && (
            <div className="space-y-3">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">Assign to Student Batches</div>
              <div className="space-y-2">
                {(batchesQuery.data?.batches ?? []).map((b) => {
                  const checked = selectedBatchIds.includes(b.id);
                  return (
                    <label
                      key={b.id}
                      className="flex items-center justify-between p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedBatchIds((prev) =>
                              checked ? prev.filter((id) => id !== b.id) : [...prev, b.id]
                            )
                          }
                        />
                        <span className="text-sm font-medium text-slate-900 dark:text-white">{b.name}</span>
                      </div>
                      <span className="text-xs font-mono text-slate-500 tabular-nums">{b.memberCount} students</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Step 5: Review & Publish */}
          {step === 5 && (
            <div className="space-y-4 text-sm">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">{title || 'Untitled Exam'}</div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  {subject} · {durationMinutes} min · Pass {passPercent}% · {sections.length} section(s) · {selectedBatchIds.length} batch(es) assigned
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  Proctoring: {proctorConfig.preset} (Webcam: {proctorConfig.requireWebcam ? 'Yes' : 'No'}, Fullscreen:{' '}
                  {proctorConfig.requireFullscreen ? 'Yes' : 'No'}, Max Violations: {proctorConfig.maxViolations})
                </div>
              </div>
              <p className="text-xs text-slate-500">
                Save as draft to keep editing, or publish immediately to make the exam visible to assigned students within its schedule window.
              </p>
            </div>
          )}

          {/* Wizard Footer */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <Button variant="outline" onClick={() => setStep((s) => Math.max(1, s - 1))} disabled={step === 1}>
              <ArrowLeft className="w-4 h-4" />
              Back
            </Button>

            <div className="flex items-center gap-2">
              {step < 5 ? (
                <Button onClick={() => setStep((s) => Math.min(5, s + 1))}>
                  Next Step
                  <ArrowRight className="w-4 h-4" />
                </Button>
              ) : (
                <>
                  <Button variant="outline" onClick={() => handleCreateExam(false)} disabled={savingExam || !title.trim()}>
                    Save as Draft
                  </Button>
                  <Button onClick={() => handleCreateExam(true)} disabled={savingExam || !title.trim()}>
                    <CheckCircle2 className="w-4 h-4" />
                    {savingExam ? 'Publishing...' : 'Create & Publish'}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      </Modal>

      {/* Student Preview Modal */}
      <Modal
        open={Boolean(previewData)}
        onClose={() => setPreviewData(null)}
        title={previewData ? `Student Paper Preview: ${previewData.exam.title}` : 'Preview'}
        description="Sample frozen paper drawn with a deterministic preview seed (answer keys stripped)."
        maxWidth="max-w-3xl"
      >
        {previewData && (
          <div className="space-y-4">
            <div className="text-xs font-mono text-slate-500">
              {previewData.paper.questions.length} questions · {previewData.paper.maxScore} total marks · Seed {previewData.paper.seed}
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {previewData.paper.questions.map((q) => (
                <div key={q.questionId} className="py-3.5 space-y-1.5">
                  <div className="text-xs text-slate-500 font-mono tabular-nums">
                    Q{q.questionNo} · {q.sectionTitle} · {QUESTION_TYPE_LABELS[q.type]} · +{q.marks}m
                  </div>
                  <SafeMarkdown text={q.text} className="text-sm text-slate-900 dark:text-slate-100" />
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* Accommodations Modal */}
      <Modal
        open={Boolean(accExam)}
        onClose={() => setAccExam(null)}
        title={`Student Accommodations — ${accExam?.title ?? ''}`}
        description="Grant extra time or alternative proctoring arrangements for an individual student. All changes are audit-logged."
      >
        <form onSubmit={handleSaveAccommodation} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Student</label>
            <Select required value={accUserId} onChange={(e) => setAccUserId(e.target.value)}>
              {(studentsQuery.data?.users ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.email})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Extra Time Percentage (%)</label>
            <Input type="number" min={0} max={200} value={accExtraPct} onChange={(e) => setAccExtraPct(Number(e.target.value))} />
          </div>
          <div className="space-y-2 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={accWaiveCam} onChange={(e) => setAccWaiveCam(e.target.checked)} />
              Waive webcam monitoring requirement
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={accWaiveMic} onChange={(e) => setAccWaiveMic(e.target.checked)} />
              Waive microphone level monitoring
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={accWaiveFs} onChange={(e) => setAccWaiveFs(e.target.checked)} />
              Waive strict fullscreen requirement
            </label>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Audit Notes</label>
            <Textarea rows={2} value={accNotes} onChange={(e) => setAccNotes(e.target.value)} placeholder="Reference accommodation office approval..." />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAccExam(null)}>Cancel</Button>
            <Button type="submit">Save Accommodation</Button>
          </div>
        </form>
      </Modal>
      {/* Exam Session Batch & Bulk CSV Import Modal */}
      <ExamBatchModal
        examId={batchExam?.id ?? null}
        examTitle={batchExam?.title}
        open={Boolean(batchExam)}
        onClose={() => setBatchExam(null)}
      />
    </AppShell>
  );
}
