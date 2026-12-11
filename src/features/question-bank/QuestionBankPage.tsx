import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Download, Upload, Copy, Archive, Eye, Edit3 } from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../../lib/api';
import { useUiStore } from '../../store/uiStore';
import { AppShell } from '../../components/layout/AppShell';
import {
  Button,
  EmptyState,
  Input,
  Modal,
  SafeMarkdown,
  Select,
  SkeletonRows,
  Surface,
  Textarea,
} from '../../components/ui/Primitives';
import { QUESTION_TYPE_LABELS } from '../../shared/constants';
import type { Difficulty, Question, QuestionType } from '../../shared/types';

export function QuestionBankPage() {
  const queryClient = useQueryClient();
  const addToast = useUiStore((s) => s.addToast);

  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [type, setType] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);

  const [previewQ, setPreviewQ] = useState<Question | null>(null);
  const [editingQ, setEditingQ] = useState<Question | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importCsv, setImportCsv] = useState(
    'type,subject,difficulty,marks,negativeMarks,tags,text,options,correctAnswer,explanation\nTRUE_FALSE,Algorithms,EASY,2,0.5,sorting|complexity,"Quicksort has O(n^2) worst-case time complexity.","[]","{""booleanValue"":true}","Worst-case occurs when pivot selection repeatedly yields unbalanced partitions."'
  );

  // Form state for create/edit question
  const [qType, setQType] = useState<QuestionType>('SINGLE_MCQ');
  const [qSubject, setQSubject] = useState('Algorithms');
  const [qDiff, setQDiff] = useState<Difficulty>('MEDIUM');
  const [qMarks, setQMarks] = useState(4);
  const [qNegMarks, setQNegMarks] = useState(1);
  const [qTags, setQTags] = useState('graphs, complexity');
  const [qText, setQText] = useState('');
  const [qExplanation, setQExplanation] = useState('');
  const [qOptionsText, setQOptionsText] = useState('Option A\nOption B\nOption C\nOption D');
  const [qCorrectRaw, setQCorrectRaw] = useState('a');
  const [qTolerance, setQTolerance] = useState(0.05);
  const [qRubric, setQRubric] = useState('');
  const [saving, setSaving] = useState(false);

  const questionsQuery = useQuery({
    queryKey: ['questions', search, subject, difficulty, type, includeArchived],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (subject) qs.set('subject', subject);
      if (difficulty) qs.set('difficulty', difficulty);
      if (type) qs.set('type', type);
      if (includeArchived) qs.set('includeArchived', 'true');
      return apiFetch<{ questions: Question[]; subjects: string[]; tags: string[] }>(`/api/questions?${qs.toString()}`);
    },
  });

  const openCreateModal = () => {
    setEditingQ(null);
    setQType('SINGLE_MCQ');
    setQSubject('Algorithms');
    setQDiff('MEDIUM');
    setQMarks(4);
    setQNegMarks(1);
    setQTags('');
    setQText('');
    setQExplanation('');
    setQOptionsText('O(1)\nO(log n)\nO(n)\nO(n log n)');
    setQCorrectRaw('b');
    setQTolerance(0.05);
    setQRubric('');
    setCreateOpen(true);
  };

  const openEditModal = (q: Question) => {
    setEditingQ(q);
    setQType(q.type);
    setQSubject(q.subject);
    setQDiff(q.difficulty);
    setQMarks(q.marks);
    setQNegMarks(q.negativeMarks);
    setQTags(q.tags.join(', '));
    setQText(q.text);
    setQExplanation(q.explanation);
    setQOptionsText(q.options.map((o) => o.text).join('\n'));
    if (q.type === 'SINGLE_MCQ') setQCorrectRaw(q.correctAnswer.optionId || 'a');
    else if (q.type === 'MULTI_MCQ') setQCorrectRaw((q.correctAnswer.optionIds || []).join(','));
    else if (q.type === 'TRUE_FALSE') setQCorrectRaw(String(q.correctAnswer.booleanValue ?? true));
    else if (q.type === 'NUMERIC') {
      setQCorrectRaw(String(q.correctAnswer.numericValue ?? 0));
      setQTolerance(q.correctAnswer.tolerance ?? 0);
    } else if (q.type === 'SHORT_TEXT') {
      setQCorrectRaw((q.correctAnswer.acceptedTexts || q.correctAnswer.keywords || []).join(', '));
    } else {
      setQRubric(q.correctAnswer.rubric || '');
    }
    setCreateOpen(true);
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const optLines = qOptionsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const options =
        qType === 'SINGLE_MCQ' || qType === 'MULTI_MCQ'
          ? optLines.map((text, idx) => ({ id: String.fromCharCode(97 + idx), text }))
          : [];

      let correctAnswer: Question['correctAnswer'] = {};
      if (qType === 'SINGLE_MCQ') {
        correctAnswer = { optionId: qCorrectRaw.trim().toLowerCase() || 'a' };
      } else if (qType === 'MULTI_MCQ') {
        correctAnswer = {
          optionIds: qCorrectRaw
            .split(',')
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean),
        };
      } else if (qType === 'TRUE_FALSE') {
        correctAnswer = { booleanValue: qCorrectRaw.trim().toLowerCase() === 'true' };
      } else if (qType === 'NUMERIC') {
        correctAnswer = { numericValue: Number(qCorrectRaw), tolerance: Number(qTolerance) || 0 };
      } else if (qType === 'SHORT_TEXT') {
        const items = qCorrectRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        correctAnswer = { acceptedTexts: items, keywords: items, caseSensitive: false };
      } else {
        correctAnswer = { rubric: qRubric.trim() };
      }

      const payload = {
        type: qType,
        subject: qSubject.trim() || 'General',
        difficulty: qDiff,
        marks: Number(qMarks),
        negativeMarks: Number(qNegMarks) || 0,
        tags: qTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        text: qText.trim(),
        explanation: qExplanation.trim(),
        options,
        correctAnswer,
      };

      if (editingQ) {
        await apiFetch(`/api/questions/${editingQ.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        addToast({ title: 'Question updated', variant: 'success' });
      } else {
        await apiFetch('/api/questions', { method: 'POST', body: JSON.stringify(payload) });
        addToast({ title: 'Question added to bank', variant: 'success' });
      }
      setCreateOpen(false);
      queryClient.invalidateQueries({ queryKey: ['questions'] });
    } catch (err) {
      addToast({ title: 'Save failed', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (id: string) => {
    await apiFetch(`/api/questions/${id}/duplicate`, { method: 'POST' });
    addToast({ title: 'Question duplicated', variant: 'success' });
    queryClient.invalidateQueries({ queryKey: ['questions'] });
  };

  const handleArchive = async (id: string) => {
    await apiFetch(`/api/questions/${id}`, { method: 'DELETE' });
    addToast({ title: 'Archive status updated', variant: 'default' });
    queryClient.invalidateQueries({ queryKey: ['questions'] });
  };

  const handleImportCsv = async () => {
    try {
      const res = await apiFetch<{ imported: number }>('/api/questions/import', {
        method: 'POST',
        body: JSON.stringify({ csv: importCsv }),
      });
      addToast({ title: `Imported ${res.imported} question(s)`, variant: 'success' });
      setImportOpen(false);
      queryClient.invalidateQueries({ queryKey: ['questions'] });
    } catch (err) {
      addToast({ title: 'Import failed', description: err instanceof Error ? err.message : undefined, variant: 'danger' });
    }
  };

  const questions = questionsQuery.data?.questions ?? [];

  return (
    <AppShell
      title="Question Bank"
      breadcrumb="Teacher Workspace / Question Bank"
      primaryAction={
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
            <Upload className="w-4 h-4" />
            Import CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadAuthenticatedFile('/api/questions/export', 'examguard-questions.csv')}
          >
            <Download className="w-4 h-4" />
            Export CSV
          </Button>
          <Button size="sm" onClick={openCreateModal}>
            <Plus className="w-4 h-4" />
            New Question
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Search & Filters */}
        <Surface className="p-4 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              aria-label="Search questions"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search question text, subjects, or tags..."
              className="pl-9"
            />
          </div>
          <div className="w-44">
            <Select aria-label="Filter by subject" value={subject} onChange={(e) => setSubject(e.target.value)}>
              <option value="">All Subjects</option>
              {(questionsQuery.data?.subjects ?? []).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
          </div>
          <div className="w-36">
            <Select aria-label="Filter by difficulty" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              <option value="">All Difficulty</option>
              <option value="EASY">Easy</option>
              <option value="MEDIUM">Medium</option>
              <option value="HARD">Hard</option>
            </Select>
          </div>
          <div className="w-44">
            <Select aria-label="Filter by question type" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All Types</option>
              {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </Select>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
              className="rounded border-slate-300"
            />
            Show archived
          </label>
        </Surface>

        {/* Questions List */}
        {questionsQuery.isLoading ? (
          <SkeletonRows count={5} />
        ) : questions.length === 0 ? (
          <EmptyState
            title="No matching questions"
            description="Adjust your filters or add a new question to build your assessment bank."
            action={<Button onClick={openCreateModal}>Create Question</Button>}
          />
        ) : (
          <Surface className="divide-y divide-slate-200 dark:divide-slate-800">
            {questions.map((q) => (
              <div key={q.id} className="p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-[#0E7C5D] dark:text-[#47E2B5]">{QUESTION_TYPE_LABELS[q.type]}</span>
                    <span aria-hidden="true">·</span>
                    <span>{q.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span>{q.difficulty}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      +{q.marks}m{q.negativeMarks > 0 ? ` / -${q.negativeMarks}m` : ''}
                    </span>
                    {q.tags.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{q.tags.join(', ')}</span>
                      </>
                    )}
                    {q.isArchived && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-700 dark:text-amber-400 font-semibold">Archived</span>
                      </>
                    )}
                  </div>
                  <SafeMarkdown text={q.text} className="text-sm text-slate-900 dark:text-slate-100" />
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Button variant="ghost" size="sm" onClick={() => setPreviewQ(q)} aria-label={`Preview question ${q.id}`}>
                    <Eye className="w-3.5 h-3.5" />
                    Preview
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => openEditModal(q)} aria-label={`Edit question ${q.id}`}>
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => handleDuplicate(q.id)} aria-label={`Duplicate question ${q.id}`}>
                    <Copy className="w-3.5 h-3.5" />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => handleArchive(q.id)} aria-label={`Archive question ${q.id}`}>
                    <Archive className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </Surface>
        )}
      </div>

      {/* Student Preview Modal */}
      <Modal
        open={Boolean(previewQ)}
        onClose={() => setPreviewQ(null)}
        title="Student View Preview"
        description="Exact rendering of this question during an active exam (answer key shown below for instructor reference only)."
      >
        {previewQ && (
          <div className="space-y-5">
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 space-y-4">
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                {QUESTION_TYPE_LABELS[previewQ.type]} · +{previewQ.marks} marks
                {previewQ.negativeMarks > 0 ? ` / -${previewQ.negativeMarks} wrong` : ''}
              </div>
              <SafeMarkdown text={previewQ.text} className="text-base text-slate-900 dark:text-white" />
              {previewQ.options.length > 0 && (
                <div className="space-y-2">
                  {previewQ.options.map((opt, idx) => (
                    <div key={opt.id} className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm">
                      <span className="font-mono text-xs text-slate-500 mr-2">{String.fromCharCode(65 + idx)}.</span>
                      {opt.text}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="text-xs space-y-1.5 text-slate-600 dark:text-slate-400">
              <div>
                <strong className="text-slate-900 dark:text-white">Answer Key (hidden during exam): </strong>
                <span className="font-mono">{JSON.stringify(previewQ.correctAnswer)}</span>
              </div>
              {previewQ.explanation && (
                <div>
                  <strong className="text-slate-900 dark:text-white">Post-Result Explanation: </strong>
                  {previewQ.explanation}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Create / Edit Question Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={editingQ ? 'Edit Question' : 'Create Question'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveQuestion} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Question Type</label>
              <Select value={qType} onChange={(e) => setQType(e.target.value as QuestionType)}>
                {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Subject</label>
              <Input required value={qSubject} onChange={(e) => setQSubject(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Difficulty</label>
              <Select value={qDiff} onChange={(e) => setQDiff(e.target.value as Difficulty)}>
                <option value="EASY">Easy</option>
                <option value="MEDIUM">Medium</option>
                <option value="HARD">Hard</option>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Marks</label>
              <Input type="number" step="0.5" min={0.5} required value={qMarks} onChange={(e) => setQMarks(Number(e.target.value))} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Negative Marks</label>
              <Input type="number" step="0.25" min={0} value={qNegMarks} onChange={(e) => setQNegMarks(Number(e.target.value))} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Topic Tags (comma-separated)</label>
              <Input value={qTags} onChange={(e) => setQTags(e.target.value)} placeholder="graphs, trees" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Question Prompt (Markdown supported)</label>
            <Textarea rows={3} required value={qText} onChange={(e) => setQText(e.target.value)} placeholder="Enter question statement..." />
          </div>

          {(qType === 'SINGLE_MCQ' || qType === 'MULTI_MCQ') && (
            <div>
              <label className="block text-xs font-medium mb-1">Options (one per line — automatically assigned a, b, c, d...)</label>
              <Textarea rows={4} value={qOptionsText} onChange={(e) => setQOptionsText(e.target.value)} />
            </div>
          )}

          {qType !== 'ESSAY' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  {qType === 'SINGLE_MCQ'
                    ? 'Correct Option ID (e.g. b)'
                    : qType === 'MULTI_MCQ'
                    ? 'Correct Option IDs (comma-separated, e.g. a,c)'
                    : qType === 'TRUE_FALSE'
                    ? 'Correct Boolean (true or false)'
                    : qType === 'NUMERIC'
                    ? 'Expected Numeric Value'
                    : 'Accepted Answers / Keywords (comma-separated)'}
                </label>
                <Input required value={qCorrectRaw} onChange={(e) => setQCorrectRaw(e.target.value)} />
              </div>
              {qType === 'NUMERIC' && (
                <div>
                  <label className="block text-xs font-medium mb-1">Tolerance (±)</label>
                  <Input type="number" step="any" min={0} value={qTolerance} onChange={(e) => setQTolerance(Number(e.target.value))} />
                </div>
              )}
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium mb-1">Grading Rubric (shown to manual graders)</label>
              <Textarea rows={3} value={qRubric} onChange={(e) => setQRubric(e.target.value)} placeholder="Outline criteria and point allocations..." />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1">Post-Result Explanation</label>
            <Textarea rows={2} value={qExplanation} onChange={(e) => setQExplanation(e.target.value)} placeholder="Shown to students after results are released..." />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Question'}</Button>
          </div>
        </form>
      </Modal>

      {/* Bulk CSV Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Bulk Import Questions (CSV)"
        description="Paste CSV rows matching the ExamGuard export schema."
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <Textarea rows={8} value={importCsv} onChange={(e) => setImportCsv(e.target.value)} className="font-mono text-xs" />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setImportOpen(false)}>Cancel</Button>
            <Button onClick={handleImportCsv}>Import Questions</Button>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
