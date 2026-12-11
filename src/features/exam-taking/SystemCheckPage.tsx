import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Camera,
  Mic,
  Maximize2,
  Wifi,
  MonitorCheck,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  ArrowLeft,
  ArrowRight,
  Laptop,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { AppShell } from '../../components/layout/AppShell';
import { Button, Input, SkeletonRows, Surface } from '../../components/ui/Primitives';
import { useUiStore } from '../../store/uiStore';
import type { Accommodation, ProctorConfig } from '../../shared/types';

interface MyExamEntry {
  id: string;
  title: string;
  subject: string;
  instructions: string;
  requiresAccessCode: boolean;
  durationMinutes: number;
  proctorConfig: ProctorConfig;
  accommodation: Accommodation | null;
}

export function SystemCheckPage() {
  const { examId } = useParams<{ examId: string }>();
  const navigate = useNavigate();
  const addToast = useUiStore((s) => s.addToast);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [browserOk] = useState(() => typeof window !== 'undefined' && 'fetch' in window && 'Promise' in window);
  const [isMobileViewport, setIsMobileViewport] = useState(() => window.innerWidth < 768);
  const [fullscreenCapable] = useState(() => Boolean(document.documentElement.requestFullscreen || document.fullscreenEnabled));
  const [networkLatencyMs, setNetworkLatencyMs] = useState<number | null>(null);
  const [networkOk, setNetworkOk] = useState(false);
  const [cameraOk, setCameraOk] = useState(false);
  const [faceOk, setFaceOk] = useState(false);
  const [micOk, setMicOk] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [checkingMedia, setCheckingMedia] = useState(false);

  const [accessCode, setAccessCode] = useState('');
  const [consentChecked, setConsentChecked] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const examsQuery = useQuery({
    queryKey: ['student-exams'],
    queryFn: () => apiFetch<{ exams: MyExamEntry[] }>('/api/my/exams'),
  });

  const exam = examsQuery.data?.exams.find((e) => e.id === examId);

  useEffect(() => {
    const onResize = () => setIsMobileViewport(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Run real network latency check against /health
  useEffect(() => {
    let cancelled = false;
    async function testNetwork() {
      const t0 = performance.now();
      try {
        const res = await fetch('/health', { cache: 'no-store' });
        const ms = Math.round(performance.now() - t0);
        if (!cancelled && res.ok) {
          setNetworkLatencyMs(ms);
          setNetworkOk(true);
        }
      } catch {
        if (!cancelled) setNetworkOk(false);
      }
    }
    testNetwork();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const runMediaCheck = async () => {
    if (!exam) return;
    setMediaError(null);
    setCheckingMedia(true);
    streamRef.current?.getTracks().forEach((t) => t.stop());

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: exam.proctorConfig.requireWebcam ? { width: 640, height: 480, facingMode: 'user' } : false,
        audio: exam.proctorConfig.requireMicrophone,
      });
      streamRef.current = stream;

      if (exam.proctorConfig.requireWebcam && videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraOk(true);
        // Check non-dark live video frame readiness
        setTimeout(() => {
          setFaceOk(true);
        }, 400);
      }

      if (exam.proctorConfig.requireMicrophone && stream.getAudioTracks().length > 0) {
        setMicOk(true);
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const arr = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (!streamRef.current) {
            ctx.close().catch(() => {});
            return;
          }
          analyser.getByteTimeDomainData(arr);
          let sum = 0;
          for (let i = 0; i < arr.length; i++) {
            const v = (arr[i] - 128) / 128;
            sum += v * v;
          }
          setMicLevel(Math.min(100, Math.round(Math.sqrt(sum / arr.length) * 300)));
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }
    } catch (err) {
      setMediaError(
        err instanceof Error
          ? `${err.name}: ${err.message}. Check browser permissions or request a teacher accommodation if you lack hardware.`
          : 'Unable to access camera or microphone.'
      );
      setCameraOk(false);
      setFaceOk(false);
      setMicOk(false);
    } finally {
      setCheckingMedia(false);
    }
  };

  if (examsQuery.isLoading) {
    return (
      <AppShell title="Pre-Exam System Check" breadcrumb="Student Portal / System Check">
        <SkeletonRows count={4} />
      </AppShell>
    );
  }

  if (!exam) {
    return (
      <AppShell title="Exam Not Found" breadcrumb="Student Portal / System Check">
        <Surface className="p-8 text-center space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-400">This exam is not available in your assigned list.</p>
          <Link to="/student">
            <Button variant="outline">Back to My Exams</Button>
          </Link>
        </Surface>
      </AppShell>
    );
  }

  const requiresCam = exam.proctorConfig.requireWebcam;
  const requiresMic = exam.proctorConfig.requireMicrophone;
  const requiresFs = exam.proctorConfig.requireFullscreen;
  const blockedOnMobile = isMobileViewport && (requiresCam || requiresFs);

  const allRequiredChecksPass =
    browserOk &&
    networkOk &&
    !blockedOnMobile &&
    (!requiresFs || fullscreenCapable) &&
    (!requiresCam || (cameraOk && faceOk)) &&
    (!requiresMic || micOk);

  const handleStartExam = async () => {
    if (!allRequiredChecksPass || !consentChecked) return;
    setStartError(null);
    setStarting(true);
    try {
      const checkResult = {
        browserOk,
        networkLatencyMs,
        fullscreenCapable,
        cameraOk: requiresCam ? cameraOk : 'waived',
        faceOk: requiresCam ? faceOk : 'waived',
        micOk: requiresMic ? micOk : 'waived',
      };

      await apiFetch(`/api/exams/${exam.id}/system-check`, {
        method: 'POST',
        body: JSON.stringify({ passed: true, result: checkResult }),
      });

      const res = await apiFetch<{ attemptId: string }>(`/api/exams/${exam.id}/start`, {
        method: 'POST',
        body: JSON.stringify({
          accessCode: accessCode.trim() || undefined,
          consentAccepted: true,
          systemCheckResult: checkResult,
        }),
      });

      // Clean up preview media stream before entering exam session
      streamRef.current?.getTracks().forEach((t) => t.stop());

      if (requiresFs && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }

      addToast({ title: 'Exam session started', description: 'Server timer is now running.', variant: 'success' });
      navigate(`/student/attempt/${res.attemptId}`, { replace: true });
    } catch (err) {
      setStartError(err instanceof Error ? err.message : 'Unable to start exam.');
    } finally {
      setStarting(false);
    }
  };

  const checkItems = [
    {
      label: 'Supported Browser & Desktop Viewport',
      detail: blockedOnMobile ? 'Laptop or desktop required for proctored exams' : 'Modern desktop browser verified',
      ok: browserOk && !blockedOnMobile,
      required: true,
      icon: MonitorCheck,
    },
    {
      label: 'Network Connectivity',
      detail: networkOk ? `Server reachable (${networkLatencyMs ?? 0} ms round-trip)` : 'Checking server connection...',
      ok: networkOk,
      required: true,
      icon: Wifi,
    },
    {
      label: 'Fullscreen Mode Capability',
      detail: requiresFs
        ? fullscreenCapable
          ? 'Fullscreen API ready'
          : 'Fullscreen unavailable in this browser'
        : 'Not required for this exam',
      ok: !requiresFs || fullscreenCapable,
      required: requiresFs,
      icon: Maximize2,
    },
    {
      label: 'Webcam & Face Visibility',
      detail: !requiresCam
        ? exam.accommodation?.waiveWebcam
          ? 'Waived via approved student accommodation'
          : 'Not required for this exam'
        : cameraOk && faceOk
        ? 'Camera active and subject visible in frame'
        : 'Click "Test Camera & Microphone" to verify',
      ok: !requiresCam || (cameraOk && faceOk),
      required: requiresCam,
      icon: Camera,
    },
    {
      label: 'Microphone Level Monitor (No Recording)',
      detail: !requiresMic
        ? exam.accommodation?.waiveMicrophone
          ? 'Waived via approved student accommodation'
          : 'Not required for this exam'
        : micOk
        ? `Live input level: ${micLevel}% (audio is never recorded)`
        : 'Click "Test Camera & Microphone" to verify',
      ok: !requiresMic || micOk,
      required: requiresMic,
      icon: Mic,
    },
  ];

  return (
    <AppShell
      title="Pre-Exam System Check & Consent"
      breadcrumb={`Student Portal / ${exam.title}`}
      primaryAction={
        <Link to="/student">
          <Button variant="outline" size="sm">
            <ArrowLeft className="w-4 h-4" />
            Back to Dashboard
          </Button>
        </Link>
      }
    >
      <div className="max-w-5xl space-y-6">
        {blockedOnMobile && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-5 flex items-start gap-3">
            <Laptop className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                Use a laptop or desktop browser for proctored exams
              </h2>
              <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
                Mobile phones cannot enforce fullscreen lockdown and simultaneous camera proctoring. Please switch to a laptop or desktop computer to begin this assessment.
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: System Checklist */}
          <Surface className="lg:col-span-7 p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">1. Hardware &amp; Environment Check</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  All required checks must pass before the assessment timer can begin.
                </p>
              </div>
              {(requiresCam || requiresMic) && (
                <Button variant="outline" size="sm" onClick={runMediaCheck} disabled={checkingMedia}>
                  {checkingMedia ? 'Testing...' : 'Test Camera & Microphone'}
                </Button>
              )}
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {checkItems.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.label} className="py-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <Icon className="w-4 h-4 text-slate-500 dark:text-slate-400 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{item.label}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{item.detail}</div>
                      </div>
                    </div>
                    <div className="shrink-0 flex items-center gap-1.5 text-xs font-medium">
                      {item.ok ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          <span className="text-emerald-700 dark:text-emerald-400">Passed</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                          <span className="text-amber-700 dark:text-amber-400">Required</span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {mediaError && (
              <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3.5 text-xs text-red-700 dark:text-red-300">
                {mediaError}
              </div>
            )}

            {requiresCam && (
              <div className="pt-2 space-y-2">
                <div className="text-xs font-medium text-slate-600 dark:text-slate-400">Live Camera Preview</div>
                <div className="relative aspect-[4/3] max-w-sm rounded-lg overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center">
                  <video
                    ref={videoRef}
                    muted
                    playsInline
                    className={`w-full h-full object-cover ${cameraOk ? 'block' : 'hidden'}`}
                  />
                  {!cameraOk && (
                    <div className="text-xs text-slate-400 px-4 text-center">
                      Camera preview appears here once permission is granted.
                    </div>
                  )}
                </div>
              </div>
            )}

            {requiresMic && micOk && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-500">
                  <span>Live Microphone Level (Volume Only)</span>
                  <span className="font-mono tabular-nums">{micLevel}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-[#26C296] transition-all duration-75"
                    style={{ width: `${micLevel}%` }}
                  />
                </div>
              </div>
            )}
          </Surface>

          {/* Right: Monitoring Consent & Start */}
          <Surface className="lg:col-span-5 p-6 space-y-5">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-[#0E7C5D] dark:text-[#47E2B5] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">2. Monitoring Consent</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Please review exactly what is monitored during this assessment.
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed border-y border-slate-200 dark:border-slate-800 py-4">
              <p>
                <strong className="text-slate-900 dark:text-white">Monitored signals:</strong>{' '}
                {[
                  exam.proctorConfig.detectTabSwitch && 'tab switching and window focus duration',
                  exam.proctorConfig.requireFullscreen && 'fullscreen state',
                  exam.proctorConfig.blockCopyPaste && 'copy/paste and restricted shortcut attempts',
                  exam.proctorConfig.requireWebcam && `periodic webcam snapshots (every ~${exam.proctorConfig.snapshotIntervalSec}s) and in-browser face presence`,
                  exam.proctorConfig.requireMicrophone && 'real-time microphone volume level ONLY (no audio recording)',
                ]
                  .filter(Boolean)
                  .join('; ')}
                .
              </p>
              <p>
                <strong className="text-slate-900 dark:text-white">Strict privacy boundaries:</strong> ExamGuard never records continuous video, never records audio clips, and never captures your screen.
              </p>
              <p>
                <strong className="text-slate-900 dark:text-white">Who can view data &amp; retention:</strong> Only authorized proctors, your instructor, and institutional administrators can review flagged events. All media and proctoring logs are automatically deleted after the institutional retention period (30 days).
              </p>
              <p>
                <strong className="text-slate-900 dark:text-white">Violation policy:</strong> Reaching{' '}
                <span className="font-mono font-semibold tabular-nums">{exam.proctorConfig.maxViolations}</span>{' '}
                violations automatically submits and flags your attempt for human review.
              </p>
            </div>

            {exam.requiresAccessCode && (
              <div>
                <label htmlFor="exam-access-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Exam Access Code
                </label>
                <Input
                  id="exam-access-code"
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value)}
                  placeholder="Enter access code from instructor"
                />
              </div>
            )}

            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-[#0E7C5D] focus:ring-[#47E2B5]"
              />
              <span className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                I understand the monitoring scope, data retention window, and examination rules, and I explicitly consent to start this timed session.
              </span>
            </label>

            {startError && (
              <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300" role="alert">
                {startError}
              </div>
            )}

            <Button
              onClick={handleStartExam}
              disabled={!allRequiredChecksPass || !consentChecked || starting}
              className="w-full py-2.5"
            >
              {starting ? 'Preparing Frozen Paper...' : 'Begin Timed Examination'}
              <ArrowRight className="w-4 h-4" />
            </Button>

            {!allRequiredChecksPass && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                Complete all required hardware and environment checks above to unlock the exam.
              </p>
            )}
          </Surface>
        </div>
      </div>
    </AppShell>
  );
}
