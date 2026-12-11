import PDFDocument from 'pdfkit';
import type { Response } from 'express';
import { getDb } from '../db/store.ts';

function csvEscape(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildExamResultsCsv(examId: string): string | null {
  const db = getDb();
  const exam = db.exams.find((e) => e.id === examId);
  if (!exam) return null;

  const attempts = db.attempts.filter((a) => a.examId === examId);
  const headers = [
    'Attempt ID',
    'Student Name',
    'Email',
    'Status',
    'Score',
    'Max Score',
    'Percentage',
    'Passed',
    'Risk Score',
    'Violations',
    'Review Status',
    'Started At',
    'Submitted At',
    'Receipt ID',
  ];

  const rows = attempts.map((a) => {
    const user = db.users.find((u) => u.id === a.userId);
    const pct = a.maxScore > 0 && a.score !== null ? Math.round((a.score / a.maxScore) * 10000) / 100 : 0;
    const passed = pct >= exam.passPercent && a.reviewStatus !== 'INVALIDATED';
    return [
      a.id,
      user?.name ?? 'Unknown',
      user?.email ?? '',
      a.status,
      a.score ?? '',
      a.maxScore,
      `${pct}%`,
      passed ? 'YES' : 'NO',
      a.riskScore,
      a.violationCount,
      a.reviewStatus,
      a.startedAt,
      a.submittedAt ?? '',
      a.receiptId ?? '',
    ]
      .map(csvEscape)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export function streamAttemptReportPdf(attemptId: string, res: Response, includeAnswers: boolean): boolean {
  const db = getDb();
  const attempt = db.attempts.find((a) => a.id === attemptId);
  if (!attempt) return false;

  const exam = db.exams.find((e) => e.id === attempt.examId);
  const student = db.users.find((u) => u.id === attempt.userId);
  if (!exam || !student) return false;

  // Compute rank and percentile among completed attempts for this exam
  const completed = db.attempts
    .filter((a) => a.examId === exam.id && a.score !== null)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const rankIdx = completed.findIndex((a) => a.id === attempt.id);
  const rank = rankIdx >= 0 ? rankIdx + 1 : 1;
  const percentile =
    completed.length > 1 ? Math.round(((completed.length - rank) / (completed.length - 1)) * 100) : 100;

  const score = attempt.score ?? 0;
  const pct = attempt.maxScore > 0 ? Math.round((score / attempt.maxScore) * 10000) / 100 : 0;
  const passed = pct >= exam.passPercent && attempt.reviewStatus !== 'INVALIDATED';

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="ExamGuard-Report-${attempt.receiptId || attempt.id}.pdf"`);

  const doc = new PDFDocument({ margin: 50, size: 'A4' });
  doc.pipe(res);

  // Header
  doc.fontSize(20).font('Helvetica-Bold').fillColor('#0F172A').text(db.settings.institutionName);
  doc.fontSize(11).font('Helvetica').fillColor('#475569').text('Official Assessment Report Card');
  doc.moveDown(0.5);
  doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor('#CBD5E1').stroke();
  doc.moveDown(1);

  // Exam & Candidate Metadata
  doc.fontSize(15).font('Helvetica-Bold').fillColor('#0F172A').text(exam.title);
  doc.moveDown(0.4);
  doc.fontSize(10).font('Helvetica').fillColor('#334155');
  doc.text(`Candidate: ${student.name} (${student.email})`);
  doc.text(`Receipt ID: ${attempt.receiptId || attempt.id}   |   Attempt #${attempt.attemptNo}   |   Status: ${attempt.status}`);
  doc.text(`Submitted: ${attempt.submittedAt ? new Date(attempt.submittedAt).toUTCString() : 'In Progress'}`);
  doc.text(`Integrity Review: ${attempt.reviewStatus} (Risk Score: ${attempt.riskScore}/100)`);
  doc.moveDown(1);

  // Summary Box
  const boxY = doc.y;
  doc.rect(50, boxY, 495, 64).fillAndStroke('#F8FAFC', '#CBD5E1');
  doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(13);
  doc.text(`Score: ${score} / ${attempt.maxScore} (${pct}%)`, 65, boxY + 14);
  doc.text(`Outcome: ${passed ? 'PASS' : 'FAIL'}`, 340, boxY + 14);
  doc.font('Helvetica').fontSize(10).fillColor('#475569');
  doc.text(`Rank: #${rank} of ${Math.max(1, completed.length)}   |   Percentile: ${percentile}th   |   Pass Threshold: ${exam.passPercent}%`, 65, boxY + 38);
  doc.y = boxY + 80;

  // Section Breakdown
  doc.fontSize(12).font('Helvetica-Bold').fillColor('#0F172A').text('Section-Wise Breakdown');
  doc.moveDown(0.4);
  for (const sec of attempt.paperJson.sections) {
    const secQs = attempt.paperJson.questions.filter((q) => q.sectionId === sec.sectionId);
    const secMax = secQs.reduce((s, q) => s + q.marks, 0);
    const secEarned = secQs.reduce((s, q) => {
      const ans = db.answers.find((a) => a.attemptId === attempt.id && a.questionId === q.questionId);
      return s + (ans?.awardedMarks ?? 0);
    }, 0);
    doc.fontSize(10).font('Helvetica').fillColor('#1E293B').text(`• ${sec.title}: ${Math.round(secEarned * 100) / 100} / ${secMax} marks (${secQs.length} questions)`);
  }
  doc.moveDown(1);

  // Question-by-question review if allowed by policy
  if (includeAnswers) {
    doc.fontSize(12).font('Helvetica-Bold').fillColor('#0F172A').text('Question-by-Question Evaluation');
    doc.moveDown(0.5);
    const qById = new Map(db.questions.map((q) => [q.id, q]));

    for (const fq of attempt.paperJson.questions) {
      if (doc.y > 720) doc.addPage();
      const canonical = qById.get(fq.questionId);
      const ans = db.answers.find((a) => a.attemptId === attempt.id && a.questionId === fq.questionId);
      doc.fontSize(10).font('Helvetica-Bold').fillColor('#0F172A').text(`Q${fq.questionNo}. (${ans?.awardedMarks ?? 'Pending'} / ${fq.marks} marks) ${fq.text}`);
      doc.fontSize(9).font('Helvetica').fillColor('#475569');
      if (ans?.feedback) doc.text(`Feedback: ${ans.feedback}`);
      if (exam.showExplanationsAfterResult && canonical?.explanation) {
        doc.text(`Explanation: ${canonical.explanation}`);
      }
      doc.moveDown(0.45);
    }
  }

  doc.moveDown(1);
  doc.fontSize(8).fillColor('#64748B').text(`Generated by ExamGuard on ${new Date().toUTCString()}. Automated signals are subject to institutional human review.`, { align: 'center' });
  doc.end();
  return true;
}

export interface PerformanceGraphImages {
  histogram: string;
  leaderboard: string;
  radar: string;
  scatter: string;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_PNG_BYTES = 2_500_000;

export function decodeValidatedPngDataUrl(dataUrl: string): Buffer | null {
  const prefix = 'data:image/png;base64,';
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) return null;
  const b64 = dataUrl.slice(prefix.length);
  if (!b64 || b64.length > Math.ceil((MAX_PNG_BYTES * 4) / 3) + 16) return null;
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 24 || buf.length > MAX_PNG_BYTES) return null;
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) return null;
  return buf;
}

export function streamPerformanceGraphsPdf(
  dataset: import('./analytics.ts').PerformanceReportDataset,
  images: PerformanceGraphImages,
  res: Response
): boolean {
  const img1 = decodeValidatedPngDataUrl(images.histogram);
  const img2 = decodeValidatedPngDataUrl(images.leaderboard);
  const img3 = decodeValidatedPngDataUrl(images.radar);
  const img4 = decodeValidatedPngDataUrl(images.scatter);
  if (!img1 || !img2 || !img3 || !img4) return false;

  const safeSlug = dataset.exam.id.replace(/[^a-zA-Z0-9-_]/g, '');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="ExamGuard-Student-Performance-${safeSlug}.pdf"`);

  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 36, bottom: 16, left: 36, right: 36 },
    autoFirstPage: true,
  });
  doc.pipe(res);

  const pageW = doc.page.width; // 595.28
  const contentW = pageW - 72; // 523.28

  const drawHeaderBanner = (subtitle: string, compact = false) => {
    const bannerH = compact ? 48 : 84;
    doc.save();
    doc.rect(0, 0, pageW, bannerH).fill('#192024');
    doc.rect(0, bannerH, pageW, 4).fill('#47E2B5');
    if (!compact) {
      doc.fillColor('#47E2B5').font('Helvetica-Bold').fontSize(9).text(dataset.institutionName.toUpperCase(), 36, 16, { lineBreak: false });
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(17).text('Student Performance Visual Report', 36, 30, { lineBreak: false });
      doc.fillColor('#B6D2CA').font('Helvetica').fontSize(9.5).text(
        `${dataset.exam.title}  •  ${dataset.exam.subject}  •  Pass Threshold ${dataset.exam.passPercent}%`,
        36,
        54,
        { width: contentW - 10, ellipsis: true, lineBreak: false }
      );
      doc.fillColor('#8FB0A8').font('Helvetica').fontSize(8).text(
        `Generated ${new Date(dataset.generatedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}`,
        pageW - 170,
        20,
        { width: 134, align: 'right', lineBreak: false }
      );
    } else {
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(11).text(`Student Performance Report — ${dataset.exam.title}`, 36, 18, {
        width: contentW - 86,
        ellipsis: true,
        lineBreak: false,
      });
      doc.fillColor('#47E2B5').font('Helvetica-Bold').fontSize(8.5).text(subtitle, pageW - 116, 19, {
        width: 80,
        align: 'right',
        lineBreak: false,
      });
    }
    doc.restore();
  };

  const drawChartCard = (
    x: number,
    y: number,
    w: number,
    h: number,
    badge: string,
    title: string,
    caption: string,
    pngBuf: Buffer
  ) => {
    doc.save();
    doc.roundedRect(x, y, w, h, 8).fillAndStroke('#FFFFFF', '#D4E6DF');
    doc.fillColor('#0E7C5D').font('Helvetica-Bold').fontSize(8).text(badge.toUpperCase(), x + 14, y + 11);
    doc.fillColor('#192024').font('Helvetica-Bold').fontSize(11.5).text(title, x + 14, y + 22);
    doc.fillColor('#64748B').font('Helvetica').fontSize(8).text(caption, x + 14, y + 36, { width: w - 28 });

    const imgTop = y + 50;
    const imgMaxH = h - 58;
    const imgMaxW = w - 20;
    doc.image(pngBuf, x + 10, imgTop, {
      fit: [imgMaxW, imgMaxH],
      align: 'center',
      valign: 'center',
    });
    doc.restore();
  };

  // ==================== PAGE 1 ====================
  drawHeaderBanner('Page 1 of 2', false);

  // KPI Strip (5 boxes)
  const kpiY = 100;
  const kpiGap = 8;
  const kpiW = (contentW - kpiGap * 4) / 5;
  const kpis = [
    { label: 'EVALUATED', value: String(dataset.summary.totalStudents), sub: 'Candidates' },
    { label: 'MEAN SCORE', value: `${dataset.summary.meanPercent}%`, sub: `Median ${dataset.summary.medianPercent}%` },
    { label: 'PASS RATE', value: `${dataset.summary.passRate}%`, sub: `Pass >= ${dataset.exam.passPercent}%` },
    { label: 'SCORE RANGE', value: `${dataset.summary.lowestPercent}-${dataset.summary.highestPercent}%`, sub: 'Min to Max' },
    { label: 'AVG TIME', value: `${dataset.summary.avgTimeMinutes}m`, sub: `Limit ${dataset.exam.durationMinutes}m` },
  ];
  kpis.forEach((k, idx) => {
    const x = 36 + idx * (kpiW + kpiGap);
    doc.save();
    doc.roundedRect(x, kpiY, kpiW, 54, 6).fillAndStroke('#F3FAF7', '#D4E6DF');
    doc.fillColor('#0E7C5D').font('Helvetica-Bold').fontSize(7).text(k.label, x + 8, kpiY + 8);
    doc.fillColor('#192024').font('Helvetica-Bold').fontSize(13).text(k.value, x + 8, kpiY + 20);
    doc.fillColor('#64748B').font('Helvetica').fontSize(7.5).text(k.sub, x + 8, kpiY + 38);
    doc.restore();
  });

  // Graph 1: Score Distribution Histogram
  drawChartCard(
    36,
    166,
    contentW,
    305,
    'Graph 1 of 4  •  Vertical Bar Histogram',
    'Score Distribution Across Cohort',
    'Frequency of candidate percentages across 10% score intervals with class mean and pass threshold benchmarks.',
    img1
  );

  // Graph 2: Individual Student Performance Ranking
  drawChartCard(
    36,
    483,
    contentW,
    315,
    'Graph 2 of 4  •  Horizontal Ranked Bar Chart',
    'Student-by-Student Performance Ranking',
    'Individual candidate percentage scores ranked highest to lowest against the cohort mean benchmark.',
    img2
  );

  doc.fillColor('#64748B').font('Helvetica').fontSize(7.5).text(
    `${dataset.institutionName}  •  ExamGuard Visual Analytics Report  •  Page 1 of 2`,
    36,
    808,
    { width: contentW, align: 'center', lineBreak: false }
  );

  // ==================== PAGE 2 ====================
  doc.addPage({ size: 'A4', margins: { top: 36, bottom: 16, left: 36, right: 36 } });
  drawHeaderBanner('Page 2 of 2', true);

  // Graph 3: Topic & Section Mastery Radar
  drawChartCard(
    36,
    66,
    contentW,
    278,
    'Graph 3 of 4  •  Multi-Axis Competency Radar',
    'Topic & Section Mastery Profile',
    'Average cohort accuracy across syllabus competencies and examination sections.',
    img3
  );

  // Graph 4: Time vs Score & Risk Scatter Plot
  drawChartCard(
    36,
    356,
    contentW,
    278,
    'Graph 4 of 4  •  2D Performance & Integrity Scatter Plot',
    'Completion Time vs. Score Colored by Proctoring Risk',
    'Correlates time invested (minutes) with score percentage while highlighting Low, Medium, and High proctoring risk tiers.',
    img4
  );

  // Compact Student Performance Table at Bottom of Page 2
  const tableTop = 646;
  doc.fillColor('#192024').font('Helvetica-Bold').fontSize(10).text('Candidate Performance Summary (Top 6)', 36, tableTop);

  const cols = [
    { label: '#', x: 36, w: 26 },
    { label: 'Student', x: 62, w: 155 },
    { label: 'Score', x: 217, w: 72 },
    { label: 'Percent', x: 289, w: 58 },
    { label: 'Time', x: 347, w: 52 },
    { label: 'Risk Tier', x: 399, w: 74 },
    { label: 'Outcome', x: 473, w: 86 },
  ];

  const headerY = tableTop + 16;
  doc.rect(36, headerY, contentW, 18).fill('#192024');
  cols.forEach((c) => {
    doc.fillColor('#47E2B5').font('Helvetica-Bold').fontSize(7.5).text(c.label, c.x + 4, headerY + 5, { width: c.w - 6 });
  });

  const rowsToShow = dataset.studentLeaderboard.slice(0, 6);
  rowsToShow.forEach((row, idx) => {
    const ry = headerY + 18 + idx * 18;
    if (idx % 2 === 1) {
      doc.rect(36, ry, contentW, 18).fill('#F3FAF7');
    }
    doc.fillColor('#192024').font('Helvetica').fontSize(8);
    doc.text(String(idx + 1), cols[0].x + 4, ry + 5, { width: cols[0].w - 6 });
    doc.font('Helvetica-Bold').text(row.studentName, cols[1].x + 4, ry + 5, { width: cols[1].w - 6, ellipsis: true });
    doc.font('Helvetica').text(`${row.score} / ${row.maxScore}`, cols[2].x + 4, ry + 5, { width: cols[2].w - 6 });
    doc.text(`${row.percent}%`, cols[3].x + 4, ry + 5, { width: cols[3].w - 6 });
    doc.text(`${row.timeMinutes}m`, cols[4].x + 4, ry + 5, { width: cols[4].w - 6 });
    doc.fillColor(row.riskTier === 'HIGH' ? '#DC2626' : row.riskTier === 'MEDIUM' ? '#D97706' : '#0E7C5D')
      .font('Helvetica-Bold')
      .text(`${row.riskTier} (${row.riskScore})`, cols[5].x + 4, ry + 5, { width: cols[5].w - 6 });
    doc.fillColor(row.passed ? '#0E7C5D' : '#DC2626')
      .text(row.passed ? 'PASS' : 'BELOW PASS', cols[6].x + 4, ry + 5, { width: cols[6].w - 6 });
  });

  doc.fillColor('#64748B').font('Helvetica').fontSize(7.5).text(
    `${dataset.institutionName}  •  ExamGuard Visual Analytics Report  •  Page 2 of 2`,
    36,
    808,
    { width: contentW, align: 'center', lineBreak: false }
  );

  doc.end();
  return true;
}

