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
