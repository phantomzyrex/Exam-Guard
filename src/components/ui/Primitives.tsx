import React from 'react';
import { X, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '../../lib/cn';
import { useUiStore } from '../../store/uiStore';
import { getRiskTier } from '../../shared/constants';
import { EASE_SMOOTH, SPRING_SNAPPY } from './MotionPrimitives';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  type = 'button',
  ...props
}: ButtonProps) {
  const variants: Record<string, string> = {
    primary:
      'bg-[#191F26] text-white hover:bg-[#252E38] dark:bg-[#47E2B5] dark:text-[#13191D] dark:hover:bg-[#3BD4A7] border border-transparent font-semibold',
    secondary:
      'bg-[#47E2B5] text-[#13191D] hover:bg-[#37D4A6] dark:bg-[#232D35] dark:text-[#E9FFFF] dark:hover:bg-[#2D3A44] border border-transparent font-semibold',
    outline:
      'bg-white text-[#192024] border border-[#C6DDD4] hover:bg-[#ECF8F3] dark:bg-[#1B2329] dark:text-[#ECF7F3] dark:border-[#2C3942] dark:hover:bg-[#232D35]',
    ghost:
      'bg-transparent text-[#243038] hover:bg-[#E7F5EF] dark:text-[#C5DCD4] dark:hover:bg-[#232D35] border border-transparent',
    danger:
      'bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500 border border-transparent',
  };

  const sizes: Record<string, string> = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2 text-sm',
    lg: 'px-5 py-2.5 text-sm',
  };

  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#47E2B5] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#13191D] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 cursor-pointer',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    />
  );
}

export function Input({
  className,
  label,
  id,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  const field = (
    <input
      id={id}
      className={cn(
        'w-full rounded-lg border border-[#C6DDD4] dark:border-[#2C3942] bg-white dark:bg-[#151C21] px-3 py-2 text-sm text-[#192024] dark:text-[#ECF7F3] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#47E2B5]/45 focus:border-[#0E7C5D] dark:focus:border-[#47E2B5] transition-colors',
        className
      )}
      {...props}
    />
  );
  if (!label) return field;
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">{label}</span>
      {field}
    </label>
  );
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'w-full rounded-lg border border-[#C6DDD4] dark:border-[#2C3942] bg-white dark:bg-[#151C21] px-3 py-2 text-sm text-[#192024] dark:text-[#ECF7F3] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#47E2B5]/45 focus:border-[#0E7C5D] dark:focus:border-[#47E2B5] transition-colors',
        className
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  label,
  id,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  const field = (
    <select
      id={id}
      className={cn(
        'w-full rounded-lg border border-[#C6DDD4] dark:border-[#2C3942] bg-white dark:bg-[#151C21] px-3 py-2 text-sm text-[#192024] dark:text-[#ECF7F3] focus:outline-none focus:ring-2 focus:ring-[#47E2B5]/45 focus:border-[#0E7C5D] dark:focus:border-[#47E2B5] transition-colors',
        className
      )}
      {...props}
    />
  );
  if (!label) return field;
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">{label}</span>
      {field}
    </label>
  );
}

