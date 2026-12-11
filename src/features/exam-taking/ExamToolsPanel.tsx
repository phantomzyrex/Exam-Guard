import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  Calculator,
  Delete,
  Eraser,
  Keyboard,
  NotebookPen,
  X,
} from 'lucide-react';
import { evaluateMathExpression } from '../../shared/calculator';
import { Button, Modal, Textarea } from '../../components/ui/Primitives';
import { EASE_SMOOTH, SPRING_SNAPPY } from '../../components/ui/MotionPrimitives';
import { cn } from '../../lib/cn';

interface CalcHistoryItem {
  expr: string;
  result: string;
}

const CALC_SCI_KEYS = [
  { label: 'sin', insert: 'sin(' },
  { label: 'cos', insert: 'cos(' },
  { label: 'tan', insert: 'tan(' },
  { label: '√', insert: 'sqrt(' },
  { label: 'ln', insert: 'ln(' },
  { label: 'log₁₀', insert: 'log(' },
  { label: 'log₂', insert: 'log2(' },
  { label: 'xʸ', insert: '^' },
  { label: 'π', insert: 'pi' },
  { label: 'e', insert: 'e' },
  { label: '(', insert: '(' },
  { label: ')', insert: ')' },
];

const CALC_MAIN_KEYS = [
  '7', '8', '9', '/',
  '4', '5', '6', '*',
  '1', '2', '3', '-',
  '0', '.', '%', '+',
];

const FORMULA_GROUPS = [
  {
    title: 'Algorithm Complexity & Master Theorem',
    items: [
      { label: 'Master Theorem', formula: 'T(n) = aT(n/b) + f(n),  c_crit = log_b(a)' },
      { label: 'Growth Order', formula: 'O(1) < O(log n) < O(n) < O(n log n) < O(n²) < O(2ⁿ)' },
      { label: 'Binary Search', formula: 'Time: O(log n) · Space: O(1) iterative' },
      { label: 'Dijkstra (Min-Heap)', formula: 'Time: O((V + E) log V) · Non-negative weights' },
      { label: 'Merge / Heap Sort', formula: 'Worst: O(n log n) · Merge stable, Heap in-place' },
    ],
  },
  {
    title: 'Discrete Math & Probability',
    items: [
      { label: 'Combinations', formula: 'C(n, k) = n! / (k!(n - k)!)' },
      { label: 'Geometric Series', formula: 'Σ rᵏ (k=0..n-1) = (1 - rⁿ) / (1 - r)' },
      { label: 'Bayes Theorem', formula: 'P(A|B) = P(B|A) · P(A) / P(B)' },
      { label: 'Log Base Change', formula: 'log_b(x) = ln(x) / ln(b)' },
    ],
  },
  {
    title: 'Systems & Distributed Theory',
    items: [
      { label: 'Amdahl Law', formula: 'Speedup = 1 / ((1 - p) + p / s)' },
      { label: 'CAP Theorem', formula: 'During Partition (P): choose Consistency (C) or Availability (A)' },
      { label: 'Quorum Condition', formula: 'R + W > N  and  W > N / 2' },
    ],
  },
];

