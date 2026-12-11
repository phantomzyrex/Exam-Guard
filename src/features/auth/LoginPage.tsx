import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, GraduationCap, BookOpen, ShieldCheck, Moon, Sun } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch } from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { EASE_SMOOTH } from '../../components/ui/MotionPrimitives';
import type { PublicUser } from '../../shared/types';

type PortalRole = 'STUDENT' | 'TEACHER' | 'PROCTOR' | 'ADMIN';
type AuthMode = 'login' | 'register' | 'forgot';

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

const PORTAL_META: Record<
  PortalRole,
  {
    title: string;
    subtitle: string;
    canRegister: boolean;
    demoEmail: string;
    demoPass: string;
    demoLabel: string;
    altDemo?: { label: string; email: string; pass: string };
  }
> = {
  STUDENT: {
    title: 'Student Portal',
    subtitle: 'Access assigned timed exams, system checks, and released score reports.',
    canRegister: true,
    demoEmail: 'student1@examguard.edu',
    demoPass: 'Student@1234',
    demoLabel: 'Demo Student (Aarav)',
    altDemo: { label: 'Accommodated Student (Priya)', email: 'student2@examguard.edu', pass: 'Student@1234' },
  },
  TEACHER: {
    title: 'Teacher Portal',
    subtitle: 'Manage question banks, author proctored exams, grade essays, and view analytics.',
    canRegister: true,
    demoEmail: 'teacher@examguard.edu',
    demoPass: 'Teacher@1234',
    demoLabel: 'Demo Teacher (Prof. Chen)',
  },
  PROCTOR: {
    title: 'Proctor Portal',
    subtitle: 'Monitor live examination sessions, inspect risk timelines, and act on alerts.',
    canRegister: false,
    demoEmail: 'proctor@examguard.edu',
    demoPass: 'Proctor@1234',
    demoLabel: 'Demo Proctor (Nadia)',
  },
  ADMIN: {
    title: 'Admin Portal',
    subtitle: 'Manage institutional accounts, cohorts, audit logs, and data retention policies.',
    canRegister: false,
    demoEmail: 'admin@examguard.edu',
    demoPass: 'Admin@1234',
    demoLabel: 'Demo Admin (Dr. Vance)',
  },
};

