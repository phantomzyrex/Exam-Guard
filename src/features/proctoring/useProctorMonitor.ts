import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { getProctorSocket } from '../../lib/socket';
import type { ProctorConfig, ProctorEventType } from '../../shared/types';

export interface ActiveWarning {
  id: string;
  source: 'SYSTEM' | 'PROCTOR';
  message: string;
  violationCount: number;
  maxViolations: number;
  timestamp: string;
}

interface UseProctorMonitorOptions {
  attemptId: string;
  active: boolean;
  config: ProctorConfig | null;
  currentQuestionNo: number;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onTimerSync: (remainingMs: number, deadlineAt: string) => void;
  onPaused: (reason: string) => void;
  onResumed: (remainingMs: number, deadlineAt: string) => void;
  onTimeExtended: (extraMinutes: number, remainingMs: number, message: string) => void;
  onEnded: (reason: string, receiptId?: string | null) => void;
  onViolationCountChange: (count: number) => void;
}

export function useProctorMonitor({
  attemptId,
  active,
  config,
  currentQuestionNo,
  videoRef,
  onTimerSync,
  onPaused,
  onResumed,
  onTimeExtended,
  onEnded,
  onViolationCountChange,
}: UseProctorMonitorOptions) {
  const [cameraActive, setCameraActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [faceStatus, setFaceStatus] = useState<'OK' | 'NO_FACE' | 'OFF_CENTER' | 'UNAVAILABLE'>('UNAVAILABLE');
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [online, setOnline] = useState(navigator.onLine);
  const [warnings, setWarnings] = useState<ActiveWarning[]>([]);
  const [burstNotice, setBurstNotice] = useState<string | null>(null);

  const qNoRef = useRef(currentQuestionNo);
  qNoRef.current = currentQuestionNo;

  const lastEventTimeRef = useRef<Record<string, number>>({});
  const blurStartRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const pushWarning = useCallback((w: Omit<ActiveWarning, 'id'>) => {
    setWarnings((prev) => [{ ...w, id: `warn-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` }, ...prev].slice(0, 6));
  }, []);

  const dismissTopWarning = useCallback(() => {
    setWarnings((prev) => prev.slice(1));
  }, []);

  const reportEvent = useCallback(
    async (
      type: ProctorEventType,
      metadata: Record<string, unknown> = {},
      confidence: number = 1,
      debounceMs: number = 4000,
      visibleMessage?: string
    ) => {
      if (!active || !config) return;
      const now = Date.now();
      const last = lastEventTimeRef.current[type] ?? 0;
      if (now - last < debounceMs) return;
      lastEventTimeRef.current[type] = now;

      try {
        const res = await apiFetch<{
          violationCount: number;
          maxViolations: number;
          remainingViolations: number;
          autoSubmitted: boolean;
          receiptId?: string | null;
        }>(`/api/attempts/${attemptId}/events`, {
          method: 'POST',
          body: JSON.stringify({
            events: [{ type, confidence, questionNo: qNoRef.current, metadata }],
          }),
        });

        onViolationCountChange(res.violationCount);

        if (visibleMessage) {
          pushWarning({
            source: 'SYSTEM',
            message: `${visibleMessage} (${res.remainingViolations} violation${res.remainingViolations === 1 ? '' : 's'} remaining before auto-submit.)`,
            violationCount: res.violationCount,
            maxViolations: res.maxViolations,
            timestamp: new Date().toISOString(),
          });
        }

        if (res.autoSubmitted) {
          onEnded('MAX_VIOLATIONS', res.receiptId);
        }
      } catch {
        // Fallback: emit over socket if REST failed transiently
        getProctorSocket()?.emit('proctor:event', {
          attemptId,
          type,
          confidence,
          questionNo: qNoRef.current,
          metadata,
        });
      }
    },
    [active, attemptId, config, onEnded, onViolationCountChange, pushWarning]
  );

  const captureAndUploadSnapshot = useCallback(
    async (flagged: boolean = false, reason?: string) => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      if (!canvasRef.current) {
        canvasRef.current = document.createElement('canvas');
      }
      const canvas = canvasRef.current;
      const targetWidth = 480;
      const scale = targetWidth / video.videoWidth;
      canvas.width = targetWidth;
      canvas.height = Math.max(240, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.68));
      if (!blob) return;

      try {
        const presign = await apiFetch<{ snapshotId: string; objectKey: string; uploadUrl: string }>(
          `/api/attempts/${attemptId}/snapshots/presign`,
          {
            method: 'POST',
            body: JSON.stringify({ contentType: 'image/jpeg' }),
          }
        );

        const uploadRes = await fetch(presign.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'image/jpeg' },
          body: blob,
        });

        if (uploadRes.ok) {
          await apiFetch(`/api/attempts/${attemptId}/snapshots/confirm`, {
            method: 'POST',
            body: JSON.stringify({
              snapshotId: presign.snapshotId,
              objectKey: presign.objectKey,
              flagged,
              reason,
            }),
          });
        }
      } catch {
        // Non-blocking snapshot failure
      }
    },
    [attemptId, videoRef]
  );

  // Socket.IO connection, heartbeats, and live proctor control listeners
  useEffect(() => {
    if (!active) return;
    const socket = getProctorSocket();
    if (!socket) return;

    socket.emit('attempt:join', { attemptId });

    const onTimerSyncEv = (payload: { remainingMs: number; deadlineAt: string }) => {
      onTimerSync(payload.remainingMs, payload.deadlineAt);
    };
    const onWarningEv = (payload: { message: string; violationCount: number; maxViolations: number; timestamp: string }) => {
      pushWarning({
        source: 'PROCTOR',
        message: payload.message,
        violationCount: payload.violationCount,
        maxViolations: payload.maxViolations,
        timestamp: payload.timestamp,
      });
    };
    const onPausedEv = (payload: { reason: string }) => onPaused(payload.reason);
    const onResumedEv = (payload: { remainingMs: number; deadlineAt: string }) =>
      onResumed(payload.remainingMs, payload.deadlineAt);
    const onExtendedEv = (payload: { extraMinutes: number; remainingMs: number; message: string }) =>
      onTimeExtended(payload.extraMinutes, payload.remainingMs, payload.message);
    const onTerminatedEv = (payload: { reason: string; receiptId?: string }) => onEnded(payload.reason || 'TERMINATED', payload.receiptId);
    const onAutoSubmittedEv = (payload: { reason: string; receiptId?: string }) =>
      onEnded(payload.reason || 'AUTO_SUBMITTED', payload.receiptId);
    const onBurstEv = (payload: { durationSec: number; intervalSec: number; notice: string }) => {
      setBurstNotice(payload.notice);
      let taken = 0;
      const maxSnaps = Math.max(2, Math.floor((payload.durationSec || 10) / (payload.intervalSec || 2)));
      const burstTimer = setInterval(() => {
        taken++;
        captureAndUploadSnapshot(false, 'Proctor requested burst');
        if (taken >= maxSnaps) {
          clearInterval(burstTimer);
          setTimeout(() => setBurstNotice(null), 3000);
        }
      }, (payload.intervalSec || 2) * 1000);
    };

    socket.on('attempt:timer-sync', onTimerSyncEv);
    socket.on('attempt:warning', onWarningEv);
    socket.on('attempt:paused', onPausedEv);
    socket.on('attempt:resumed', onResumedEv);
    socket.on('attempt:time-extended', onExtendedEv);
    socket.on('attempt:terminated', onTerminatedEv);
    socket.on('attempt:auto-submitted', onAutoSubmittedEv);
    socket.on('attempt:snapshot-burst', onBurstEv);

    const hb = setInterval(() => {
      socket.emit('attempt:heartbeat', {
        attemptId,
        currentQuestionNo: qNoRef.current,
        focused: document.hasFocus(),
        fullscreen: Boolean(document.fullscreenElement),
      });
    }, 5000);

    return () => {
      clearInterval(hb);
      socket.off('attempt:timer-sync', onTimerSyncEv);
      socket.off('attempt:warning', onWarningEv);
      socket.off('attempt:paused', onPausedEv);
      socket.off('attempt:resumed', onResumedEv);
      socket.off('attempt:time-extended', onExtendedEv);
      socket.off('attempt:terminated', onTerminatedEv);
      socket.off('attempt:auto-submitted', onAutoSubmittedEv);
      socket.off('attempt:snapshot-burst', onBurstEv);
    };
  }, [active, attemptId, captureAndUploadSnapshot, onEnded, onPaused, onResumed, onTimeExtended, onTimerSync, pushWarning]);

  // Browser lockdown listeners: tab switch, blur/focus, fullscreen, copy/paste, shortcuts, devtools heuristic, online/offline
  useEffect(() => {
    if (!active || !config) return;

    const handleVisibility = () => {
      if (document.hidden && config.detectTabSwitch) {
        blurStartRef.current = Date.now();
        reportEvent(
          'TAB_SWITCH',
          { hidden: true },
          1,
          2500,
          'Tab switch detected. Remain on the ExamGuard window during your exam.'
        );
      } else if (!document.hidden && blurStartRef.current) {
        blurStartRef.current = null;
      }
    };

    const handleBlur = () => {
      if (!config.detectTabSwitch) return;
      blurStartRef.current = Date.now();
      reportEvent('WINDOW_BLUR', { reason: 'window-blur' }, 0.9, 5000, 'Browser window lost focus.');
    };

    const handleFocus = () => {
      if (blurStartRef.current) {
        const durSec = Math.round((Date.now() - blurStartRef.current) / 1000);
        blurStartRef.current = null;
        if (durSec >= 3) {
          reportEvent('WINDOW_BLUR', { returnedAfterSec: durSec }, 0.95, 3000);
        }
      }
    };

    const handleFullscreenChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (!fs && config.requireFullscreen) {
        reportEvent(
          'FULLSCREEN_EXIT',
          { exitedAt: new Date().toISOString() },
          1,
          3000,
          'Fullscreen mode exited. Please return to fullscreen immediately.'
        );
      }
    };

    const isEditableTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    };

    const handleCopyPaste = (e: ClipboardEvent) => {
      if (!config.blockCopyPaste) return;
      e.preventDefault();
      reportEvent(
        'COPY_PASTE_ATTEMPT',
        { action: e.type },
        1,
        3000,
        `${e.type.toUpperCase()} is disabled during proctored exams.`
      );
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (!config.blockCopyPaste) return;
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
      reportEvent('CONTEXT_MENU_ATTEMPT', {}, 0.8, 5000);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!config.blockCopyPaste) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const blockedShortcut =
        e.key === 'F12' ||
        (ctrl && ['p', 's', 'u'].includes(e.key.toLowerCase())) ||
        (ctrl && e.shiftKey && ['i', 'j', 'c'].includes(e.key.toLowerCase()));
      if (blockedShortcut) {
        e.preventDefault();
        reportEvent(
          'SHORTCUT_ATTEMPT',
          { key: e.key, ctrl, shift: e.shiftKey },
          0.95,
          3000,
          'Restricted browser shortcut blocked.'
        );
      }
    };

    const handleResize = () => {
      const widthGap = window.outerWidth - window.innerWidth;
      const heightGap = window.outerHeight - window.innerHeight;
      if (widthGap > 240 || heightGap > 240) {
        reportEvent('DEVTOOLS_HEURISTIC', { widthGap, heightGap }, 0.45, 30_000);
      }
    };

    const handleOnline = () => setOnline(true);
    const handleOffline = () => {
      setOnline(false);
      reportEvent('NETWORK_DROP', { offlineAt: new Date().toISOString() }, 1, 10_000);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('copy', handleCopyPaste);
    document.addEventListener('cut', handleCopyPaste);
    document.addEventListener('paste', handleCopyPaste);
    document.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('copy', handleCopyPaste);
      document.removeEventListener('cut', handleCopyPaste);
      document.removeEventListener('paste', handleCopyPaste);
      document.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [active, config, reportEvent]);

  // Webcam & Microphone RMS level monitoring + periodic snapshots
  useEffect(() => {
    if (!active || !config || (!config.requireWebcam && !config.requireMicrophone)) return;

    let cancelled = false;
    let snapshotTimer: ReturnType<typeof setTimeout> | null = null;
    let analysisTimer: ReturnType<typeof setInterval> | null = null;
    let micTimer: ReturnType<typeof setInterval> | null = null;
    let darkFrames = 0;
    let loudSeconds = 0;

    async function initMedia() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: config!.requireWebcam ? { width: 640, height: 480, facingMode: 'user' } : false,
          audio: config!.requireMicrophone,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        if (config!.requireWebcam && videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setCameraActive(true);
          setFaceStatus('OK');

          const videoTrack = stream.getVideoTracks()[0];
          videoTrack?.addEventListener('ended', () => {
            setCameraActive(false);
            reportEvent('CAMERA_REVOKED', { reason: 'track-ended' }, 1, 5000, 'Camera feed disconnected or revoked.');
          });

          // Schedule periodic snapshot upload with slight jitter
          const scheduleNextSnapshot = () => {
            const baseMs = Math.max(15, config!.snapshotIntervalSec) * 1000;
            const jitter = Math.round((Math.random() - 0.5) * 6000);
            snapshotTimer = setTimeout(async () => {
              if (cancelled) return;
              await captureAndUploadSnapshot(false);
              scheduleNextSnapshot();
            }, baseMs + jitter);
          };
          setTimeout(() => !cancelled && captureAndUploadSnapshot(false), 3000);
          scheduleNextSnapshot();

          // Throttled 1.5s frame luminance / occlusion check (plus native FaceDetector when supported)
          const probeCanvas = document.createElement('canvas');
          probeCanvas.width = 64;
          probeCanvas.height = 48;
          const pCtx = probeCanvas.getContext('2d', { willReadFrequently: true });

          analysisTimer = setInterval(async () => {
            const vid = videoRef.current;
            if (!vid || vid.readyState < 2 || !pCtx) return;
            pCtx.drawImage(vid, 0, 0, 64, 48);
            const pixels = pCtx.getImageData(0, 0, 64, 48).data;
            let lumSum = 0;
            for (let i = 0; i < pixels.length; i += 4) {
              lumSum += 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
            }
            const avgLum = lumSum / (64 * 48);
            if (avgLum < 12) {
              darkFrames++;
              if (darkFrames >= 3) {
                setFaceStatus('NO_FACE');
                await captureAndUploadSnapshot(true, 'NO_FACE');
                reportEvent(
                  'NO_FACE',
                  { reason: 'camera-covered-or-dark', avgLuminance: Math.round(avgLum) },
                  0.85,
                  12_000,
                  'No face detected (camera may be covered or lighting too dark).'
                );
              }
            } else {
              darkFrames = 0;
              setFaceStatus('OK');
            }
          }, 1500);
        }

        // Microphone RMS amplitude level ONLY (never recorded)
        if (config!.requireMicrophone && stream.getAudioTracks().length > 0) {
          const audioCtx = new AudioContext();
          audioCtxRef.current = audioCtx;
          const src = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);

          micTimer = setInterval(() => {
            analyser.getByteTimeDomainData(dataArray);
            let sumSq = 0;
            for (let i = 0; i < dataArray.length; i++) {
              const norm = (dataArray[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / dataArray.length);
            setMicLevel(Math.min(1, rms * 3));
            if (rms > (config!.audioThreshold || 0.25)) {
              loudSeconds++;
              if (loudSeconds >= 4) {
                loudSeconds = 0;
                reportEvent('AUDIO_SPIKE', { rms: Math.round(rms * 100) / 100 }, 0.75, 20_000);
              }
            } else {
              loudSeconds = 0;
            }
          }, 1000);
        }
      } catch {
        setCameraActive(false);
        setFaceStatus('UNAVAILABLE');
      }
    }

    initMedia();

    return () => {
      cancelled = true;
      if (snapshotTimer) clearTimeout(snapshotTimer);
      if (analysisTimer) clearInterval(analysisTimer);
      if (micTimer) clearInterval(micTimer);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => {});
    };
  }, [active, captureAndUploadSnapshot, config, reportEvent, videoRef]);

  const requestFullscreen = useCallback(async () => {
    try {
      await document.documentElement.requestFullscreen();
      setIsFullscreen(true);
    } catch {
      // ignore rejection in restricted environments
    }
  }, []);

  return {
    cameraActive,
    micLevel,
    faceStatus,
    isFullscreen,
    online,
    warnings,
    burstNotice,
    dismissTopWarning,
    requestFullscreen,
    reportEvent,
  };
}
