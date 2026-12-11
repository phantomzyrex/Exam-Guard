import React, { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Papa from 'papaparse';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Search,
  Trash2,
  Upload,
  Users,
  AlertCircle,
  Clock,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useUiStore } from '../../store/uiStore';
import { Button, Input, Modal, Select, SkeletonRows, Textarea } from '../ui/Primitives';
import { EASE_SMOOTH, SPRING_SNAPPY } from '../ui/MotionPrimitives';
import { cn } from '../../lib/cn';

interface RosterStudent {
  userId: string;
  name: string;
  email: string;
  isActive: boolean;
  batchIds: string[];
  batchNames: string[];
  directAssigned: boolean;
  attemptId: string | null;
  attemptStatus: string;
  score: number | null;
  maxScore: number | null;
  riskScore: number | null;
  violationCount: number;
  accommodation: {
    extraTimePercent: number;
    waiveWebcam: boolean;
    waiveMicrophone: boolean;
    waiveFullscreen: boolean;
  } | null;
  createdAt: string;
}

interface RosterBatch {
  id: string;
  name: string;
  memberCount: number;
  assigned: boolean;
}

interface ExamRosterResponse {
  exam: {
    id: string;
    title: string;
    subject: string;
    status: string;
    startsAt: string;
    endsAt: string;
  };
  assignedBatchIds: string[];
  allBatches: RosterBatch[];
  students: RosterStudent[];
}

type SortField = 'name' | 'email' | 'batch' | 'status' | 'score' | 'riskScore';
type SortDir = 'asc' | 'desc';

const SAMPLE_CSV = `name,email,batch,extraTimePercent
Elena Rostova,elena.rostova@examguard.edu,CS-301 Evening Batch,0
Marcus Vance,marcus.vance@examguard.edu,CS-301 Evening Batch,25
Sora Takahashi,sora.takahashi@examguard.edu,CS-301 Honors Section,0
Devon Brooks,devon.brooks@examguard.edu,CS-301 Honors Section,15`;

const STATUS_RANK: Record<string, number> = {
  ACTIVE: 1,
  PAUSED: 2,
  TERMINATED: 3,
  AUTO_SUBMITTED: 4,
  SUBMITTED: 5,
  NOT_STARTED: 6,
};

interface ParsedPreviewRow {
  rowNum: number;
  name: string;
  email: string;
  batch: string;
  extraTimePercent: number;
  valid: boolean;
  error?: string;
}

