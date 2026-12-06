import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Moon, Sun, ShieldCheck, Lock, Clock, Eye } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { Button, Input, Surface } from '../../components/ui/Primitives';
import type { PublicUser } from '../../shared/types';

function roleHome(role: PublicUser['role']): string {
  switch (role) {
    case 'ADMIN':
      return '/admin';
    case 'TEACHER':
      return '/teacher/exams';
    case 'PROCTOR':
      return '/proctor';
    default:
      return '/student';
  }
}

const DEMO_ACCOUNTS = [
  { label: 'Student (Aarav)', email: 'student1@examguard.edu', pass: 'Student@1234', note: 'Standard proctored exam' },
  { label: 'Student (Priya · Accommodated)', email: 'student2@examguard.edu', pass: 'Student@1234', note: '+25% time · camera waived' },
  { label: 'Proctor (Nadia)', email: 'proctor@examguard.edu', pass: 'Proctor@1234', note: 'Live monitoring & review' },
  { label: 'Teacher (Prof. Chen)', email: 'teacher@examguard.edu', pass: 'Teacher@1234', note: 'Authoring, grading & analytics' },
  { label: 'Admin (Dr. Vance)', email: 'admin@examguard.edu', pass: 'Admin@1234', note: 'Users, audit & retention' },
];

export function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const { darkMode, toggleDarkMode, addToast } = useUiStore();

  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('student1@examguard.edu');
  const [password, setPassword] = useState('Student@1234');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<{ accessToken: string; user: PublicUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setSession(res.user, res.accessToken);
        addToast({ title: `Signed in as ${res.user.name}`, variant: 'success' });
        navigate(roleHome(res.user.role), { replace: true });
      } else if (mode === 'register') {
        const res = await apiFetch<{ accessToken?: string; user?: PublicUser; pendingApproval?: boolean; message?: string }>(
          '/api/auth/register',
          {
            method: 'POST',
            body: JSON.stringify({ name, email, password }),
          }
        );
        if (res.pendingApproval) {
          setNotice(res.message || 'Account registered. Waiting for administrator approval.');
          setMode('login');
        } else if (res.user && res.accessToken) {
          setSession(res.user, res.accessToken);
          navigate(roleHome(res.user.role), { replace: true });
        }
      } else {
        const res = await apiFetch<{ message: string }>('/api/auth/forgot', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setNotice(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete request.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar */}
      <header className="h-16 px-6 lg:px-12 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-8">
        <Link to="/" className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
          ExamGuard
        </Link>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-400">
          <a href="#capabilities" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
            Capabilities
          </a>
          <Link to="/privacy" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
            Privacy Policy
          </Link>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        {/* Left Editorial Overview */}
        <section className="lg:col-span-7 space-y-8" id="capabilities">
          <div className="space-y-4">
            <p className="text-sm font-medium text-blue-700 dark:text-blue-400">
              University Examination &amp; Proctoring Suite
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-slate-900 dark:text-white leading-[1.15]">
              Calm, server-authoritative online assessments with transparent proctoring.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
              ExamGuard combines deterministic seeded exam papers, server-synced timers, consent-first browser monitoring, real-time proctor intervention, and rubric-driven grading in one unified institutional platform.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Clock className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <span>Server-Authoritative Timing</span>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Deadlines, accommodations, pauses, and extensions are computed exclusively on the server. Refreshing or reconnecting restores the exact frozen paper.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Eye className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <span>Human-in-the-Loop Proctoring</span>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Automated tab-switch, fullscreen, face, and audio-level signals compute a transparent risk index while trained proctors retain final decision authority.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Lock className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <span>Answer-Key Isolation</span>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Correct answers, grading rules, and explanations are never transmitted to student browsers until results are released under exam policy.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <span>Privacy &amp; Retention Built In</span>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Explicit pre-exam consent, periodic snapshots rather than continuous video, audio level without recording, and scheduled retention deletion.
              </p>
            </div>
          </div>

          {/* Demo Accounts Quick-Fill */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Seeded Evaluation Accounts
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Select a seeded role below to populate the sign-in form and explore each workflow immediately.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setEmail(acc.email);
                    setPassword(acc.pass);
                    setError(null);
                  }}
                  className="text-left px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-500 dark:hover:border-blue-500 transition-colors cursor-pointer"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{acc.label}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">{acc.email}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{acc.note}</div>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Right Auth Card */}
        <section className="lg:col-span-5">
          <Surface className="p-6 sm:p-8">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setEmail('');
                  setPassword('');
                  setError(null);
                }}
                className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Student Register
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('forgot');
                  setError(null);
                }}
                className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  mode === 'forgot'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Reset
              </button>
            </div>

            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {mode === 'login' ? 'Sign in to ExamGuard' : mode === 'register' ? 'Create student account' : 'Reset password'}
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {mode === 'login'
                ? 'Enter your institutional email and password.'
                : mode === 'register'
                ? 'Register with your student email to access assigned assessments.'
                : 'Enter your email address to request password reset instructions.'}
            </p>

            {error && (
              <div className="mt-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300" role="alert">
                {error}
              </div>
            )}

            {notice && (
              <div className="mt-4 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300">
                {notice}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {mode === 'register' && (
                <div>
                  <label htmlFor="auth-name" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Full Name
                  </label>
                  <Input
                    id="auth-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Jordan Patel"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Institutional Email
                </label>
                <Input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@examguard.edu"
                  autoComplete="email"
                />
              </div>

              {mode !== 'forgot' && (
                <div>
                  <label htmlFor="auth-password" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Password
                  </label>
                  <Input
                    id="auth-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  />
                </div>
              )}

              <Button type="submit" disabled={loading} className="w-full py-2.5">
                {loading
                  ? 'Please wait...'
                  : mode === 'login'
                  ? 'Sign In'
                  : mode === 'register'
                  ? 'Create Account'
                  : 'Send Reset Instructions'}
              </Button>
            </form>

            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Role-based session security</span>
              <Link to="/privacy" className="text-blue-700 dark:text-blue-400 hover:underline">
                Privacy &amp; Monitoring Notice
              </Link>
            </div>
          </Surface>
        </section>
      </main>
    </div>
  );
}