export function Surface({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-xl bg-white dark:bg-[#1B2329] border border-[#D4E6DF] dark:border-[#26323B]',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#10161B]/65 backdrop-blur-[3px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.24, ease: EASE_SMOOTH }}
            className={cn(
              'w-full rounded-xl bg-white dark:bg-[#1B2329] border border-[#D4E6DF] dark:border-[#26323B] shadow-2xl max-h-[90vh] flex flex-col',
              maxWidth
            )}
          >
            <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#D4E6DF] dark:border-[#26323B]">
              <div>
                <h2 className="text-lg font-semibold text-[#192024] dark:text-slate-100">{title}</h2>
                {description && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{description}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={`Close ${title}`}
                className="p-1.5 rounded-lg text-slate-500 hover:text-[#192024] hover:bg-[#ECF7F2] dark:hover:text-slate-100 dark:hover:bg-[#232D35] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto flex-1">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function ToastStack() {
  const { toasts, dismissToast } = useUiStore();

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)] pointer-events-none" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const icon =
            t.variant === 'danger' ? (
              <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            ) : t.variant === 'warning' ? (
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            ) : t.variant === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 text-[#0E7C5D] dark:text-[#47E2B5] shrink-0 mt-0.5" />
            );
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, x: 28, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 28, scale: 0.95 }}
              transition={SPRING_SNAPPY}
              className="pointer-events-auto flex items-start gap-3 rounded-xl bg-white dark:bg-[#1B2329] border border-[#D4E6DF] dark:border-[#2C3942] p-3.5 shadow-lg"
            >
              {icon}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-[#192024] dark:text-slate-100">{t.title}</p>
                {t.description && <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{t.description}</p>}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss notification"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

export function RiskRing({ score, size = 48 }: { score: number; size?: number }) {
  const tier = getRiskTier(score);
  const stroke = 4;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.min(100, Math.max(0, score)) / 100) * circumference;

  const strokeColor =
    tier === 'HIGH' ? 'stroke-red-600 dark:stroke-red-500' : tier === 'MEDIUM' ? 'stroke-amber-500' : 'stroke-emerald-600 dark:stroke-emerald-500';
  const textColor =
    tier === 'HIGH' ? 'text-red-700 dark:text-red-400' : tier === 'MEDIUM' ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400';

  return (
    <div className="inline-flex items-center gap-2 shrink-0" aria-label={`Risk score ${score} out of 100, ${tier} risk`}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={stroke}
            className="stroke-slate-200 dark:stroke-slate-800"
          />
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={stroke}
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: offset }}
            transition={{ duration: 0.65, ease: EASE_SMOOTH }}
            strokeLinecap="round"
            className={strokeColor}
          />
        </svg>
        <span className={cn('absolute inset-0 flex items-center justify-center font-mono text-xs font-semibold tabular-nums', textColor)}>
          {score}
        </span>
      </div>
      <div className="text-left leading-tight">
        <div className={cn('text-xs font-semibold', textColor)}>{tier === 'HIGH' ? 'High Risk' : tier === 'MEDIUM' ? 'Medium Risk' : 'Low Risk'}</div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">Index {score}/100</div>
      </div>
    </div>
  );
}

/**
 * Safe inline Markdown renderer (bold, inline code, line breaks) with zero raw HTML injection.
 */
export function SafeMarkdown({ text, className }: { text: string; className?: string }) {
  const lines = text.split('\n');
  return (
    <div className={cn('space-y-1.5', className)}>
      {lines.map((line, lineIdx) => {
        const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\$[^$]+\$)/g);
        return (
          <p key={lineIdx} className="leading-relaxed">
            {tokens.map((tok, i) => {
              if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
                return (
                  <strong key={i} className="font-semibold text-slate-900 dark:text-slate-50">
                    {tok.slice(2, -2)}
                  </strong>
                );
              }
              if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
                return (
                  <code
                    key={i}
                    className="font-mono text-[0.9em] bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-slate-800 dark:text-slate-200"
                  >
                    {tok.slice(1, -1)}
                  </code>
                );
              }
              if (tok.startsWith('$') && tok.endsWith('$') && tok.length > 2) {
                const expr = tok
                  .slice(1, -1)
                  .replace(/\\log/g, 'log')
                  .replace(/\\times/g, '×')
                  .replace(/\\le/g, '≤')
                  .replace(/\\ge/g, '≥')
                  .replace(/\\cdot/g, '·')
                  .replace(/\\theta/gi, 'Θ')
                  .replace(/\\omega/gi, 'Ω');
                return (
                  <span key={i} className="font-mono italic text-[0.95em] text-slate-900 dark:text-slate-100">
                    {expr}
                  </span>
                );
              }
              return <React.Fragment key={i}>{tok}</React.Fragment>;
            })}
          </p>
        );
      })}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/50 p-10 text-center">
      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="h-14 rounded-lg bg-slate-200/70 dark:bg-slate-800/70 animate-pulse"
        />
      ))}
    </div>
  );
}