export function ExamBatchModal({
  examId,
  examTitle,
  open,
  onClose,
  readOnly = false,
}: {
  examId: string | null;
  examTitle?: string;
  open: boolean;
  onClose: () => void;
  readOnly?: boolean;
}) {
  const queryClient = useQueryClient();
  const addToast = useUiStore((s) => s.addToast);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<'roster' | 'csv'>('roster');
  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [togglingBatchId, setTogglingBatchId] = useState<string | null>(null);
  const [removingUserId, setRemovingUserId] = useState<string | null>(null);

  // Bulk CSV state
  const [csvText, setCsvText] = useState('');
  const [defaultBatchName, setDefaultBatchName] = useState('');
  const [draggingFile, setDraggingFile] = useState(false);
  const [importing, setImporting] = useState(false);

  const rosterQuery = useQuery({
    queryKey: ['exam-roster', examId],
    queryFn: () => apiFetch<ExamRosterResponse>(`/api/exams/${examId}/roster`),
    enabled: open && Boolean(examId),
  });

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'riskScore' || field === 'score' ? 'desc' : 'asc');
    }
  };

  const filteredAndSortedStudents = useMemo(() => {
    const list = rosterQuery.data?.students ?? [];
    const needle = search.trim().toLowerCase();

    const filtered = list.filter((s) => {
      if (needle) {
        const hay = `${s.name} ${s.email} ${s.batchNames.join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      if (batchFilter && !s.batchIds.includes(batchFilter)) return false;
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'SUBMITTED') {
          if (s.attemptStatus !== 'SUBMITTED' && s.attemptStatus !== 'AUTO_SUBMITTED') return false;
        } else if (s.attemptStatus !== statusFilter) {
          return false;
        }
      }
      return true;
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'name':
          cmp = a.name.localeCompare(b.name);
          break;
        case 'email':
          cmp = a.email.localeCompare(b.email);
          break;
        case 'batch':
          cmp = (a.batchNames[0] || 'zzz').localeCompare(b.batchNames[0] || 'zzz');
          break;
        case 'status':
          cmp = (STATUS_RANK[a.attemptStatus] ?? 99) - (STATUS_RANK[b.attemptStatus] ?? 99);
          break;
        case 'score': {
          const sa = a.score === null ? -1 : a.score;
          const sb = b.score === null ? -1 : b.score;
          cmp = sa - sb;
          break;
        }
        case 'riskScore': {
          const ra = a.riskScore === null ? -1 : a.riskScore;
          const rb = b.riskScore === null ? -1 : b.riskScore;
          cmp = ra - rb;
          break;
        }
      }
      return cmp !== 0 ? cmp * dir : a.name.localeCompare(b.name);
    });
  }, [rosterQuery.data?.students, search, batchFilter, statusFilter, sortField, sortDir]);

  const parsedPreview = useMemo<ParsedPreviewRow[]>(() => {
    if (!csvText.trim()) return [];
    const parsed = Papa.parse<Record<string, string>>(csvText.trim(), {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim().toLowerCase(),
    });
    return (parsed.data || []).map((row, idx) => {
      const name = String(row.name || row.student_name || row.fullname || '').trim();
      const email = String(row.email || row.student_email || '').trim().toLowerCase();
      const batch =
        String(row.batch || row.cohort || row.section || '').trim() ||
        defaultBatchName.trim() ||
        'Imported Session Batch';
      const rawExtra = Number(row.extratimepercent ?? row.extra_time_percent ?? row.extratime ?? 0);
      const extraTimePercent = Number.isFinite(rawExtra) ? Math.max(0, Math.min(200, Math.round(rawExtra))) : 0;

      if (!name) {
        return { rowNum: idx + 2, name: '(missing)', email, batch, extraTimePercent, valid: false, error: 'Missing name' };
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return { rowNum: idx + 2, name, email: email || '(missing)', batch, extraTimePercent, valid: false, error: 'Invalid email' };
      }
      return { rowNum: idx + 2, name, email, batch, extraTimePercent, valid: true };
    });
  }, [csvText, defaultBatchName]);

  const validPreviewCount = parsedPreview.filter((r) => r.valid).length;
  const invalidPreviewCount = parsedPreview.length - validPreviewCount;

  const handleToggleBatch = async (batch: RosterBatch) => {
    if (!examId || !rosterQuery.data || readOnly) return;
    setTogglingBatchId(batch.id);
    try {
      const currentIds = rosterQuery.data.assignedBatchIds;
      const nextIds = batch.assigned
        ? currentIds.filter((id) => id !== batch.id)
        : [...currentIds, batch.id];
      await apiFetch(`/api/exams/${examId}/assign`, {
        method: 'POST',
        body: JSON.stringify({ batchIds: nextIds }),
      });
      addToast({
        title: batch.assigned ? `Detached ${batch.name}` : `Assigned ${batch.name} to exam session`,
        variant: 'success',
      });
      queryClient.invalidateQueries({ queryKey: ['exam-roster', examId] });
      queryClient.invalidateQueries({ queryKey: ['exams-list'] });
    } catch (err) {
      addToast({
        title: 'Could not update batch assignment',
        description: err instanceof Error ? err.message : undefined,
        variant: 'danger',
      });
    } finally {
      setTogglingBatchId(null);
    }
  };

  const handleRemoveStudent = async (student: RosterStudent) => {
    if (!examId || readOnly) return;
    setRemovingUserId(student.userId);
    try {
      await apiFetch(`/api/exams/${examId}/roster/students/${student.userId}`, {
        method: 'DELETE',
      });
      addToast({ title: `Removed ${student.name} from exam session`, variant: 'default' });
      queryClient.invalidateQueries({ queryKey: ['exam-roster', examId] });
      queryClient.invalidateQueries({ queryKey: ['exams-list'] });
      queryClient.invalidateQueries({ queryKey: ['batches-list'] });
    } catch (err) {
      addToast({
        title: 'Could not remove student',
        description: err instanceof Error ? err.message : undefined,
        variant: 'danger',
      });
    } finally {
      setRemovingUserId(null);
    }
  };

  const handleFileRead = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'examguard-roster-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCurrentRoster = () => {
    const headers = ['name', 'email', 'batches', 'status', 'score', 'maxScore', 'riskScore', 'extraTimePercent'];
    const rows = filteredAndSortedStudents.map((s) => [
      s.name,
      s.email,
      s.batchNames.join(' | '),
      s.attemptStatus,
      s.score ?? '',
      s.maxScore ?? '',
      s.riskScore ?? '',
      s.accommodation?.extraTimePercent ?? 0,
    ]);
    const csv = Papa.unparse({ fields: headers, data: rows });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `exam-roster-${examId || 'session'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examId || !csvText.trim() || readOnly) return;
    setImporting(true);
    try {
      const res = await apiFetch<{
        createdUsers: number;
        existingUsersEnrolled: number;
        batchesAssigned: string[];
        accommodationsApplied: number;
        skipped: Array<{ row: number; reason: string }>;
      }>(`/api/exams/${examId}/roster/import-csv`, {
        method: 'POST',
        body: JSON.stringify({
          csvText,
          defaultBatchName: defaultBatchName.trim() || undefined,
        }),
      });

      addToast({
        title: `Imported ${res.createdUsers + res.existingUsersEnrolled} student(s) into exam session`,
        description: `${res.createdUsers} new accounts created · ${res.existingUsersEnrolled} existing enrolled · ${res.batchesAssigned.length} batch(es) linked.`,
        variant: 'success',
      });
      setCsvText('');
      setTab('roster');
      queryClient.invalidateQueries({ queryKey: ['exam-roster', examId] });
      queryClient.invalidateQueries({ queryKey: ['exams-list'] });
      queryClient.invalidateQueries({ queryKey: ['batches-list'] });
      queryClient.invalidateQueries({ queryKey: ['proctor-live'] });
    } catch (err) {
      addToast({
        title: 'CSV import failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'danger',
      });
    } finally {
      setImporting(false);
    }
  };

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return <ArrowUpDown className="w-3 h-3 opacity-45" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-[#0E7C5D] dark:text-[#47E2B5]" />
    ) : (
      <ArrowDown className="w-3 h-3 text-[#0E7C5D] dark:text-[#47E2B5]" />
    );
  };

  const resolvedTitle = rosterQuery.data?.exam.title || examTitle || 'Current Exam Session';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Session Batch & Roster — ${resolvedTitle}`}
      description="Assign cohorts, sort enrolled candidates across status or risk metrics, and bulk-import students via CSV for this exam session."
      maxWidth="max-w-5xl"
    >
      <div className="space-y-5">
        {/* Top Animated Tab Bar + Summary Counters */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#D4E6DF] dark:border-[#26323B]">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#ECF7F2] dark:bg-[#151C21] border border-[#D4E6DF] dark:border-[#26323B]">
            {[
              { id: 'roster' as const, label: 'Session Roster & Sorting', icon: Users },
              ...(!readOnly ? [{ id: 'csv' as const, label: 'Bulk CSV Import', icon: Upload }] : []),
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    'relative inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                    active
                      ? 'text-[#141A1F]'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="batch-modal-tab-bg"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-lg bg-[#47E2B5] shadow-sm"
                    />
                  )}
                  <Icon className="w-3.5 h-3.5 relative z-10" />
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>

          {rosterQuery.data && (
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
              <span>
                <strong className="text-[#192024] dark:text-white">{rosterQuery.data.students.length}</strong> enrolled
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="text-[#0E7C5D] dark:text-[#47E2B5]">{rosterQuery.data.assignedBatchIds.length}</strong> assigned batch(es)
              </span>
              <Button size="sm" variant="outline" onClick={handleExportCurrentRoster}>
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </Button>
            </div>
          )}
        </div>

        <AnimatePresence mode="wait">
          {tab === 'roster' ? (
            <motion.div
              key="roster-tab"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_SMOOTH }}
              className="space-y-5"
            >
              {rosterQuery.isLoading ? (
                <SkeletonRows count={4} />
              ) : rosterQuery.data ? (
                <>
                  {/* Quick Batch Assignment Toggles */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#192024] dark:text-white">
                        Assigned Cohorts for This Exam Session
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {readOnly ? 'View-only mode' : 'Click any batch to attach or detach from this session'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {rosterQuery.data.allBatches.map((batch) => (
                        <button
                          key={batch.id}
                          type="button"
                          disabled={readOnly || togglingBatchId === batch.id}
                          onClick={() => handleToggleBatch(batch)}
                          className={cn(
                            'flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer disabled:cursor-default',
                            batch.assigned
                              ? 'border-[#0E7C5D] bg-[#E8FAF3] dark:bg-[#47E2B5]/12 dark:border-[#47E2B5]'
                              : 'border-[#D4E6DF] dark:border-[#26323B] bg-white dark:bg-[#151C21] hover:border-[#0E7C5D]/50'
                          )}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#192024] dark:text-white truncate">
                              {batch.name}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                              {batch.memberCount} students
                            </div>
                          </div>
                          <span
                            className={cn(
                              'text-[11px] font-semibold shrink-0',
                              batch.assigned
                                ? 'text-[#0E7C5D] dark:text-[#47E2B5]'
                                : 'text-slate-400 dark:text-slate-500'
                            )}
                          >
                            {togglingBatchId === batch.id
                              ? 'Updating...'
                              : batch.assigned
                              ? 'Assigned'
                              : 'Attach'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Filter + Sort Control Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                    <div className="sm:col-span-5 relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <Input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search by student name, email, or batch..."
                        className="pl-8 text-xs"
                        aria-label="Search enrolled students"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <Select
                        aria-label="Filter roster by batch"
                        value={batchFilter}
                        onChange={(e) => setBatchFilter(e.target.value)}
                        className="text-xs"
                      >
                        <option value="">All Assigned Batches</option>
                        {rosterQuery.data.allBatches
                          .filter((b) => b.assigned)
                          .map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                      </Select>
                    </div>
                    <div className="sm:col-span-2">
                      <Select
                        aria-label="Filter roster by status"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="text-xs"
                      >
                        <option value="ALL">All Statuses</option>
                        <option value="ACTIVE">Live Active</option>
                        <option value="PAUSED">Paused</option>
                        <option value="SUBMITTED">Submitted</option>
                        <option value="NOT_STARTED">Not Started</option>
                      </Select>
                    </div>
                    <div className="sm:col-span-2">
                      <Select
                        aria-label="Sort roster by column"
                        value={`${sortField}:${sortDir}`}
                        onChange={(e) => {
                          const [f, d] = e.target.value.split(':') as [SortField, SortDir];
                          setSortField(f);
                          setSortDir(d);
                        }}
                        className="text-xs"
                      >
                        <option value="name:asc">Name (A-Z)</option>
                        <option value="name:desc">Name (Z-A)</option>
                        <option value="batch:asc">Batch (A-Z)</option>
                        <option value="status:asc">Status (Live First)</option>
                        <option value="score:desc">Score (High-Low)</option>
                        <option value="riskScore:desc">Risk (High-Low)</option>
                      </Select>
                    </div>
                  </div>

                  {/* Multi-Column Sortable Candidate Table */}
                  <div className="rounded-xl border border-[#D4E6DF] dark:border-[#26323B] overflow-hidden">
                    <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="sticky top-0 z-10 bg-[#ECF7F2] dark:bg-[#151C21] border-b border-[#D4E6DF] dark:border-[#26323B] text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-3.5 py-2.5 font-semibold">
                              <button
                                type="button"
                                onClick={() => handleSort('name')}
                                className="inline-flex items-center gap-1.5 hover:text-[#0E7C5D] dark:hover:text-[#47E2B5] cursor-pointer"
                              >
                                <span>Student</span>
                                <SortIcon field="name" />
                              </button>
                            </th>
                            <th className="px-3.5 py-2.5 font-semibold">
                              <button
                                type="button"
                                onClick={() => handleSort('batch')}
                                className="inline-flex items-center gap-1.5 hover:text-[#0E7C5D] dark:hover:text-[#47E2B5] cursor-pointer"
                              >
                                <span>Batch</span>
                                <SortIcon field="batch" />
                              </button>
                            </th>
                            <th className="px-3.5 py-2.5 font-semibold">
                              <button
                                type="button"
                                onClick={() => handleSort('status')}
                                className="inline-flex items-center gap-1.5 hover:text-[#0E7C5D] dark:hover:text-[#47E2B5] cursor-pointer"
                              >
                                <span>Session Status</span>
                                <SortIcon field="status" />
                              </button>
                            </th>
                            <th className="px-3.5 py-2.5 font-semibold text-right">
                              <button
                                type="button"
                                onClick={() => handleSort('score')}
                                className="inline-flex items-center gap-1.5 hover:text-[#0E7C5D] dark:hover:text-[#47E2B5] cursor-pointer ml-auto"
                              >
                                <span>Score</span>
                                <SortIcon field="score" />
                              </button>
                            </th>
                            <th className="px-3.5 py-2.5 font-semibold text-right">
                              <button
                                type="button"
                                onClick={() => handleSort('riskScore')}
                                className="inline-flex items-center gap-1.5 hover:text-[#0E7C5D] dark:hover:text-[#47E2B5] cursor-pointer ml-auto"
                              >
                                <span>Risk Index</span>
                                <SortIcon field="riskScore" />
                              </button>
                            </th>
                            {!readOnly && <th className="px-3 py-2.5 text-right font-semibold">Action</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E4F0EB] dark:divide-[#243039] bg-white dark:bg-[#1B2329]">
                          {filteredAndSortedStudents.length === 0 ? (
                            <tr>
                              <td colSpan={readOnly ? 5 : 6} className="px-4 py-10 text-center text-slate-500">
                                No students match the current filters. Assign a batch above or switch to Bulk CSV Import.
                              </td>
                            </tr>
                          ) : (
                            filteredAndSortedStudents.map((student) => (
                              <motion.tr
                                key={student.userId}
                                layout="position"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                transition={{ duration: 0.18 }}
                                className="hover:bg-[#F4FBF8] dark:hover:bg-[#222C34]/70 transition-colors"
                              >
                                <td className="px-3.5 py-2.5">
                                  <div className="font-semibold text-[#192024] dark:text-white flex items-center gap-2">
                                    <span>{student.name}</span>
                                    {student.accommodation && student.accommodation.extraTimePercent > 0 && (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#0E7C5D] dark:text-[#47E2B5]">
                                        <Clock className="w-3 h-3" />+{student.accommodation.extraTimePercent}%
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{student.email}</div>
                                </td>
                                <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-300">
                                  {student.batchNames.length > 0 ? student.batchNames.join(', ') : 'Direct Enrollment'}
                                </td>
                                <td className="px-3.5 py-2.5 font-medium">
                                  <span
                                    className={cn(
                                      student.attemptStatus === 'ACTIVE'
                                        ? 'text-[#0E7C5D] dark:text-[#47E2B5]'
                                        : student.attemptStatus === 'PAUSED'
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : student.attemptStatus === 'TERMINATED'
                                        ? 'text-red-600 dark:text-red-400'
                                        : 'text-slate-500 dark:text-slate-400'
                                    )}
                                  >
                                    {student.attemptStatus.replace('_', ' ')}
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#192024] dark:text-slate-200">
                                  {student.score !== null && student.maxScore !== null
                                    ? `${student.score} / ${student.maxScore}`
                                    : '—'}
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                                  {student.riskScore !== null ? (
                                    <span
                                      className={cn(
                                        'font-semibold',
                                        student.riskScore >= 55
                                          ? 'text-red-600 dark:text-red-400'
                                          : student.riskScore >= 25
                                          ? 'text-amber-600 dark:text-amber-400'
                                          : 'text-[#0E7C5D] dark:text-[#47E2B5]'
                                      )}
                                    >
                                      {student.riskScore}/100
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                {!readOnly && (
                                  <td className="px-3 py-2.5 text-right">
                                    <button
                                      type="button"
                                      disabled={removingUserId === student.userId}
                                      onClick={() => handleRemoveStudent(student)}
                                      aria-label={`Remove ${student.name} from exam session`}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                )}
                              </motion.tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : null}
            </motion.div>
          ) : (
            <motion.form
              key="csv-tab"
              onSubmit={handleImportCsv}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_SMOOTH }}
              className="space-y-4"
            >
              {/* Drag & Drop CSV File Picker */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDraggingFile(true);
                }}
                onDragLeave={() => setDraggingFile(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDraggingFile(false);
                  handleFileRead(e.dataTransfer.files[0]);
                }}
                className={cn(
                  'rounded-xl border-2 border-dashed p-5 text-center transition-colors',
                  draggingFile
                    ? 'border-[#0E7C5D] bg-[#E8FAF3] dark:border-[#47E2B5] dark:bg-[#47E2B5]/10'
                    : 'border-[#C6DDD4] dark:border-[#2C3942] bg-[#F6FCF9] dark:bg-[#151C21]'
                )}
              >
                <FileSpreadsheet className="w-7 h-7 mx-auto text-[#0E7C5D] dark:text-[#47E2B5]" />
                <div className="mt-2 text-sm font-semibold text-[#192024] dark:text-white">
                  Drop a CSV roster file here, or browse from your device
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Columns supported: <code className="font-mono">name, email, batch, extraTimePercent</code>. New student accounts are provisioned automatically with temporary password <code className="font-mono">Welcome@1234</code>.
                </p>
                <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => handleFileRead(e.target.files?.[0])}
                  />
                  <Button size="sm" variant="secondary" onClick={() => fileInputRef.current?.click()}>
                    <Upload className="w-3.5 h-3.5" />
                    Choose CSV File
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setCsvText(SAMPLE_CSV)}>
                    Load Sample Roster
                  </Button>
                  <Button size="sm" variant="ghost" onClick={handleDownloadTemplate}>
                    <Download className="w-3.5 h-3.5" />
                    Download Template
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Fallback Batch Name (for rows without a batch column)"
                  value={defaultBatchName}
                  onChange={(e) => setDefaultBatchName(e.target.value)}
                  placeholder="e.g. CS-301 Makeup Session"
                />
                <div className="flex items-end text-xs text-slate-500 dark:text-slate-400 pb-2">
                  Every batch referenced in the CSV is automatically created (if new) and linked to this exam session.
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  CSV Data (Editable Before Import)
                </label>
                <Textarea
                  rows={4}
                  className="font-mono text-xs"
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder={SAMPLE_CSV}
                />
              </div>

              {/* Live Client-Side Validation Preview */}
              {parsedPreview.length > 0 && (
                <div className="rounded-xl border border-[#D4E6DF] dark:border-[#26323B] overflow-hidden">
                  <div className="px-3.5 py-2 bg-[#ECF7F2] dark:bg-[#151C21] border-b border-[#D4E6DF] dark:border-[#26323B] flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#192024] dark:text-white">
                      Pre-Import Validation Preview ({parsedPreview.length} rows)
                    </span>
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      <span className="text-[#0E7C5D] dark:text-[#47E2B5] inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {validPreviewCount} ready
                      </span>
                      {invalidPreviewCount > 0 && (
                        <span className="text-red-600 dark:text-red-400 inline-flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5" />
                          {invalidPreviewCount} skipped
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="max-h-40 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-[#182026] text-slate-500 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="px-3 py-1.5">Row</th>
                          <th className="px-3 py-1.5">Name</th>
                          <th className="px-3 py-1.5">Email</th>
                          <th className="px-3 py-1.5">Target Batch</th>
                          <th className="px-3 py-1.5 text-right">Extra Time</th>
                          <th className="px-3 py-1.5 text-right">Validation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {parsedPreview.slice(0, 15).map((r) => (
                          <tr key={r.rowNum} className={r.valid ? '' : 'bg-red-50/60 dark:bg-red-950/20'}>
                            <td className="px-3 py-1.5 font-mono text-slate-500">#{r.rowNum}</td>
                            <td className="px-3 py-1.5 font-medium text-[#192024] dark:text-white">{r.name}</td>
                            <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.email}</td>
                            <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">{r.batch}</td>
                            <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                              {r.extraTimePercent > 0 ? `+${r.extraTimePercent}%` : '—'}
                            </td>
                            <td className="px-3 py-1.5 text-right font-medium">
                              {r.valid ? (
                                <span className="text-[#0E7C5D] dark:text-[#47E2B5]">Valid</span>
                              ) : (
                                <span className="text-red-600 dark:text-red-400">{r.error}</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setTab('roster')}>
                  Back to Roster
                </Button>
                <Button type="submit" disabled={importing || validPreviewCount === 0}>
                  <Upload className="w-4 h-4" />
                  {importing ? 'Importing Roster...' : `Import & Enroll ${validPreviewCount || ''} Student(s)`}
                </Button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </div>
    </Modal>
  );
}
