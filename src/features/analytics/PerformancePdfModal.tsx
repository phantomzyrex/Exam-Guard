import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileText, Image as ImageIcon, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { Button, Modal, Select, SkeletonRows } from '../../components/ui/Primitives';
import { StaggerContainer, StaggerItem } from '../../components/ui/MotionPrimitives';
import {
  renderAllFourPerformanceGraphs,
  type PerformanceDatasetClient,
  type RenderedFourGraphs,
} from './performanceCharts';

interface ExamOption {
  id: string;
  title: string;
}

const GRAPH_CARDS: Array<{
  key: keyof RenderedFourGraphs;
  badge: string;
  title: string;
  subtitle: string;
  filename: string;
}> = [
  {
    key: 'histogram',
    badge: 'Graph 1 • Vertical Histogram',
    title: 'Score Distribution Across Cohort',
    subtitle: '10% score intervals with pass threshold & class mean lines',
    filename: 'graph-1-score-histogram.png',
  },
  {
    key: 'leaderboard',
    badge: 'Graph 2 • Horizontal Ranked Bar',
    title: 'Student-by-Student Ranking',
    subtitle: 'Individual candidate percentages compared against the class mean',
    filename: 'graph-2-student-ranking.png',
  },
  {
    key: 'radar',
    badge: 'Graph 3 • Multi-Axis Radar',
    title: 'Topic & Section Mastery Profile',
    subtitle: 'Cohort accuracy polygon across syllabus competencies',
    filename: 'graph-3-topic-mastery-radar.png',
  },
  {
    key: 'scatter',
    badge: 'Graph 4 • 2D Risk Scatter Plot',
    title: 'Completion Time vs. Score & Risk',
    subtitle: 'Correlates duration & score colored by proctoring risk tier',
    filename: 'graph-4-time-vs-score-scatter.png',
  },
];

export function PerformancePdfModal({
  open,
  onClose,
  initialExamId,
  exams,
}: {
  open: boolean;
  onClose: () => void;
  initialExamId: string;
  exams: ExamOption[];
}) {
  const addToast = useUiStore((s) => s.addToast);
  const [scopeId, setScopeId] = useState(initialExamId || 'exam-os-final');
  const [graphs, setGraphs] = useState<RenderedFourGraphs | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  useEffect(() => {
    if (open && initialExamId) {
      setScopeId(initialExamId);
    }
  }, [initialExamId, open]);

  const datasetQuery = useQuery({
    queryKey: ['performance-report-dataset', scopeId],
    queryFn: () => apiFetch<PerformanceDatasetClient>(`/api/exams/${scopeId}/performance-dataset`),
    enabled: open && Boolean(scopeId),
  });

  useEffect(() => {
    if (!open || !datasetQuery.data) return;
    setGraphs(renderAllFourPerformanceGraphs(datasetQuery.data));
  }, [datasetQuery.data, open]);

  const handleDownloadSinglePng = (dataUrl: string, filename: string) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${scopeId}-${filename}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleDownloadPdf = async () => {
    if (!graphs || !datasetQuery.data) return;
    setDownloadingPdf(true);
    try {
      const token = useAuthStore.getState().accessToken;
      const res = await fetch(`/api/exams/${encodeURIComponent(scopeId)}/performance-report.pdf`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ExamGuard',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
        body: JSON.stringify({ graphs }),
      });

      if (!res.ok) {
        const text = await res.text();
        let message = 'Could not generate performance PDF.';
        try {
          const parsed = JSON.parse(text);
          if (parsed?.error?.message) message = parsed.error.message;
        } catch {
          // ignore
        }
        throw new Error(message);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ExamGuard-Student-Performance-${scopeId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      addToast({
        title: '4-Graph Student Performance PDF downloaded',
        description: '2-page A4 visual report with all 4 embedded PNG graphs saved.',
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: 'PDF generation failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'danger',
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const ds = datasetQuery.data;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Student Performance PDF — 4 Visual Graph Images"
      description="Preview all 4 high-resolution performance graphs, save individual PNG images, or export the compiled 2-page A4 PDF report."
      maxWidth="max-w-5xl"
    >
      <div className="space-y-5">
        {/* Top Scope & Download Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F3FAF7] dark:bg-[#151C21] border border-[#D4E6DF] dark:border-[#26323B]">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
            <div className="w-72">
              <Select
                aria-label="Select examination scope for performance PDF"
                value={scopeId}
                onChange={(e) => setScopeId(e.target.value)}
              >
                <option value="ALL">All Examinations (Overall Cohort)</option>
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title}
                  </option>
                ))}
              </Select>
            </div>
            {ds && (
              <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                <strong>{ds.summary.totalStudents}</strong> students · Mean{' '}
                <strong className="text-[#0E7C5D] dark:text-[#47E2B5]">{ds.summary.meanPercent}%</strong> · Pass{' '}
                <strong>{ds.summary.passRate}%</strong>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="outline"
              onClick={() => ds && setGraphs(renderAllFourPerformanceGraphs(ds))}
              disabled={!ds}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Images
            </Button>
            <Button size="sm" onClick={handleDownloadPdf} disabled={!graphs || downloadingPdf}>
              <FileText className="w-4 h-4" />
              {downloadingPdf ? 'Compiling PDF...' : 'Download 4-Graph PDF'}
            </Button>
          </div>
        </div>

        {/* 4 Rendered Graph Image Previews */}
        {datasetQuery.isLoading || !graphs ? (
          <SkeletonRows count={4} />
        ) : (
          <StaggerContainer className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {GRAPH_CARDS.map((card) => {
              const imgUrl = graphs[card.key];
              return (
                <StaggerItem key={card.key}>
                  <div className="rounded-xl border border-[#D4E6DF] dark:border-[#26323B] bg-white dark:bg-[#151C21] overflow-hidden flex flex-col h-full">
                    <div className="px-4 py-3 border-b border-[#E4F0EB] dark:border-[#243039] flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-[#0E7C5D] dark:text-[#47E2B5]">
                          {card.badge}
                        </div>
                        <div className="text-sm font-bold text-[#192024] dark:text-white truncate">
                          {card.title}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {card.subtitle}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownloadSinglePng(imgUrl, card.filename)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#192024] dark:text-[#ECF7F3] bg-[#ECF7F2] hover:bg-[#D8F2E7] dark:bg-[#232D35] dark:hover:bg-[#2C3942] transition-colors cursor-pointer shrink-0"
                        title={`Download ${card.title} as PNG image`}
                      >
                        <ImageIcon className="w-3 h-3 text-[#0E7C5D] dark:text-[#47E2B5]" />
                        PNG
                      </button>
                    </div>
                    <div className="p-2.5 bg-white flex-1 flex items-center justify-center">
                      <img
                        src={imgUrl}
                        alt={card.title}
                        className="w-full h-auto rounded-lg border border-slate-100"
                      />
                    </div>
                  </div>
                </StaggerItem>
              );
            })}
          </StaggerContainer>
        )}

        {/* Footer Info */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#D4E6DF] dark:border-[#26323B] text-xs text-slate-500 dark:text-slate-400">
          <span>
            Each chart is rendered at 1120×520 px PNG resolution and embedded into a formatted 2-page A4 institutional PDF with candidate rankings.
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button size="sm" onClick={handleDownloadPdf} disabled={!graphs || downloadingPdf}>
              <Download className="w-3.5 h-3.5" />
              {downloadingPdf ? 'Generating PDF...' : 'Download PDF Report'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
