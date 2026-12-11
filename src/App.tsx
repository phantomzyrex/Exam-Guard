import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, Link } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Button, Input, Modal, Surface, ToastStack } from './components/ui/Primitives';
import { useAuthStore } from './store/authStore';
import { useUiStore } from './store/uiStore';
import { api } from './lib/api';
import type { UserRole } from './shared/types';

import { LoginPage } from './features/auth/LoginPage';
import { PrivacyPage } from './features/auth/PrivacyPage';
import { StudentDashboard } from './features/student/StudentDashboard';
import { AttemptResultPage } from './features/student/AttemptResultPage';
import { SystemCheckPage } from './features/exam-taking/SystemCheckPage';
import { ExamSessionPage } from './features/exam-taking/ExamSessionPage';
import { ProctorDashboardPage } from './features/proctoring/ProctorDashboardPage';
import { AttemptReviewPage } from './features/proctoring/AttemptReviewPage';
import { QuestionBankPage } from './features/question-bank/QuestionBankPage';
import { ExamsPage } from './features/exam-builder/ExamsPage';
import { GradingPage } from './features/grading/GradingPage';
import { AnalyticsPage } from './features/analytics/AnalyticsPage';
import { AdminPage } from './features/admin/AdminPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function getHomePathForRole(role: UserRole): string {
  switch (role) {
    case 'STUDENT':
      return '/student';
    case 'PROCTOR':
      return '/proctor';
    case 'TEACHER':
      return '/teacher/exams';
    case 'ADMIN':
      return '/admin';
  }
}

function ProtectedRoute({
  allowedRoles,
  children,
}: {
  allowedRoles?: UserRole[];
  children: React.ReactNode;
}) {
  const { user, hydrated } = useAuthStore();

  if (!hydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Loading ExamGuard session…
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={getHomePathForRole(user.role)} replace />;
  }

  return <>{children}</>;
}

function RoleHomeRedirect() {
  const { user, hydrated } = useAuthStore();
  if (!hydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Loading ExamGuard…
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={getHomePathForRole(user.role)} replace />;
}

function NotFoundPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
      <Surface className="max-w-md w-full p-8 text-center">
        <div className="font-mono text-xs uppercase tracking-widest text-slate-500 dark:text-slate-400">404</div>
        <h1 className="mt-2 text-xl font-bold text-slate-900 dark:text-white">Page not found</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          The examination page or resource you requested does not exist or has moved.
        </p>
        <div className="mt-6">
          <Link to="/">
            <Button>Return to Dashboard</Button>
          </Link>
        </div>
      </Surface>
    </div>
  );
}

function ForcePasswordChangeModal() {
  const { user, setUser } = useAuthStore();
  const addToast = useUiStore((s) => s.addToast);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);

  if (!user || !user.mustChangePassword) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      addToast({ title: 'Invalid password', description: 'New password must be at least 8 characters.', variant: 'danger' });
      return;
    }
    if (newPassword !== confirmPassword) {
      addToast({ title: 'Mismatch', description: 'Passwords do not match.', variant: 'danger' });
      return;
    }
    setSaving(true);
    try {
      await api.post('/api/auth/change-password', { currentPassword, newPassword });
      setUser({ ...user, mustChangePassword: false });
      addToast({ title: 'Password updated', variant: 'success' });
    } catch (err: unknown) {
      addToast({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Failed to update password.',
        variant: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={true} onClose={() => {}} title="Password Update Required">
      <p className="text-xs text-slate-600 dark:text-slate-400 mb-4">
        Your administrator requires you to set a personal password before accessing ExamGuard.
      </p>
      <form onSubmit={handleSubmit} className="space-y-3">
        <Input
          label="Current Password"
          type="password"
          required
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
        />
        <Input
          label="New Password (min 8 characters)"
          type="password"
          required
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
        />
        <Input
          label="Confirm New Password"
          type="password"
          required
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
        />
        <div className="pt-2 flex justify-end">
          <Button type="submit" disabled={saving}>
            Update Password
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function App() {
  const hydrate = useAuthStore((s) => s.hydrate);
  const darkMode = useUiStore((s) => s.darkMode);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
          <Routes>
            <Route path="/" element={<RoleHomeRedirect />} />
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/privacy"
              element={
                <ProtectedRoute>
                  <PrivacyPage />
                </ProtectedRoute>
              }
            />

            {/* Student Routes */}
            <Route
              path="/student"
              element={
                <ProtectedRoute allowedRoles={['STUDENT']}>
                  <StudentDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/exam/:examId/check"
              element={
                <ProtectedRoute allowedRoles={['STUDENT']}>
                  <SystemCheckPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/attempt/:attemptId"
              element={
                <ProtectedRoute allowedRoles={['STUDENT']}>
                  <ExamSessionPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/student/attempt/:attemptId/result"
              element={
                <ProtectedRoute allowedRoles={['STUDENT', 'TEACHER', 'ADMIN', 'PROCTOR']}>
                  <AttemptResultPage />
                </ProtectedRoute>
              }
            />

            {/* Proctoring Routes */}
            <Route
              path="/proctor"
              element={
                <ProtectedRoute allowedRoles={['PROCTOR', 'TEACHER', 'ADMIN']}>
                  <ProctorDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/proctor/review/:attemptId"
              element={
                <ProtectedRoute allowedRoles={['PROCTOR', 'TEACHER', 'ADMIN']}>
                  <AttemptReviewPage />
                </ProtectedRoute>
              }
            />

            {/* Teacher Routes */}
            <Route
              path="/teacher/questions"
              element={
                <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
                  <QuestionBankPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/teacher/exams"
              element={
                <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
                  <ExamsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/teacher/grading"
              element={
                <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
                  <GradingPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/teacher/analytics"
              element={
                <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN', 'PROCTOR']}>
                  <AnalyticsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/teacher/batches"
              element={
                <ProtectedRoute allowedRoles={['TEACHER', 'ADMIN']}>
                  <AdminPage batchesOnly />
                </ProtectedRoute>
              }
            />

            {/* Admin Routes */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <AdminPage />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
          <ForcePasswordChangeModal />
            <ToastStack />
          </BrowserRouter>
        </QueryClientProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
