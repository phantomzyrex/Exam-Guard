import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { apiFetch } from '../../lib/api';
import { AppShell } from '../../components/layout/AppShell';
import { Button, Surface } from '../../components/ui/Primitives';

export function PrivacyPage() {
  const user = useAuthStore((s) => s.user);
  const addToast = useUiStore((s) => s.addToast);
  const [exportJson, setExportJson] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleExport = async () => {
    try {
      const data = await apiFetch('/api/my/data-export');
      setExportJson(JSON.stringify(data, null, 2));
      addToast({ title: 'Personal data export ready', variant: 'success' });
    } catch (err) {
      addToast({ title: 'Export failed', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    }
  };

  const handleDeletionRequest = async () => {
    setSubmitting(true);
    try {
      await apiFetch('/api/my/data-deletion-request', {
        method: 'POST',
        body: JSON.stringify({ reason: 'Student self-service data deletion request' }),
      });
      addToast({ title: 'Deletion request logged', description: 'Recorded in the institutional compliance audit log.', variant: 'success' });
    } catch (err) {
      addToast({ title: 'Request failed', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  const content = (
    <div className="max-w-3xl space-y-6">
      <Surface className="p-6 sm:p-8 space-y-5">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Privacy, Proctoring Transparency &amp; Data Retention</h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            ExamGuard is designed around data minimization, explicit consent, and human accountability. Automated proctoring signals are strictly indicators for review—never standalone proof of academic misconduct.
          </p>
        </div>

        <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-white">1. What Is Collected During Proctored Exams</h3>
            <p className="mt-1">
              Monitoring runs strictly during an active exam attempt and only after you check the explicit consent box. Depending on the exam configuration, ExamGuard collects: periodic compressed webcam snapshots (never continuous video recording), browser focus/tab-switch and fullscreen exit timestamps, real-time microphone volume level metrics (audio is never recorded or stored), and client-side face-presence signals. Screen recording is never performed.
            </p>
          </div>
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-white">2. Access Controls &amp; Audit Trails</h3>
            <p className="mt-1">
              Proctoring snapshots are stored in a private object store accessible exclusively to authorized proctors, instructors, and administrators via short-lived signed access. Every view of student snapshot media is permanently recorded in the institutional audit log.
            </p>
          </div>
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-white">3. Automatic Data Retention Limits</h3>
            <p className="mt-1">
              Webcam snapshots and raw behavioral proctoring events are automatically purged by our scheduled retention worker after the configured retention window (default 30 days). Administrators can also process early manual media deletion requests with a logged audit trail.
            </p>
          </div>
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-white">4. Accommodations &amp; Alternative Arrangements</h3>
            <p className="mt-1">
              Instructors can configure per-student accommodations—including extended time percentages, scheduled breaks, or waivers for webcam, microphone, or fullscreen monitoring—with each accommodation transparently logged.
            </p>
          </div>
        </div>
      </Surface>

      {user && (
        <Surface className="p-6 space-y-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">Your Data Rights</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Export a structured JSON summary of your account profile, consent timestamps, and exam attempts, or submit a formal media deletion request to your institution’s compliance queue.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={handleExport}>
              Export My Data (JSON)
            </Button>
            <Button variant="danger" onClick={handleDeletionRequest} disabled={submitting}>
              Request Media &amp; Data Deletion
            </Button>
          </div>
          {exportJson && (
            <pre className="mt-4 p-4 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono overflow-x-auto max-h-72">
              {exportJson}
            </pre>
          )}
        </Surface>
      )}
    </div>
  );

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 p-6 sm:p-12">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="flex items-center justify-between">
            <Link to="/login" className="font-display text-lg font-bold text-slate-900 dark:text-white">
              ExamGuard
            </Link>
            <Link to="/login">
              <Button variant="outline" size="sm">Back to Sign In</Button>
            </Link>
          </div>
          {content}
        </div>
      </div>
    );
  }

  return (
    <AppShell title="Privacy & Compliance" breadcrumb="ExamGuard / Privacy">
      {content}
    </AppShell>
  );
}
