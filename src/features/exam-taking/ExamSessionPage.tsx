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
  Calculator,
  NotebookPen,
  Keyboard,
  Eye,
  Strikethrough,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch } from '../../lib/api';
import { cn, formatDurationMs } from '../../lib/cn';
import { useUiStore } from '../../store/uiStore';
import { Button, Input, Modal, SafeMarkdown, SkeletonRows, Textarea } from '../../components/ui/Primitives';
import { AnimatedProgressBar, EASE_SMOOTH, SPRING_SNAPPY } from '../../components/ui/MotionPrimitives';
import { useProctorMonitor } from '../proctoring/useProctorMonitor';
import {
  KeyboardShortcutsModal,
  ScientificCalculatorDrawer,
  ScratchpadDrawer,
} from './ExamToolsPanel';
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
  const [paletteFilter, setPaletteFilter] = useState<'ALL' | 'UNANSWERED' | 'FLAGGED'>('ALL');
  const [navDirection, setNavDirection] = useState<1 | -1>(1);
  const [calcOpen, setCalcOpen] = useState(false);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [eliminatedOpts, setEliminatedOpts] = useState<Record<string, string[]>>({});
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
      setNavDirection(bounded >= currentIdx ? 1 : -1);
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

  const toggleEliminateOption = useCallback((questionId: string, optionId: string) => {
    setEliminatedOpts((prev) => {
      const list = prev[questionId] ?? [];
      const next = list.includes(optionId)
        ? list.filter((id) => id !== optionId)
        : [...list, optionId];
      return { ...prev, [questionId]: next };
    });
  }, []);

  // Keyboard shortcuts: Alt+Arrow / Alt+N / Alt+P / Alt+F / Alt+C / Alt+S / Alt+Z / ? / 1-4
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.altKey && (e.key === 'ArrowRight' || e.key.toLowerCase() === 'n')) {
        e.preventDefault();
        goToQuestion(currentIdx + 1);
      } else if (e.altKey && (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'p')) {
        e.preventDefault();
        goToQuestion(currentIdx - 1);
      } else if (e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleMarkForReview();
      } else if (e.altKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setCalcOpen((v) => !v);
      } else if (e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setScratchpadOpen((v) => !v);
      } else if (e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setZenMode((v) => !v);
      } else if (!inInput && e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (!inInput && !e.altKey && !e.ctrlKey && !e.metaKey && /^[1-4]$/.test(e.key)) {
        if (currentQuestion?.type === 'SINGLE_MCQ') {
          const optIdx = Number(e.key) - 1;
          const opt = currentQuestion.options[optIdx];
          if (opt) {
            e.preventDefault();
            updateAnswer(currentQuestion.questionId, { optionId: opt.id }, true);
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentIdx, currentQuestion, goToQuestion, toggleMarkForReview, updateAnswer]);

  const handleEnded = useCallback(
    (reason: string) => {
      try {
        if (attemptId) sessionStorage.removeItem(`examguard_scratchpad_${attemptId}`);
      } catch {
        // ignore
      }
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
      try {
        sessionStorage.removeItem(`examguard_scratchpad_${attemptId}`);
      } catch {
        // ignore
      }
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
    if (!data) return { answered: 0, marked: 0, unanswered: 0, percent: 0 };
    let answered = 0;
    let marked = 0;
    for (const q of data.paper.questions) {
      const st = answers[q.questionId];
      if (isAnswered(st?.response)) answered++;
      if (st?.markedForReview) marked++;
    }
    const total = data.paper.questions.length;
    return {
      answered,
      marked,
      unanswered: total - answered,
      percent: total > 0 ? Math.round((answered / total) * 100) : 0,
    };
  }, [answers, data]);

  const sectionAudit = useMemo(() => {
    if (!data) return [];
    return data.paper.sections.map((sec) => {
      const qs = data.paper.questions
        .map((q, idx) => ({ q, idx }))
        .filter(({ q }) => q.sectionId === sec.sectionId);
      let answered = 0;
      const unansweredItems: Array<{ questionNo: number; idx: number }> = [];
      const flaggedItems: Array<{ questionNo: number; idx: number }> = [];
      for (const { q, idx } of qs) {
        const st = answers[q.questionId];
        if (isAnswered(st?.response)) {
          answered++;
        } else {
          unansweredItems.push({ questionNo: q.questionNo, idx });
        }
        if (st?.markedForReview) {
          flaggedItems.push({ questionNo: q.questionNo, idx });
        }
      }
      return {
        sectionId: sec.sectionId,
        title: sec.title,
        total: qs.length,
        answered,
        unansweredItems,
        flaggedItems,
        percent: qs.length > 0 ? Math.round((answered / qs.length) * 100) : 0,
      };
    });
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
                ? 'border-[#0E7C5D] bg-[#E8FAF3] text-[#0E7C5D] dark:bg-[#47E2B5]/15 dark:text-[#47E2B5]'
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

      {/* Animated Completion Progress Bar */}
      <AnimatedProgressBar
        percent={stats.percent}
        ariaLabel="Exam completion progress"
        className="h-1 rounded-none bg-[#E1F0EA] dark:bg-[#1E2930]"
      />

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
        <div className="bg-[#192024] text-[#47E2B5] px-6 py-2 text-xs font-medium text-center">
          {proctor.burstNotice}
        </div>
      )}

      {/* Section Navigation & Exam Tools Bar */}
      <div className="px-4 sm:px-6 py-2 border-b border-[#D4E6DF] dark:border-[#26323B] bg-white dark:bg-[#192024]/90 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {data.paper.sections.map((sec) => {
            const firstIdx = data.paper.questions.findIndex((q) => q.sectionId === sec.sectionId);
            const active = currentQuestion.sectionId === sec.sectionId;
            return (
              <button
                key={sec.sectionId}
                type="button"
                onClick={() => firstIdx >= 0 && goToQuestion(firstIdx)}
                className={cn(
                  'relative px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                  active
                    ? 'text-[#47E2B5] dark:text-[#141A1F] font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-[#ECF7F2] dark:hover:bg-[#232D35]'
                )}
              >
                {active && (
                  <motion.span
                    layoutId="exam-section-pill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg bg-[#191F26] dark:bg-[#47E2B5]"
                  />
                )}
                <span className="relative z-10">
                  {sec.title} ({sec.questionIds.length})
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setCalcOpen((v) => !v)}
            aria-label="Toggle scientific calculator"
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
              calcOpen
                ? 'border-[#0E7C5D] bg-[#E8FAF3] text-[#0E7C5D] dark:bg-[#47E2B5]/15 dark:text-[#47E2B5] dark:border-[#47E2B5]'
                : 'border-[#D4E6DF] dark:border-[#2C3942] text-slate-600 dark:text-slate-300 hover:bg-[#ECF7F2] dark:hover:bg-[#232D35]'
            )}
          >
            <Calculator className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Calculator</span>
          </button>

          <button
            type="button"
            onClick={() => setScratchpadOpen((v) => !v)}
            aria-label="Toggle scratchpad and formula sheet"
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
              scratchpadOpen
                ? 'border-[#0E7C5D] bg-[#E8FAF3] text-[#0E7C5D] dark:bg-[#47E2B5]/15 dark:text-[#47E2B5] dark:border-[#47E2B5]'
                : 'border-[#D4E6DF] dark:border-[#2C3942] text-slate-600 dark:text-slate-300 hover:bg-[#ECF7F2] dark:hover:bg-[#232D35]'
            )}
          >
            <NotebookPen className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Scratchpad</span>
          </button>

          <button
            type="button"
            onClick={() => setZenMode((v) => !v)}
            aria-label="Toggle Zen Focus Mode"
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer',
              zenMode
                ? 'border-[#0E7C5D] bg-[#191F26] text-[#47E2B5] dark:bg-[#47E2B5] dark:text-[#141A1F]'
                : 'border-[#D4E6DF] dark:border-[#2C3942] text-slate-600 dark:text-slate-300 hover:bg-[#ECF7F2] dark:hover:bg-[#232D35]'
            )}
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{zenMode ? 'Exit Zen' : 'Zen Focus'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            aria-label="Show keyboard shortcuts"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium border border-[#D4E6DF] dark:border-[#2C3942] text-slate-600 dark:text-slate-300 hover:bg-[#ECF7F2] dark:hover:bg-[#232D35] transition-colors cursor-pointer"
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>

          {!zenMode && (
            <button
              type="button"
              onClick={() => setPaletteOpen((v) => !v)}
              aria-label={paletteOpen ? 'Hide question palette' : 'Show question palette'}
              className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              {paletteOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
              <span>{paletteOpen ? 'Palette' : 'Show Palette'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex min-h-0">
        {/* Center Question Card with Directional Slide Transitions */}
        <main className="flex-1 p-4 sm:p-8 overflow-y-auto">
          <div className={cn('mx-auto space-y-6 transition-all duration-300', zenMode ? 'max-w-2xl' : 'max-w-3xl')}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={currentQuestion.questionId}
                initial={{ opacity: 0, x: navDirection * 22 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: navDirection * -22 }}
                transition={{ duration: 0.22, ease: EASE_SMOOTH }}
                className="rounded-xl bg-white dark:bg-[#1B2329] border border-[#D4E6DF] dark:border-[#26323B] p-6 sm:p-8 space-y-6 shadow-sm"
              >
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
                    <legend className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Select one answer (press 1–4 or use the strike-through button to eliminate options).
                    </legend>
                    {currentQuestion.options.map((opt, idx) => {
                      const selected = curAns.response?.optionId === opt.id;
                      const eliminated = (eliminatedOpts[currentQuestion.questionId] ?? []).includes(opt.id);
                      return (
                        <div
                          key={opt.id}
                          className={cn(
                            'flex items-start gap-2 rounded-xl border transition-all',
                            selected
                              ? 'border-[#0E7C5D] bg-[#E8FAF3] dark:bg-[#47E2B5]/15 dark:border-[#47E2B5]'
                              : 'border-[#D4E6DF] dark:border-[#26323B] hover:bg-[#F5FBF8] dark:hover:bg-[#222C34]/60'
                          )}
                        >
                          <label className="flex-1 flex items-start gap-3.5 p-4 cursor-pointer">
                            <input
                              type="radio"
                              name={`q-${currentQuestion.questionId}`}
                              checked={selected}
                              onChange={() => updateAnswer(currentQuestion.questionId, { optionId: opt.id }, true)}
                              className="mt-1 h-4 w-4 text-[#0E7C5D] focus:ring-[#47E2B5]"
                            />
                            <span
                              className={cn(
                                'flex-1 text-slate-800 dark:text-slate-200 transition-opacity',
                                textScaleClass,
                                eliminated && !selected && 'line-through opacity-45'
                              )}
                            >
                              <span className="font-mono text-xs font-semibold text-slate-500 mr-2">
                                {String.fromCharCode(65 + idx)}.
                              </span>
                              {opt.text}
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={() => toggleEliminateOption(currentQuestion.questionId, opt.id)}
                            aria-label={eliminated ? `Restore option ${String.fromCharCode(65 + idx)}` : `Eliminate option ${String.fromCharCode(65 + idx)}`}
                            title={eliminated ? 'Restore option' : 'Strike through to eliminate'}
                            className={cn(
                              'mt-3 mr-3 p-1.5 rounded-lg transition-colors cursor-pointer shrink-0',
                              eliminated
                                ? 'bg-[#191F26] text-[#47E2B5] dark:bg-[#47E2B5] dark:text-[#141A1F]'
                                : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-[#26323B]'
                            )}
                          >
                            <Strikethrough className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </fieldset>
                )}

                {currentQuestion.type === 'MULTI_MCQ' && (
                  <fieldset className="space-y-2.5">
                    <legend className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                      Select all correct options (partial credit applies). Use strike-through to eliminate distractors.
                    </legend>
                    {currentQuestion.options.map((opt, idx) => {
                      const list = curAns.response?.optionIds ?? [];
                      const checked = list.includes(opt.id);
                      const eliminated = (eliminatedOpts[currentQuestion.questionId] ?? []).includes(opt.id);
                      const toggle = () => {
                        const next = checked ? list.filter((id) => id !== opt.id) : [...list, opt.id];
                        updateAnswer(currentQuestion.questionId, next.length > 0 ? { optionIds: next } : null, true);
                      };
                      return (
                        <div
                          key={opt.id}
                          className={cn(
                            'flex items-start gap-2 rounded-xl border transition-all',
                            checked
                              ? 'border-[#0E7C5D] bg-[#E8FAF3] dark:bg-[#47E2B5]/15 dark:border-[#47E2B5]'
                              : 'border-[#D4E6DF] dark:border-[#26323B] hover:bg-[#F5FBF8] dark:hover:bg-[#222C34]/60'
                          )}
                        >
                          <label className="flex-1 flex items-start gap-3.5 p-4 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={toggle}
                              className="mt-1 h-4 w-4 rounded text-[#0E7C5D] focus:ring-[#47E2B5]"
                            />
                            <span
                              className={cn(
                                'flex-1 text-slate-800 dark:text-slate-200 transition-opacity',
                                textScaleClass,
                                eliminated && !checked && 'line-through opacity-45'
                              )}
                            >
                              <span className="font-mono text-xs font-semibold text-slate-500 mr-2">
                                {String.fromCharCode(65 + idx)}.
                              </span>
                              {opt.text}
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={() => toggleEliminateOption(currentQuestion.questionId, opt.id)}
                            aria-label={eliminated ? `Restore option ${String.fromCharCode(65 + idx)}` : `Eliminate option ${String.fromCharCode(65 + idx)}`}
                            title={eliminated ? 'Restore option' : 'Strike through to eliminate'}
                            className={cn(
                              'mt-3 mr-3 p-1.5 rounded-lg transition-colors cursor-pointer shrink-0',
                              eliminated
                                ? 'bg-[#191F26] text-[#47E2B5] dark:bg-[#47E2B5] dark:text-[#141A1F]'
                                : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-[#26323B]'
                            )}
                          >
                            <Strikethrough className="w-3.5 h-3.5" />
                          </button>
                        </div>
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
                              ? 'border-[#0E7C5D] bg-[#E8FAF3] text-[#0E7C5D] dark:bg-[#47E2B5]/15 dark:text-[#47E2B5] dark:border-[#47E2B5]'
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
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <label htmlFor="short-text-answer" className="font-medium">Short Answer</label>
                      <span className="font-mono tabular-nums">{(curAns.response?.textValue ?? '').length} chars</span>
                    </div>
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
                        {(curAns.response?.textValue ?? '').trim().split(/\s+/).filter(Boolean).length} words · {(curAns.response?.textValue ?? '').length} chars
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
              </motion.div>
            </AnimatePresence>
          </div>
        </main>

        {/* Right Collapsible Question Palette */}
        <AnimatePresence>
          {paletteOpen && !zenMode && (
            <motion.aside
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.22, ease: EASE_SMOOTH }}
              className="w-76 shrink-0 border-l border-[#D4E6DF] dark:border-[#26323B] bg-white dark:bg-[#192024] p-5 overflow-y-auto hidden lg:block"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#192024] dark:text-white">Question Palette</h2>
                <span className="font-mono text-xs font-semibold text-[#0E7C5D] dark:text-[#47E2B5] tabular-nums">
                  {stats.percent}% done
                </span>
              </div>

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

              {/* Palette Filter Controls */}
              <div className="mt-4 grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#ECF7F2] dark:bg-[#13191D]">
                {([
                  { id: 'ALL', label: 'All' },
                  { id: 'UNANSWERED', label: 'Left' },
                  { id: 'FLAGGED', label: 'Flagged' },
                ] as const).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setPaletteFilter(f.id)}
                    className={cn(
                      'py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer',
                      paletteFilter === f.id
                        ? 'bg-[#191F26] text-[#47E2B5] dark:bg-[#47E2B5] dark:text-[#141A1F]'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="mt-4 grid grid-cols-5 gap-2">
                {data.paper.questions
                  .map((q, idx) => ({ q, idx }))
                  .filter(({ q }) => {
                    const st = answers[q.questionId];
                    if (paletteFilter === 'UNANSWERED') return !isAnswered(st?.response);
                    if (paletteFilter === 'FLAGGED') return Boolean(st?.markedForReview);
                    return true;
                  })
                  .map(({ q, idx }) => {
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
                          'h-10 rounded-lg font-mono text-xs font-semibold tabular-nums border transition-all active:scale-95 cursor-pointer relative',
                          isCurrent && 'ring-2 ring-[#191F26] dark:ring-[#47E2B5] ring-offset-1 dark:ring-offset-[#192024]',
                          marked
                            ? 'bg-amber-50 border-amber-400 text-amber-900 dark:bg-amber-950/60 dark:border-amber-700 dark:text-amber-200'
                            : answered
                            ? 'bg-[#0E7C5D] border-[#0E7C5D] text-white'
                            : visited
                            ? 'bg-slate-100 border-slate-300 text-slate-800 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200'
                            : 'bg-white border-[#D4E6DF] text-slate-600 dark:bg-[#151C21] dark:border-[#26323B] dark:text-slate-400'
                        )}
                      >
                        {q.questionNo}
                      </button>
                    );
                  })}
              </div>

              <div className="mt-6 pt-4 border-t border-[#D4E6DF] dark:border-[#26323B] space-y-2 text-[11px] text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded bg-[#0E7C5D] inline-block" /> Answered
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
            </motion.aside>
          )}
        </AnimatePresence>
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

      {/* Review & Submit Confirmation Modal with Section-Wise Audit Matrix */}
      <Modal
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title="Pre-Submission Audit & Final Submit"
        description="Inspect completion across every section and jump directly to any unanswered or flagged question before finalizing."
        maxWidth="max-w-2xl"
      >
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="p-3.5 rounded-xl bg-[#ECF7F2] dark:bg-[#151C21] border border-[#D4E6DF] dark:border-[#26323B]">
              <div className="font-mono text-xl font-bold text-[#0E7C5D] dark:text-[#47E2B5] tabular-nums">{stats.answered}</div>
              <div className="text-xs text-slate-500">Answered</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#151C21] border border-[#D4E6DF] dark:border-[#26323B]">
              <div className="font-mono text-xl font-bold text-[#192024] dark:text-white tabular-nums">{stats.unanswered}</div>
              <div className="text-xs text-slate-500">Unanswered</div>
            </div>
            <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70">
              <div className="font-mono text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">{stats.marked}</div>
              <div className="text-xs text-slate-500">Marked Review</div>
            </div>
          </div>

          {/* Section-Wise Breakdown */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[#192024] dark:text-white">Section-Wise Progress</div>
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {sectionAudit.map((sec) => (
                <div
                  key={sec.sectionId}
                  className="rounded-xl border border-[#D4E6DF] dark:border-[#26323B] bg-white dark:bg-[#151C21] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#192024] dark:text-white">{sec.title}</span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {sec.answered}/{sec.total} answered ({sec.percent}%)
                    </span>
                  </div>
                  <AnimatedProgressBar percent={sec.percent} className="h-1.5" />
                  {(sec.unansweredItems.length > 0 || sec.flaggedItems.length > 0) && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {sec.unansweredItems.map((item) => (
                        <button
                          key={`u-${item.idx}`}
                          type="button"
                          onClick={() => {
                            setReviewOpen(false);
                            goToQuestion(item.idx);
                          }}
                          className="px-2 py-0.5 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-300 hover:border-[#0E7C5D] hover:text-[#0E7C5D] cursor-pointer"
                        >
                          Jump Q{item.questionNo} (Blank)
                        </button>
                      ))}
                      {sec.flaggedItems.map((item) => (
                        <button
                          key={`f-${item.idx}`}
                          type="button"
                          onClick={() => {
                            setReviewOpen(false);
                            goToQuestion(item.idx);
                          }}
                          className="px-2 py-0.5 rounded-md border border-amber-400 bg-amber-50 dark:bg-amber-950/50 text-[11px] font-mono text-amber-800 dark:text-amber-300 hover:opacity-80 cursor-pointer"
                        >
                          Jump Q{item.questionNo} (Flagged)
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#D4E6DF] dark:border-[#26323B]">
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

      {/* Built-in Advanced Exam Tools Drawers & Shortcuts Modal */}
      <ScientificCalculatorDrawer open={calcOpen} onClose={() => setCalcOpen(false)} />
      {attemptId && (
        <ScratchpadDrawer
          attemptId={attemptId}
          open={scratchpadOpen}
          onClose={() => setScratchpadOpen(false)}
        />
      )}
      <KeyboardShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
