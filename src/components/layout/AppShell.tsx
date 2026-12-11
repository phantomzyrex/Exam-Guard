import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  ClipboardCheck,
  BarChart3,
  Users,
  ShieldAlert,
  FileSpreadsheet,
  Settings,
  LogOut,
  Moon,
  Sun,
  Menu,
  X,
  GraduationCap,
  ShieldCheck,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { disconnectProctorSocket } from '../../lib/socket';
import { cn } from '../../lib/cn';
import { EASE_SMOOTH, PageTransition, SPRING_SNAPPY } from '../ui/MotionPrimitives';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

function getNavForRole(role: string): NavItem[] {
  switch (role) {
    case 'STUDENT':
      return [
        { to: '/student', label: 'My Exams', icon: GraduationCap },
        { to: '/privacy', label: 'Privacy & Data', icon: ShieldCheck },
      ];
    case 'PROCTOR':
      return [
        { to: '/proctor', label: 'Live Monitor', icon: ShieldAlert },
        { to: '/teacher/analytics', label: 'Integrity Analytics', icon: BarChart3 },
        { to: '/privacy', label: 'Privacy Policy', icon: ShieldCheck },
      ];
    case 'TEACHER':
      return [
        { to: '/teacher/exams', label: 'Exams', icon: FileSpreadsheet },
        { to: '/teacher/questions', label: 'Question Bank', icon: BookOpen },
        { to: '/teacher/grading', label: 'Grading Queue', icon: ClipboardCheck },
        { to: '/teacher/analytics', label: 'Analytics', icon: BarChart3 },
        { to: '/proctor', label: 'Live Proctoring', icon: ShieldAlert },
        { to: '/teacher/batches', label: 'Batches', icon: Users },
      ];
    case 'ADMIN':
      return [
        { to: '/admin', label: 'Admin Console', icon: Settings },
        { to: '/proctor', label: 'Live Proctoring', icon: ShieldAlert },
        { to: '/teacher/exams', label: 'Exams', icon: FileSpreadsheet },
        { to: '/teacher/questions', label: 'Question Bank', icon: BookOpen },
        { to: '/teacher/grading', label: 'Grading Queue', icon: ClipboardCheck },
        { to: '/teacher/analytics', label: 'Analytics', icon: BarChart3 },
      ];
    default:
      return [];
  }
}

export function AppShell({
  title,
  breadcrumb,
  primaryAction,
  children,
}: {
  title: string;
  breadcrumb?: string;
  primaryAction?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuthStore();
  const { darkMode, toggleDarkMode } = useUiStore();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const navItems = user ? getNavForRole(user.role) : [];

  const handleLogout = async () => {
    disconnectProctorSocket();
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex bg-[#F3FAF7] dark:bg-[#13191D] text-[#192024] dark:text-[#ECF7F3]">
      {/* Desktop Signature Charcoal Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 border-r border-[#242F37] bg-[#192024] text-[#ECF7F3]">
        <div className="h-16 px-6 flex items-center justify-between border-b border-[#26323B]">
          <Link to="/" className="flex items-center gap-2.5 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#47E2B5] shrink-0" aria-hidden="true" />
            <span className="font-display text-lg font-bold tracking-tight text-white">
              ExamGuard
            </span>
          </Link>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  'relative flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap',
                  active
                    ? 'text-[#141A1F] font-semibold'
                    : 'text-[#A8C2BC] hover:bg-[#232D35] hover:text-white'
                )}
              >
                {active && (
                  <motion.span
                    layoutId="sidebar-active-bg"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg bg-[#47E2B5]"
                  />
                )}
                <Icon className="w-4 h-4 shrink-0 relative z-10" />
                <span className="relative z-10">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#26323B] space-y-3">
          {user && (
            <div className="px-2">
              <div className="text-sm font-semibold text-white truncate">{user.name}</div>
              <div className="text-xs text-[#90AEA7] truncate">
                {user.role.charAt(0) + user.role.slice(1).toLowerCase()} · {user.email}
              </div>
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-[#D9EFE8] bg-[#232D35] hover:bg-[#2C3942] transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5 text-[#47E2B5]" /> : <Moon className="w-3.5 h-3.5 text-[#47E2B5]" />}
              <span>{darkMode ? 'Light' : 'Dark'}</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign out"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#A8C2BC] hover:bg-[#232D35] hover:text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Nav Drawer */}
      <AnimatePresence>
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-[#13191D]/70 backdrop-blur-[2px]"
              onClick={() => setMobileNavOpen(false)}
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.26, ease: EASE_SMOOTH }}
              className="relative w-72 max-w-[85vw] bg-[#192024] text-[#ECF7F3] flex flex-col h-full border-r border-[#26323B] z-10"
            >
              <div className="h-14 px-4 flex items-center justify-between border-b border-[#26323B]">
                <span className="flex items-center gap-2 font-display text-lg font-bold text-white">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#47E2B5]" aria-hidden="true" />
                  ExamGuard
                </span>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-2 rounded-lg text-[#A8C2BC] hover:bg-[#232D35]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 p-3 space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = location.pathname === item.to;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileNavOpen(false)}
                      className={cn(
                        'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium',
                        active
                          ? 'bg-[#47E2B5] text-[#141A1F] font-semibold'
                          : 'text-[#A8C2BC] hover:bg-[#232D35] hover:text-white'
                      )}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
              <div className="p-4 border-t border-[#26323B] flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleDarkMode}
                  className="flex-1 py-2 px-3 rounded-lg text-xs font-medium bg-[#232D35] text-[#D9EFE8]"
                >
                  {darkMode ? 'Light Mode' : 'Dark Mode'}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="py-2 px-3 rounded-lg text-xs font-medium text-red-400 hover:bg-red-950/40"
                >
                  Sign out
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-8 border-b border-[#D4E6DF] dark:border-[#26323B] bg-white dark:bg-[#192024] flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-[#E7F5EF] dark:hover:bg-[#232D35]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              {breadcrumb && (
                <div className="text-xs text-[#0E7C5D] dark:text-[#47E2B5] font-medium truncate">{breadcrumb}</div>
              )}
              <h1 className="text-lg font-bold tracking-tight text-[#192024] dark:text-white truncate">
                {title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {primaryAction}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1360px] w-full mx-auto">
          <PageTransition key={location.pathname}>{children}</PageTransition>
        </main>
      </div>
    </div>
  );
}