export function ScientificCalculatorDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [expr, setExpr] = useState('');
  const [output, setOutput] = useState<string>('0');
  const [error, setError] = useState<string | null>(null);
  const [lastAns, setLastAns] = useState<string | null>(null);
  const [history, setHistory] = useState<CalcHistoryItem[]>([]);

  const handleEvaluate = () => {
    const trimmed = expr.trim();
    if (!trimmed) return;
    const res = evaluateMathExpression(trimmed);
    if (res.ok) {
      setOutput(res.formatted);
      setLastAns(res.formatted);
      setError(null);
      setHistory((prev) => [{ expr: trimmed, result: res.formatted }, ...prev].slice(0, 8));
    } else {
      setError(res.error);
    }
  };

  const appendToken = (tok: string) => {
    setError(null);
    setExpr((prev) => prev + tok);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          initial={{ opacity: 0, y: 18, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 14, scale: 0.96 }}
          transition={{ duration: 0.22, ease: EASE_SMOOTH }}
          aria-label="Scientific Calculator"
          className="fixed bottom-4 left-4 z-40 w-[340px] max-w-[calc(100vw-2rem)] rounded-2xl bg-white dark:bg-[#1B2329] border border-[#C6DDD4] dark:border-[#2C3942] shadow-2xl overflow-hidden"
        >
          <div className="px-4 py-3 bg-[#192024] text-white flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Calculator className="w-4 h-4 text-[#47E2B5]" />
              <span>Scientific Calculator</span>
              <span className="text-[10px] font-mono text-[#90AEA7]">RAD</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scientific calculator"
              className="p-1 rounded-md text-[#A8C2BC] hover:text-white hover:bg-[#26323B] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-3.5 space-y-3">
            {/* Expression Input & Result Screen */}
            <div className="rounded-xl bg-[#F3FAF7] dark:bg-[#13191D] border border-[#D4E6DF] dark:border-[#26323B] p-3 space-y-1">
              <input
                type="text"
                value={expr}
                onChange={(e) => {
                  setExpr(e.target.value);
                  setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleEvaluate();
                  }
                }}
                placeholder="e.g. sqrt(144) + 2^3"
                aria-label="Calculator expression"
                className="w-full bg-transparent text-xs font-mono text-slate-600 dark:text-slate-300 focus:outline-none"
              />
              <div className="flex items-baseline justify-between gap-2">
                {error ? (
                  <span className="text-xs text-red-600 dark:text-red-400 font-medium">{error}</span>
                ) : (
                  <span className="text-[11px] text-slate-400 font-mono">Result</span>
                )}
                <span
                  data-testid="calc-result"
                  className="text-xl font-bold font-mono tabular-nums text-[#192024] dark:text-[#47E2B5] truncate"
                >
                  {output}
                </span>
              </div>
            </div>

            {/* Scientific Function Keys */}
            <div className="grid grid-cols-4 gap-1.5">
              {CALC_SCI_KEYS.map((k) => (
                <button
                  key={k.label}
                  type="button"
                  onClick={() => appendToken(k.insert)}
                  className="py-1.5 rounded-lg bg-[#ECF7F2] dark:bg-[#232D35] hover:bg-[#D9F2E7] dark:hover:bg-[#2D3A44] text-[11px] font-mono font-semibold text-[#192024] dark:text-[#D9EFE8] transition-colors cursor-pointer"
                >
                  {k.label}
                </button>
              ))}
            </div>

            {/* Main Keypad */}
            <div className="grid grid-cols-4 gap-1.5">
              {CALC_MAIN_KEYS.map((k) => {
                const isOp = ['/', '*', '-', '+', '%'].includes(k);
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => appendToken(k === '%' ? '/100' : k)}
                    className={cn(
                      'py-2 rounded-lg font-mono text-sm font-semibold transition-colors cursor-pointer',
                      isOp
                        ? 'bg-[#191F26] text-[#47E2B5] hover:bg-[#252E38]'
                        : 'bg-slate-100 dark:bg-[#151C21] hover:bg-slate-200 dark:hover:bg-[#232D35] text-[#192024] dark:text-white'
                    )}
                  >
                    {k}
                  </button>
                );
              })}
            </div>

            {/* Action Row */}
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setExpr('');
                  setOutput('0');
                  setError(null);
                }}
                className="py-2 rounded-lg text-xs font-semibold bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/50 dark:text-red-300 cursor-pointer"
              >
                AC
              </button>
              <button
                type="button"
                onClick={() => setExpr((prev) => prev.slice(0, -1))}
                aria-label="Backspace"
                className="py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-[#232D35] text-slate-700 dark:text-slate-200 hover:bg-slate-200 flex items-center justify-center cursor-pointer"
              >
                <Delete className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={!lastAns}
                onClick={() => lastAns && appendToken(lastAns)}
                className="py-2 rounded-lg text-xs font-mono font-semibold bg-slate-100 dark:bg-[#232D35] text-slate-700 dark:text-slate-200 hover:bg-slate-200 disabled:opacity-40 cursor-pointer"
              >
                Ans
              </button>
              <button
                type="button"
                onClick={handleEvaluate}
                className="py-2 rounded-lg text-sm font-mono font-bold bg-[#47E2B5] hover:bg-[#37D4A6] text-[#141A1F] cursor-pointer"
              >
                =
              </button>
            </div>

            {/* History Tape */}
            {history.length > 0 && (
              <div className="pt-2 border-t border-[#D4E6DF] dark:border-[#26323B] space-y-1 max-h-24 overflow-y-auto">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Recent Tape
                </div>
                {history.map((h, i) => (
                  <button
                    key={`${h.expr}-${i}`}
                    type="button"
                    onClick={() => setExpr(h.expr)}
                    className="w-full flex items-center justify-between text-[11px] font-mono px-2 py-1 rounded hover:bg-[#ECF7F2] dark:hover:bg-[#232D35] cursor-pointer"
                  >
                    <span className="text-slate-500 truncate max-w-[175px]">{h.expr}</span>
                    <span className="font-semibold text-[#0E7C5D] dark:text-[#47E2B5] tabular-nums">
                      = {h.result}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

export function ScratchpadDrawer({
  attemptId,
  open,
  onClose,
}: {
  attemptId: string;
  open: boolean;
  onClose: () => void;
}) {
  const storageKey = `examguard_scratchpad_${attemptId}`;
  const [activeTab, setActiveTab] = useState<'notes' | 'formulas'>('notes');
  const [notes, setNotes] = useState(() => {
    try {
      return sessionStorage.getItem(storageKey) ?? '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, notes);
    } catch {
      // ignore storage quota errors
    }
  }, [notes, storageKey]);

  const wordCount = notes.trim() ? notes.trim().split(/\s+/).length : 0;

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 24 }}
          transition={{ duration: 0.24, ease: EASE_SMOOTH }}
          aria-label="Scratchpad and Formula Reference"
          className="fixed bottom-4 right-4 z-40 w-[380px] max-w-[calc(100vw-2rem)] rounded-2xl bg-white dark:bg-[#1B2329] border border-[#C6DDD4] dark:border-[#2C3942] shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
        >
          <div className="px-4 py-3 bg-[#192024] text-white flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <NotebookPen className="w-4 h-4 text-[#47E2B5]" />
              <span>Workspace Scratchpad</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scratchpad drawer"
              className="p-1 rounded-md text-[#A8C2BC] hover:text-white hover:bg-[#26323B] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-3.5 pt-3">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#ECF7F2] dark:bg-[#13191D]">
              {[
                { id: 'notes' as const, label: 'Rough Notes', icon: NotebookPen },
                { id: 'formulas' as const, label: 'Formula Sheet', icon: BookOpen },
              ].map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={cn(
                      'relative inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer',
                      active ? 'text-[#141A1F]' : 'text-slate-600 dark:text-slate-400'
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="scratchpad-tab-bg"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-md bg-[#47E2B5]"
                      />
                    )}
                    <Icon className="w-3.5 h-3.5 relative z-10" />
                    <span className="relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-3.5 flex-1 overflow-y-auto">
            {activeTab === 'notes' ? (
              <div className="space-y-2.5">
                <Textarea
                  rows={10}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Jot down intermediate equations, recursion trees, or essay outlines here. Notes stay local to this browser tab and are cleared when you submit."
                  className="font-mono text-xs leading-relaxed"
                />
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-mono tabular-nums">{wordCount} words · local only</span>
                  <button
                    type="button"
                    onClick={() => setNotes('')}
                    disabled={!notes}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-600 disabled:opacity-40 cursor-pointer"
                  >
                    <Eraser className="w-3 h-3" />
                    Clear
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {FORMULA_GROUPS.map((grp) => (
                  <div key={grp.title} className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#0E7C5D] dark:text-[#47E2B5]">
                      {grp.title}
                    </div>
                    <div className="space-y-1.5">
                      {grp.items.map((item) => (
                        <div
                          key={item.label}
                          className="p-2.5 rounded-lg bg-[#F4FBF8] dark:bg-[#151C21] border border-[#D4E6DF] dark:border-[#26323B]"
                        >
                          <div className="text-[11px] font-semibold text-[#192024] dark:text-white">
                            {item.label}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                            {item.formula}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

export function KeyboardShortcutsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const shortcuts = [
    { keys: 'Alt + →  or  Alt + N', action: 'Next question' },
    { keys: 'Alt + ←  or  Alt + P', action: 'Previous question' },
    { keys: '1 – 4', action: 'Quick-select MCQ option A–D (outside text fields)' },
    { keys: 'Alt + F', action: 'Toggle Mark for Review on current question' },
    { keys: 'Alt + C', action: 'Toggle built-in Scientific Calculator' },
    { keys: 'Alt + S', action: 'Toggle Scratchpad & Formula Reference' },
    { keys: 'Alt + Z', action: 'Toggle Zen Focus Mode' },
    { keys: '?', action: 'Show or hide this Keyboard Shortcuts guide' },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Examination Keyboard Shortcuts"
      description="Navigate faster without leaving the secure examination window."
      maxWidth="max-w-lg"
    >
      <div className="space-y-4">
        <div className="divide-y divide-[#D4E6DF] dark:divide-[#26323B] border border-[#D4E6DF] dark:border-[#26323B] rounded-xl overflow-hidden">
          {shortcuts.map((s) => (
            <div
              key={s.keys}
              className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs bg-white dark:bg-[#1B2329]"
            >
              <span className="text-slate-700 dark:text-slate-300">{s.action}</span>
              <kbd className="px-2 py-1 rounded-md bg-[#ECF7F2] dark:bg-[#151C21] border border-[#C6DDD4] dark:border-[#2C3942] font-mono text-[11px] font-semibold text-[#192024] dark:text-[#47E2B5] shrink-0">
                {s.keys}
              </kbd>
            </div>
          ))}
        </div>
        <div className="flex justify-end">
          <Button size="sm" onClick={onClose}>
            <Keyboard className="w-3.5 h-3.5" />
            Got It
          </Button>
        </div>
      </div>
    </Modal>
  );
}
