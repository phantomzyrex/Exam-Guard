import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock,
  Contrast,
  Flag,
  Maximize2,
  PauseCircle,
  PanelRightClose,
  PanelRightOpen,
  WifiOff,
  CheckCircle2,
  Eraser,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn, formatDurationMs } from '../../lib/cn';
import { useUiStore } from '../../store/uiStore';
import { Button, Input, Modal, SafeMarkdown, SkeletonRows, Textarea } from '../../components/ui/Primitives';
import { useProctorMonitor } from '../proctoring/useProctorMonitor';
import type { FrozenPaper, ProctorConfig, StudentResponse } from '../../shared/types';

interface AttemptBootstrapResponse {
  serverNow: string;
  attempt: {
    id: string;
    examId: string;
    attemptNo: number;
    status: 'ACTIVE' | 'PAUSED' | 'SUBMITTED' | 'AUTO_SUBMITTED' | 'TERMINATED';
    startedAt: string;
    deadlineAt: string;
    violationCount: number;
    riskScore: number;
    receiptId: string | null;
    currentQuestionNo: number;
  };
  exam: {
    id: string;
    title: string;
    subject: string;
    instructions: string;
    durationMinutes: number;
    proctorConfig: ProctorConfig;
  };
  timer: {
    deadlineAt: string;
    remainingMs: number;
    isExpired: boolean;
  };
  paper: FrozenPaper;
  answers: Array<{
    questionId: string;
    response: StudentResponse | null;
    markedForReview: boolean;
    visited: boolean;
    timeSpentMs: number;
  }>;
}

interface LocalAnswerState {
  response: StudentResponse | null;
  markedForReview: boolean;
  visited: boolean;
  dirty?: boolean;
}

function isAnswered(resp: StudentResponse | null | undefined): boolean {
  if (!resp) return false;
  if (resp.optionId) return true;
  if (resp.optionIds && resp.optionIds.length > 0) return true;
  if (typeof resp.booleanValue === 'boolean') return true;
  if (resp.numericValue !== null && resp.numericValue !== undefined && !Number.isNaN(resp.numericValue)) return true;
  if (resp.textValue && resp.textValue.trim().length > 0) return true;
  return false;
}