export function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const { darkMode, toggleDarkMode, addToast } = useUiStore();

  // null = Signature Role Selector Gate (matching reference visual); non-null = active portal auth form
  const [selectedPortal, setSelectedPortal] = useState<PortalRole | null>(null);
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const openPortal = (portal: PortalRole, initialMode: AuthMode = 'login') => {
    const meta = PORTAL_META[portal];
    setSelectedPortal(portal);
    setMode(initialMode === 'register' && !meta.canRegister ? 'login' : initialMode);
    setError(null);
    setNotice(null);
    if (initialMode === 'login') {
      setEmail(meta.demoEmail);
      setPassword(meta.demoPass);
    } else {
      setName('');
      setEmail('');
      setPassword('');
    }
  };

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
        const registerRole: 'STUDENT' | 'TEACHER' = selectedPortal === 'TEACHER' ? 'TEACHER' : 'STUDENT';
        const res = await apiFetch<{
          accessToken?: string;
          user?: PublicUser;
          pendingApproval?: boolean;
          message?: string;
        }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ name, email, password, role: registerRole }),
        });
        if (res.pendingApproval) {
          setNotice(res.message || 'Account registered. Waiting for administrator approval.');
          setMode('login');
        } else if (res.user && res.accessToken) {
          setSession(res.user, res.accessToken);
          addToast({
            title: `Welcome, ${res.user.name}`,
            description:
              registerRole === 'TEACHER'
                ? 'Your teacher workspace is ready.'
                : 'Your student account is active and enrolled.',
            variant: 'success',
          });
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

  const activeMeta = selectedPortal ? PORTAL_META[selectedPortal] : null;

  return (
    <div className="min-h-screen bg-[#192024] text-[#ECF7F3] flex flex-col">
      {/* Minimal Charcoal Top Utility Bar */}
      <header className="h-14 px-6 lg:px-10 flex items-center justify-between border-b border-[#242E35]/80">
        <Link to="/" className="flex items-center gap-2.5 whitespace-nowrap">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#47E2B5]" aria-hidden="true" />
          <span className="font-display text-base font-bold tracking-tight text-white">ExamGuard</span>
        </Link>

        <div className="flex items-center gap-5 text-xs font-medium text-[#A8C2BC]">
          <Link to="/privacy" className="hover:text-[#47E2B5] transition-colors whitespace-nowrap">
            Privacy &amp; Monitoring Notice
          </Link>
          <button
            type="button"
            onClick={toggleDarkMode}
            aria-label={darkMode ? 'Switch workspace to light mode' : 'Switch workspace to dark mode'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#232D35] hover:bg-[#2C3942] text-[#D9EFE8] transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5 text-[#47E2B5]" /> : <Moon className="w-3.5 h-3.5 text-[#47E2B5]" />}
            <span className="hidden sm:inline">{darkMode ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </header>

      {/* Main Centered Signature Mint-Emerald Stage */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8 lg:p-10">
        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.42, ease: EASE_SMOOTH }}
          className="w-full max-w-[1060px] rounded-[24px] bg-[#47E2B5] text-[#141A1F] shadow-2xl overflow-hidden"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[600px]">
            {/* Left Column: Institution Branding + Role Gate / Student & Teacher Auth */}
            <div className="lg:col-span-5 p-8 sm:p-10 lg:p-12 flex flex-col justify-between gap-8">
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.36, delay: 0.06, ease: EASE_SMOOTH }}
              >
                <h1 className="font-display text-2xl sm:text-[28px] font-bold leading-[1.2] text-[#141A1F] tracking-tight">
                  ExamGuard
                  <br />
                  Institute of
                  <br />
                  Assessment
                </h1>
              </motion.div>

              <AnimatePresence mode="wait">
              {!selectedPortal ? (
                /* Initial Portal Selector matching the signature reference layout */
                <motion.div
                  key="portal-gate"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.25, ease: EASE_SMOOTH }}
                  className="space-y-6 my-auto py-4"
                >
                  <div className="space-y-2">
                    <h2 className="font-display text-3xl sm:text-[34px] font-bold text-[#141A1F] leading-tight">
                      Online Exam System
                    </h2>
                    <p className="font-display text-lg font-bold text-center text-[#141A1F] pt-1">
                      Login
                    </p>
                    <div className="h-[2.5px] w-full bg-[#E9FFFF] rounded-full" />
                  </div>

                  <div className="space-y-3.5 pt-1">
                    <motion.button
                      whileHover={{ y: -1.5 }}
                      whileTap={{ scale: 0.985 }}
                      type="button"
                      onClick={() => openPortal('STUDENT', 'login')}
                      className="w-full py-3.5 px-6 rounded-lg bg-[#191F26] hover:bg-[#242D37] text-white font-display font-bold text-base tracking-wide transition-colors cursor-pointer flex items-center justify-center gap-2.5 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141A1F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#47E2B5]"
                    >
                      <GraduationCap className="w-4 h-4 text-[#47E2B5]" />
                      <span>Student</span>
                    </motion.button>

                    <motion.button
                      whileHover={{ y: -1.5 }}
                      whileTap={{ scale: 0.985 }}
                      type="button"
                      onClick={() => openPortal('TEACHER', 'login')}
                      className="w-full py-3.5 px-6 rounded-lg bg-[#191F26] hover:bg-[#242D37] text-white font-display font-bold text-base tracking-wide transition-colors cursor-pointer flex items-center justify-center gap-2.5 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#141A1F] focus-visible:ring-offset-2 focus-visible:ring-offset-[#47E2B5]"
                    >
                      <BookOpen className="w-4 h-4 text-[#47E2B5]" />
                      <span>Teacher</span>
                    </motion.button>
                  </div>

                  {/* Direct Sign-Up Links for Both Student & Teacher */}
                  <div className="pt-2 space-y-2.5 text-center">
                    <div className="text-xs font-medium text-[#141A1F]/80">
                      New to ExamGuard?{' '}
                      <button
                        type="button"
                        onClick={() => openPortal('STUDENT', 'register')}
                        className="font-bold text-[#141A1F] underline underline-offset-2 hover:opacity-75 cursor-pointer"
                      >
                        Student Sign Up
                      </button>
                      {' · '}
                      <button
                        type="button"
                        onClick={() => openPortal('TEACHER', 'register')}
                        className="font-bold text-[#141A1F] underline underline-offset-2 hover:opacity-75 cursor-pointer"
                      >
                        Teacher Sign Up
                      </button>
                    </div>

                    <div className="text-[11px] font-medium text-[#141A1F]/70 flex items-center justify-center gap-2">
                      <span>Staff Access:</span>
                      <button
                        type="button"
                        onClick={() => openPortal('PROCTOR', 'login')}
                        className="font-semibold text-[#141A1F] hover:underline cursor-pointer"
                      >
                        Proctor
                      </button>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => openPortal('ADMIN', 'login')}
                        className="font-semibold text-[#141A1F] hover:underline cursor-pointer"
                      >
                        Admin
                      </button>
                    </div>
                  </div>
                </motion.div>
              ) : (
                /* Active Charcoal Sign-In / Sign-Up Panel inside the Mint-Emerald Frame */
                <motion.div
                  key={`portal-form-${selectedPortal}`}
                  initial={{ opacity: 0, scale: 0.97, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.97, y: -8 }}
                  transition={{ duration: 0.24, ease: EASE_SMOOTH }}
                  className="bg-[#192024] text-[#ECF7F3] rounded-2xl p-6 shadow-xl border border-[#2A363F] space-y-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPortal(null);
                        setError(null);
                        setNotice(null);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9CC0B6] hover:text-[#47E2B5] transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>All Portals</span>
                    </button>

                    <div className="flex items-center gap-1 text-[11px]">
                      {(['STUDENT', 'TEACHER'] as PortalRole[]).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => openPortal(p, mode)}
                          className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                            selectedPortal === p
                              ? 'bg-[#47E2B5] text-[#141A1F]'
                              : 'text-[#A8C2BC] hover:bg-[#232D35]'
                          }`}
                        >
                          {p === 'STUDENT' ? 'Student' : 'Teacher'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h2 className="font-display text-xl font-bold text-white">{activeMeta?.title}</h2>
                    <p className="mt-0.5 text-xs text-[#9CC0B6] leading-relaxed">{activeMeta?.subtitle}</p>
                  </div>

                  {/* Mode Switcher: Sign In / Sign Up (for Student & Teacher) / Reset */}
                  <div className="flex items-center gap-1 p-1 bg-[#13191D] rounded-lg border border-[#26323B]">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError(null);
                        setNotice(null);
                        if (activeMeta) {
                          setEmail(activeMeta.demoEmail);
                          setPassword(activeMeta.demoPass);
                        }
                      }}
                      className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        mode === 'login'
                          ? 'bg-[#232D35] text-[#47E2B5]'
                          : 'text-[#90AEA7] hover:text-white'
                      }`}
                    >
                      Sign In
                    </button>

                    {activeMeta?.canRegister && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('register');
                          setName('');
                          setEmail('');
                          setPassword('');
                          setError(null);
                          setNotice(null);
                        }}
                        className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                          mode === 'register'
                            ? 'bg-[#232D35] text-[#47E2B5]'
                            : 'text-[#90AEA7] hover:text-white'
                        }`}
                      >
                        Sign Up
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError(null);
                        setNotice(null);
                      }}
                      className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        mode === 'forgot'
                          ? 'bg-[#232D35] text-[#47E2B5]'
                          : 'text-[#90AEA7] hover:text-white'
                      }`}
                    >
                      Reset
                    </button>
                  </div>

                  {error && (
                    <div
                      className="rounded-lg border border-red-500/40 bg-red-950/50 px-3.5 py-2.5 text-xs text-red-200"
                      role="alert"
                    >
                      {error}
                    </div>
                  )}

                  {notice && (
                    <div className="rounded-lg border border-[#47E2B5]/40 bg-[#47E2B5]/10 px-3.5 py-2.5 text-xs text-[#C7FAEB]">
                      {notice}
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="space-y-3">
                    {mode === 'register' && (
                      <label className="block space-y-1">
                        <span className="block text-xs font-medium text-[#C5DCD4]">Full Name</span>
                        <input
                          id="auth-name"
                          type="text"
                          required
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder={selectedPortal === 'TEACHER' ? 'Prof. Sarah Patel' : 'Jordan Patel'}
                          className="w-full rounded-lg border border-[#2C3942] bg-[#13191D] px-3 py-2 text-sm text-white placeholder:text-[#66827B] focus:outline-none focus:ring-2 focus:ring-[#47E2B5]/50 focus:border-[#47E2B5]"
                        />
                      </label>
                    )}

                    <label className="block space-y-1">
                      <span className="block text-xs font-medium text-[#C5DCD4]">Institutional Email</span>
                      <input
                        id="auth-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={
                          selectedPortal === 'TEACHER' ? 'faculty@examguard.edu' : 'student@examguard.edu'
                        }
                        autoComplete="email"
                        className="w-full rounded-lg border border-[#2C3942] bg-[#13191D] px-3 py-2 text-sm text-white placeholder:text-[#66827B] focus:outline-none focus:ring-2 focus:ring-[#47E2B5]/50 focus:border-[#47E2B5]"
                      />
                    </label>

                    {mode !== 'forgot' && (
                      <label className="block space-y-1">
                        <span className="block text-xs font-medium text-[#C5DCD4]">Password</span>
                        <input
                          id="auth-password"
                          type="password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
                          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                          className="w-full rounded-lg border border-[#2C3942] bg-[#13191D] px-3 py-2 text-sm text-white placeholder:text-[#66827B] focus:outline-none focus:ring-2 focus:ring-[#47E2B5]/50 focus:border-[#47E2B5]"
                        />
                      </label>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 px-4 rounded-lg bg-[#47E2B5] hover:bg-[#38D3A6] text-[#13191D] font-semibold text-sm transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {loading
                        ? 'Please wait...'
                        : mode === 'login'
                        ? `Sign In as ${selectedPortal.charAt(0) + selectedPortal.slice(1).toLowerCase()}`
                        : mode === 'register'
                        ? `Create ${selectedPortal === 'TEACHER' ? 'Teacher' : 'Student'} Account`
                        : 'Send Reset Instructions'}
                    </button>
                  </form>

                  {/* Demo Quick-Fill for Active Portal */}
                  {mode === 'login' && activeMeta && (
                    <div className="pt-2.5 border-t border-[#26323B] space-y-1.5">
                      <div className="text-[11px] text-[#84A39B]">Seeded demo credentials:</div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEmail(activeMeta.demoEmail);
                            setPassword(activeMeta.demoPass);
                            setError(null);
                          }}
                          className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-[#232D35] hover:bg-[#2C3942] text-[#D9EFE8] transition-colors cursor-pointer"
                        >
                          {activeMeta.demoLabel}
                        </button>
                        {activeMeta.altDemo && (
                          <button
                            type="button"
                            onClick={() => {
                              setEmail(activeMeta.altDemo!.email);
                              setPassword(activeMeta.altDemo!.pass);
                              setError(null);
                            }}
                            className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-[#232D35] hover:bg-[#2C3942] text-[#D9EFE8] transition-colors cursor-pointer"
                          >
                            {activeMeta.altDemo.label}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </motion.div>
              )}
              </AnimatePresence>

              <div className="flex items-center gap-2 text-xs font-medium text-[#141A1F]/75">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Server-authoritative timers · Transparent proctoring</span>
              </div>
            </div>

            {/* Right Column: Seamless Exam Illustration from Reference Asset */}
            <div className="lg:col-span-7 relative flex items-center justify-center p-4 sm:p-6 lg:p-8 bg-[#47E2B5]">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1, y: [0, -5, 0] }}
                transition={{
                  opacity: { duration: 0.45, ease: EASE_SMOOTH },
                  scale: { duration: 0.45, ease: EASE_SMOOTH },
                  y: { duration: 6.5, repeat: Infinity, ease: 'easeInOut' },
                }}
                className="relative w-full max-w-[540px] aspect-[505/556] overflow-hidden select-none"
              >
                <img
                  src="/assets/aistudio/image_0b671d94.png"
                  alt="Student writing an online exam surrounded by test papers, clocks, and math symbols"
                  className="absolute max-w-none pointer-events-none"
                  style={{
                    width: '203.5%',
                    height: '133%',
                    left: '-82.8%',
                    top: '-14.6%',
                  }}
                />
              </motion.div>
            </div>
          </div>
        </motion.div>
      </main>
    </div>
  );
}