export function ExamSessionPage() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const navigate = useNavigate();
  const { fontSize, setFontSize, highContrast, toggleHighContrast, addToast } = useUiStore();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<AttemptBootstrapResponse | null>(null);
  const [status, setStatus] = useState<AttemptBootstrapResponse['attempt']['status']>('ACTIVE');
  const [pauseReason, setPauseReason] = useState<string | null>(null);
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const [violationCount, setViolationCount] = useState<number>(0);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<string, LocalAnswerState>>({});
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'queued'>('saved');
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const questionStartRef = useRef<number>(Date.now());
  const debounceTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const offlineQueueRef = useRef<Record<string, { response: StudentResponse | null; markedForReview: boolean; timeSpentDeltaMs: number; currentQuestionNo: number }>>({});

  // Load attempt state & frozen paper from server
  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!attemptId) return;
      try {
        const res = await apiFetch<AttemptBootstrapResponse>(`/api/attempts/${attemptId}`);
        if (cancelled) return;
        if (res.attempt.status === 'SUBMITTED' || res.attempt.status === 'AUTO_SUBMITTED' || res.attempt.status === 'TERMINATED') {
          navigate(`/student/attempt/${attemptId}/result`, { replace: true });
          return;
        }
        setData(res);
        setStatus(res.attempt.status);
        setRemainingMs(res.timer.remainingMs);
        setViolationCount(res.attempt.violationCount);
        setCurrentIdx(Math.max(0, Math.min(res.paper.questions.length - 1, (res.attempt.currentQuestionNo || 1) - 1)));

        const map: Record<string, LocalAnswerState> = {};
        for (const a of res.answers) {
          map[a.questionId] = {
            response: a.response,
            markedForReview: a.markedForReview,
            visited: a.visited,
          };
        }
        const firstQ = res.paper.questions[0];
        if (firstQ && !map[firstQ.questionId]) {
          map[firstQ.questionId] = { response: null, markedForReview: false, visited: true };
        }
        setAnswers(map);
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load examination session.');
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [attemptId, navigate]);

  // Client countdown ticks every second strictly derived from server-synced remainingMs
  useEffect(() => {
    if (loading || status !== 'ACTIVE') return;
    const id = setInterval(() => {
      setRemainingMs((prev) => Math.max(0, prev - 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [loading, status]);

  const currentQuestion = data?.paper.questions[currentIdx] ?? null;

  const persistAnswerToServer = useCallback(
    async (questionId: string, payload: { response: StudentResponse | null; markedForReview: boolean; timeSpentDeltaMs: number; currentQuestionNo: number }) => {
      if (!attemptId) return;
      if (!navigator.onLine) {
        offlineQueueRef.current[questionId] = payload;
        setSaveState('queued');
        return;
      }
      setSaveState('saving');
      try {
        const res = await apiFetch<{ remainingMs: number }>(`/api/attempts/${attemptId}/answers/${questionId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        delete offlineQueueRef.current[questionId];
        setRemainingMs(res.remainingMs);
        setSaveState(Object.keys(offlineQueueRef.current).length > 0 ? 'queued' : 'saved');
      } catch (err) {
        if (!navigator.onLine) {
          offlineQueueRef.current[questionId] = payload;
          setSaveState('queued');
        } else if (err instanceof Error && err.message.toLowerCase().includes('deadline')) {
          navigate(`/student/attempt/${attemptId}/result`, { replace: true });
        }
      }
    },
    [attemptId, navigate]
  );

  // Flush offline queued answers immediately when network reconnects
  useEffect(() => {
    const flush = async () => {
      const entries = Object.entries(offlineQueueRef.current);
      if (entries.length === 0) return;
      for (const [qId, payload] of entries) {
        await persistAnswerToServer(qId, payload);
      }
      addToast({ title: 'Connection restored', description: 'Queued answers synced to server.', variant: 'success' });
    };
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, [addToast, persistAnswerToServer]);

  const updateAnswer = useCallback(
    (questionId: string, response: StudentResponse | null, immediate: boolean = false) => {
      const deltaMs = Math.min(300_000, Date.now() - questionStartRef.current);
      questionStartRef.current = Date.now();
      let marked = false;
      setAnswers((prev) => {
        marked = prev[questionId]?.markedForReview ?? false;
        return {
          ...prev,
          [questionId]: { response, markedForReview: marked, visited: true, dirty: true },
        };
      });

      if (debounceTimersRef.current[questionId]) {
        clearTimeout(debounceTimersRef.current[questionId]);
      }

      const payload = {
        response,
        markedForReview: marked,
        timeSpentDeltaMs: deltaMs,
        currentQuestionNo: currentIdx + 1,
      };

      if (immediate) {
        persistAnswerToServer(questionId, payload);
      } else {
        setSaveState('saving');
        debounceTimersRef.current[questionId] = setTimeout(() => {
          persistAnswerToServer(questionId, payload);
        }, 550);
      }
    },
    [currentIdx, persistAnswerToServer]
  );

  const toggleMarkForReview = useCallback(() => {
    if (!currentQuestion) return;
    const qId = currentQuestion.questionId;
    const cur = answers[qId] ?? { response: null, markedForReview: false, visited: true };
    const nextMarked = !cur.markedForReview;
    setAnswers((prev) => ({
      ...prev,
      [qId]: { ...cur, markedForReview: nextMarked, visited: true },
    }));
    persistAnswerToServer(qId, {
      response: cur.response,
      markedForReview: nextMarked,
      timeSpentDeltaMs: 0,
      currentQuestionNo: currentIdx + 1,
    });
  }, [answers, currentIdx, currentQuestion, persistAnswerToServer]);

  const goToQuestion = useCallback(
    (targetIndex: number) => {
      if (!data) return;
      const bounded = Math.max(0, Math.min(data.paper.questions.length - 1, targetIndex));
      const targetQ = data.paper.questions[bounded];
      const currentQ = data.paper.questions[currentIdx];

      // Enforce per-section allowBack=false constraint
      if (currentQ && targetQ && bounded < currentIdx) {
        const curSec = data.paper.sections.find((s) => s.sectionId === currentQ.sectionId);
        if (curSec && !curSec.allowBack) {
          addToast({
            title: 'Backward navigation disabled',
            description: `${curSec.title} does not allow returning to previous questions.`,
            variant: 'warning',
          });
          return;
        }
      }

      questionStartRef.current = Date.now();
      setCurrentIdx(bounded);
      setAnswers((prev) => ({
        ...prev,
        [targetQ.questionId]: prev[targetQ.questionId]
          ? { ...prev[targetQ.questionId], visited: true }
          : { response: null, markedForReview: false, visited: true },
      }));
    },
    [addToast, currentIdx, data]
  );

  // Keyboard navigation: Alt+ArrowRight / Alt+ArrowLeft
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        goToQuestion(currentIdx + 1);
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        goToQuestion(currentIdx - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentIdx, goToQuestion]);

  const handleEnded = useCallback(
    (reason: string) => {
      addToast({
        title: reason === 'MAX_VIOLATIONS' ? 'Exam Auto-Submitted' : reason === 'TIME_EXPIRED' ? 'Time Expired' : 'Session Ended',
        description:
          reason === 'MAX_VIOLATIONS'
            ? 'Maximum violation threshold reached. Your responses were saved and flagged for review.'
            : 'Your examination has concluded.',
        variant: 'warning',
      });
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      navigate(`/student/attempt/${attemptId}/result`, { replace: true });
    },
    [addToast, attemptId, navigate]
  );

  const proctor = useProctorMonitor({
    attemptId: attemptId || '',
    active: !loading && status === 'ACTIVE',
    config: data?.exam.proctorConfig ?? null,
    currentQuestionNo: currentIdx + 1,
    videoRef,
    onTimerSync: useCallback((ms: number) => setRemainingMs(ms), []),
    onPaused: useCallback((reason: string) => {
      setStatus('PAUSED');
      setPauseReason(reason);
    }, []),
    onResumed: useCallback((ms: number) => {
      setStatus('ACTIVE');
      setPauseReason(null);
      setRemainingMs(ms);
      addToast({ title: 'Exam resumed by proctor', variant: 'success' });
    }, [addToast]),
    onTimeExtended: useCallback(
      (mins: number, ms: number, msg: string) => {
        setRemainingMs(ms);
        addToast({ title: `+${mins} minutes added`, description: msg, variant: 'success' });
      },
      [addToast]
    ),
    onEnded: handleEnded,
    onViolationCountChange: setViolationCount,
  });

  const handleSubmit = async () => {
    if (!attemptId) return;
    setSubmitting(true);
    try {
      // Flush any pending local edits before final submit
      for (const [qId, payload] of Object.entries(offlineQueueRef.current)) {
        await persistAnswerToServer(qId, payload);
      }
      await apiFetch(`/api/attempts/${attemptId}/submit`, { method: 'POST' });
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      navigate(`/student/attempt/${attemptId}/result`, { replace: true });
    } catch (err) {
      addToast({ title: 'Submission error', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
      setSubmitting(false);
    }
  };

  const stats = useMemo(() => {
    if (!data) return { answered: 0, marked: 0, unanswered: 0 };
    let answered = 0;
    let marked = 0;
    for (const q of data.paper.questions) {
      const st = answers[q.questionId];
      if (isAnswered(st?.response)) answered++;
      if (st?.markedForReview) marked++;
    }
    return { answered, marked, unanswered: data.paper.questions.length - answered };
  }, [answers, data]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 p-8 max-w-4xl mx-auto">
        <SkeletonRows count={6} />
      </div>
    );
  }

  if (loadError || !data || !currentQuestion) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4">
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">Unable to open exam session</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">{loadError || 'Attempt data could not be loaded.'}</p>
          <Button onClick={() => navigate('/student')}>Return to Dashboard</Button>
        </div>
      </div>
    );
  }

  const timerTone =
    remainingMs <= 3 * 60_000
      ? 'text-red-700 dark:text-red-400 border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50'
      : remainingMs <= 10 * 60_000
      ? 'text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50'
      : 'text-slate-900 dark:text-white border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70';

  const textScaleClass = fontSize === 'lg' ? 'text-lg' : fontSize === 'sm' ? 'text-sm' : 'text-base';
  const curAns = answers[currentQuestion.questionId] ?? { response: null, markedForReview: false, visited: true };
  const activeWarning = proctor.warnings[0] ?? null;

  return (
    <div className={cn('min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100', highContrast && 'high-contrast')}>
      {/* Minimal Distraction-Free Top Bar */}
      <header className="h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 sticky top-0 z-30">
        <div className="min-w-0 flex items-center gap-4">
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">{data.exam.title}</h1>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <span className="font-mono tabular-nums">
                Question {currentIdx + 1} of {data.paper.questions.length}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Violations {violationCount}/{data.exam.proctorConfig.maxViolations}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {saveState === 'saving' ? 'Saving...' : saveState === 'queued' ? 'Queued offline' : 'All answers saved'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Accessibility Controls */}
          <div className="hidden md:flex items-center gap-1 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5">
            {(['sm', 'md', 'lg'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setFontSize(sz)}
                aria-label={`Set font size ${sz}`}
                className={cn(
                  'px-2 py-1 text-xs font-medium rounded cursor-pointer',
                  fontSize === sz
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                )}
              >
                {sz === 'sm' ? 'A-' : sz === 'md' ? 'A' : 'A+'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={toggleHighContrast}
            aria-label="Toggle high contrast mode"
            className={cn(
              'hidden sm:inline-flex p-2 rounded-lg border transition-colors cursor-pointer',
              highContrast
                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            )}
          >
            <Contrast className="w-4 h-4" />
          </button>

          {/* Server-Synced Prominent Countdown */}
          <div
            className={cn('inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg border font-mono text-sm sm:text-base font-bold tabular-nums', timerTone)}
            role="timer"
            aria-live="off"
            aria-label={`Time remaining ${formatDurationMs(remainingMs)}`}
          >
            <Clock className="w-4 h-4 shrink-0" />
            <span>{formatDurationMs(remainingMs)}</span>
          </div>

          {/* Visible Webcam Monitoring Bubble */}
          {data.exam.proctorConfig.requireWebcam && (
            <div className="hidden sm:flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              <div className="w-10 h-7 rounded overflow-hidden bg-slate-900 relative shrink-0">
                <video ref={videoRef} muted playsInline className="w-full h-full object-cover" />
              </div>
              <div className="text-[11px] leading-tight">
                <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                  <Camera className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  <span>{proctor.cameraActive ? 'Camera On' : 'Camera Off'}</span>
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  {proctor.faceStatus === 'NO_FACE' ? 'No face' : 'Monitoring'}
                </div>
              </div>
            </div>
          )}

          <Button size="sm" onClick={() => setReviewOpen(true)}>
            Review &amp; Submit
          </Button>
        </div>
      </header>

      {/* Banners: Offline / Fullscreen prompt / Snapshot burst */}
      {!proctor.online && (
        <div className="bg-amber-600 text-white px-6 py-2 text-xs font-medium flex items-center justify-center gap-2" role="alert">
          <WifiOff className="w-4 h-4" />
          <span>You are offline. Answers are queued locally and will sync automatically when reconnected. The exam clock continues on the server.</span>
        </div>
      )}

      {data.exam.proctorConfig.requireFullscreen && !proctor.isFullscreen && (
        <div className="bg-slate-900 dark:bg-slate-800 text-white px-6 py-2 text-xs flex items-center justify-between gap-4">
          <span>Fullscreen mode is required for this proctored examination.</span>
          <button
            type="button"
            onClick={proctor.requestFullscreen}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-white text-slate-900 font-semibold hover:bg-slate-100 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Enter Fullscreen
          </button>
        </div>
      )}

      {proctor.burstNotice && (
        <div className="bg-blue-700 text-white px-6 py-2 text-xs font-medium text-center">
          {proctor.burstNotice}
        </div>
      )}

      {/* Section Navigation Bar */}
      <div className="px-4 sm:px-6 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 flex items-center justify-between gap-4 overflow-x-auto">
        <div className="flex items-center gap-2">
          {data.paper.sections.map((sec) => {
            const firstIdx = data.paper.questions.findIndex((q) => q.sectionId === sec.sectionId);
            const active = currentQuestion.sectionId === sec.sectionId;
            return (
              <button
                key={sec.sectionId}
                type="button"
                onClick={() => firstIdx >= 0 && goToQuestion(firstIdx)}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                  active
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                )}
              >
                {sec.title} ({sec.questionIds.length})
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setPaletteOpen((v) => !v)}
          aria-label={paletteOpen ? 'Hide question palette' : 'Show question palette'}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
        >
          {paletteOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
          <span className="hidden sm:inline">{paletteOpen ? 'Hide Palette' : 'Show Palette'}</span>
        </button>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex min-h-0">
        {/* Center Question Card */}
        <main className="flex-1 p-4 sm:p-8 overflow-y-auto">
          <div className="max-w-3xl mx-auto space-y-6">
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6">
              {/* Question Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                    Q{currentQuestion.questionNo}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{currentQuestion.sectionTitle}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    +{currentQuestion.marks} marks
                    {currentQuestion.negativeMarks > 0 ? ` / -${currentQuestion.negativeMarks} wrong` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={toggleMarkForReview}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
                    curAns.markedForReview
                      ? 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  )}
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>{curAns.markedForReview ? 'Marked for Review' : 'Mark for Review'}</span>
                </button>
              </div>

              {/* Question Prompt (copy-protected via CSS when enabled) */}
              <div className={cn(textScaleClass, data.exam.proctorConfig.blockCopyPaste && 'no-select-exam')}>
                <SafeMarkdown text={currentQuestion.text} className="text-slate-900 dark:text-slate-100" />
              </div>

              {/* Answer Input per Question Type */}
              <div className="pt-2 space-y-3">
                {currentQuestion.type === 'SINGLE_MCQ' && (
                  <fieldset className="space-y-2.5">
                    <legend className="sr-only">Choose one option</legend>
                    {currentQuestion.options.map((opt, idx) => {
                      const selected = curAns.response?.optionId === opt.id;
                      return (
                        <label
                          key={opt.id}
                          className={cn(
                            'flex items-start gap-3.5 p-4 rounded-xl border transition-colors cursor-pointer',
                            selected
                              ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 dark:border-blue-500'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          )}
                        >
                          <input
                            type="radio"
                            name={`q-${currentQuestion.questionId}`}
                            checked={selected}
                            onChange={() => updateAnswer(currentQuestion.questionId, { optionId: opt.id }, true)}
                            className="mt-1 h-4 w-4 text-blue-700 focus:ring-blue-600"
                          />
                          <span className={cn('flex-1 text-slate-800 dark:text-slate-200', textScaleClass)}>
                            <span className="font-mono text-xs font-semibold text-slate-500 mr-2">
                              {String.fromCharCode(65 + idx)}.
                            </span>
                            {opt.text}
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                )}

                {currentQuestion.type === 'MULTI_MCQ' && (
                  <fieldset className="space-y-2.5">
                    <legend className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                      Select all correct options (partial credit applies).
                    </legend>
                    {currentQuestion.options.map((opt, idx) => {
                      const list = curAns.response?.optionIds ?? [];
                      const checked = list.includes(opt.id);
                      const toggle = () => {
                        const next = checked ? list.filter((id) => id !== opt.id) : [...list, opt.id];
                        updateAnswer(currentQuestion.questionId, next.length > 0 ? { optionIds: next } : null, true);
                      };
                      return (
                        <label
                          key={opt.id}
                          className={cn(
                            'flex items-start gap-3.5 p-4 rounded-xl border transition-colors cursor-pointer',
                            checked
                              ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 dark:border-blue-500'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={toggle}
                            className="mt-1 h-4 w-4 rounded text-blue-700 focus:ring-blue-600"
                          />
                          <span className={cn('flex-1 text-slate-800 dark:text-slate-200', textScaleClass)}>
                            <span className="font-mono text-xs font-semibold text-slate-500 mr-2">
                              {String.fromCharCode(65 + idx)}.
                            </span>
                            {opt.text}
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                )}

                {currentQuestion.type === 'TRUE_FALSE' && (
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { label: 'True', val: true },
                      { label: 'False', val: false },
                    ].map((choice) => {
                      const selected = curAns.response?.booleanValue === choice.val;
                      return (
                        <button
                          key={choice.label}
                          type="button"
                          onClick={() => updateAnswer(currentQuestion.questionId, { booleanValue: choice.val }, true)}
                          className={cn(
                            'py-4 px-5 rounded-xl border text-sm font-semibold transition-colors cursor-pointer',
                            selected
                              ? 'border-blue-600 bg-blue-50 text-blue-800 dark:bg-blue-950/50 dark:text-blue-200 dark:border-blue-500'
                              : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                          )}
                        >
                          {choice.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {currentQuestion.type === 'NUMERIC' && (
                  <div className="max-w-xs space-y-1.5">
                    <label htmlFor="numeric-answer" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Numeric Value
                    </label>
                    <Input
                      id="numeric-answer"
                      type="number"
                      step="any"
                      value={curAns.response?.numericValue ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        updateAnswer(
                          currentQuestion.questionId,
                          raw === '' ? null : { numericValue: Number(raw) },
                          false
                        );
                      }}
                      onBlur={() =>
                        persistAnswerToServer(currentQuestion.questionId, {
                          response: curAns.response,
                          markedForReview: curAns.markedForReview,
                          timeSpentDeltaMs: 0,
                          currentQuestionNo: currentIdx + 1,
                        })
                      }
                      placeholder="Enter numeric answer"
                      className="font-mono text-base tabular-nums"
                    />
                  </div>
                )}

                {currentQuestion.type === 'SHORT_TEXT' && (
                  <div className="space-y-1.5">
                    <label htmlFor="short-text-answer" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Short Answer
                    </label>
                    <Input
                      id="short-text-answer"
                      value={curAns.response?.textValue ?? ''}
                      onChange={(e) => updateAnswer(currentQuestion.questionId, { textValue: e.target.value }, false)}
                      onBlur={() =>
                        persistAnswerToServer(currentQuestion.questionId, {
                          response: curAns.response,
                          markedForReview: curAns.markedForReview,
                          timeSpentDeltaMs: 0,
                          currentQuestionNo: currentIdx + 1,
                        })
                      }
                      placeholder="Type your concise answer..."
                    />
                  </div>
                )}

                {currentQuestion.type === 'ESSAY' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <label htmlFor="essay-answer">Written Response (Manual Rubric Grading)</label>
                      <span className="font-mono tabular-nums">
                        {(curAns.response?.textValue ?? '').trim().split(/\s+/).filter(Boolean).length} words
                      </span>
                    </div>
                    <Textarea
                      id="essay-answer"
                      rows={9}
                      value={curAns.response?.textValue ?? ''}
                      onChange={(e) => updateAnswer(currentQuestion.questionId, { textValue: e.target.value }, false)}
                      onBlur={() =>
                        persistAnswerToServer(currentQuestion.questionId, {
                          response: curAns.response,
                          markedForReview: curAns.markedForReview,
                          timeSpentDeltaMs: 0,
                          currentQuestionNo: currentIdx + 1,
                        })
                      }
                      placeholder="Write a clear, structured response covering all aspects of the prompt..."
                      className={textScaleClass}
                    />
                  </div>
                )}
              </div>

              {/* Footer Navigation Controls */}
              <div className="pt-5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() => goToQuestion(currentIdx - 1)}
                    disabled={currentIdx === 0}
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Previous
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => updateAnswer(currentQuestion.questionId, null, true)}
                    disabled={!isAnswered(curAns.response)}
                  >
                    <Eraser className="w-4 h-4" />
                    Clear Answer
                  </Button>
                </div>

                {currentIdx < data.paper.questions.length - 1 ? (
                  <Button onClick={() => goToQuestion(currentIdx + 1)}>
                    Save &amp; Next
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                ) : (
                  <Button onClick={() => setReviewOpen(true)}>
                    Review &amp; Submit Exam
                  </Button>
                )}
              </div>
            </div>
          </div>
        </main>

        {/* Right Collapsible Question Palette */}
        {paletteOpen && (
          <aside className="w-72 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 overflow-y-auto hidden lg:block">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Question Palette</h2>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-400">
              <div className="flex items-center justify-between">
                <span>Answered</span>
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">{stats.answered}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Unanswered</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-200 tabular-nums">{stats.unanswered}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Review</span>
                <span className="font-mono font-semibold text-amber-700 dark:text-amber-400 tabular-nums">{stats.marked}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Total</span>
                <span className="font-mono font-semibold tabular-nums">{data.paper.questions.length}</span>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-5 gap-2">
              {data.paper.questions.map((q, idx) => {
                const st = answers[q.questionId];
                const answered = isAnswered(st?.response);
                const marked = Boolean(st?.markedForReview);
                const visited = Boolean(st?.visited);
                const isCurrent = idx === currentIdx;

                return (
                  <button
                    key={q.questionId}
                    type="button"
                    onClick={() => goToQuestion(idx)}
                    aria-label={`Question ${q.questionNo}${answered ? ', answered' : ', unanswered'}${marked ? ', marked for review' : ''}`}
                    className={cn(
                      'h-10 rounded-lg font-mono text-xs font-semibold tabular-nums border transition-colors cursor-pointer relative',
                      isCurrent && 'ring-2 ring-blue-600 ring-offset-1 dark:ring-offset-slate-900',
                      marked
                        ? 'bg-amber-50 border-amber-400 text-amber-900 dark:bg-amber-950/60 dark:border-amber-700 dark:text-amber-200'
                        : answered
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : visited
                        ? 'bg-slate-100 border-slate-300 text-slate-800 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200'
                        : 'bg-white border-slate-200 text-slate-600 dark:bg-slate-900 dark:border-slate-800 dark:text-slate-400'
                    )}
                  >
                    {q.questionNo}
                  </button>
                );
              })}
            </div>

            <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-[11px] text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-emerald-600 inline-block" /> Answered
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-amber-100 border border-amber-400 inline-block" /> Marked for Review
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-slate-100 border border-slate-300 inline-block" /> Visited, Unanswered
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded bg-white border border-slate-200 inline-block" /> Not Visited
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Live Warning Modal (System or Proctor) */}
      <Modal
        open={Boolean(activeWarning)}
        onClose={proctor.dismissTopWarning}
        title={activeWarning?.source === 'PROCTOR' ? 'Message from Proctor' : 'Proctoring Warning'}
        maxWidth="max-w-md"
      >
        {activeWarning && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-sm text-amber-950 dark:text-amber-200 leading-relaxed">
                {activeWarning.message}
              </div>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              <span>
                Recorded Violations: {activeWarning.violationCount} / {activeWarning.maxViolations}
              </span>
              <span>Logged for review</span>
            </div>
            <div className="flex justify-end">
              <Button onClick={proctor.dismissTopWarning}>Acknowledge &amp; Continue</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Proctor Paused Overlay */}
      {status === 'PAUSED' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4">
            <PauseCircle className="w-10 h-10 text-amber-600 mx-auto" />
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Examination Paused</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {pauseReason || 'A proctor has temporarily paused your session. Your timer is frozen until the proctor resumes your attempt.'}
            </p>
            <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              Remaining Time Held: {formatDurationMs(remainingMs)}
            </div>
          </div>
        </div>
      )}

      {/* Review & Submit Confirmation Modal */}
      <Modal
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title="Review & Submit Examination"
        description="Double-check your progress before finalizing. Once submitted, answers cannot be modified."
      >
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{stats.answered}</div>
              <div className="text-xs text-slate-500">Answered</div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">{stats.unanswered}</div>
              <div className="text-xs text-slate-500">Unanswered</div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="font-mono text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">{stats.marked}</div>
              <div className="text-xs text-slate-500">Marked Review</div>
            </div>
          </div>

          {stats.unanswered > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              You still have {stats.unanswered} unanswered question{stats.unanswered === 1 ? '' : 's'}. You can jump back using the palette or submit now.
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setReviewOpen(false)}>
              Return to Exam
            </Button>
            <Button onClick={handleSubmit} disabled={submitting}>
              <CheckCircle2 className="w-4 h-4" />
              {submitting ? 'Submitting...' : 'Confirm Final Submit'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
