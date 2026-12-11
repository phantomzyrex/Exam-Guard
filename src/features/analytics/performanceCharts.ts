/**
 * High-DPI HTML5 Canvas renderer producing 4 distinct PNG graph images
 * for the ExamGuard Student Performance Visual PDF Report:
 *  1. Score Distribution Histogram (Vertical Bar Chart with Pass & Mean lines)
 *  2. Student-by-Student Performance Ranking (Horizontal Ranked Bar Chart)
 *  3. Topic & Section Mastery Profile (Multi-Axis Competency Radar Chart)
 *  4. Completion Time vs. Score & Proctoring Risk (2D Scatter Plot)
 */

export interface PerformanceDatasetClient {
  institutionName: string;
  generatedAt: string;
  exam: {
    id: string;
    title: string;
    subject: string;
    passPercent: number;
    durationMinutes: number;
  };
  summary: {
    totalStudents: number;
    completedCount: number;
    meanPercent: number;
    medianPercent: number;
    passRate: number;
    highestPercent: number;
    lowestPercent: number;
    avgTimeMinutes: number;
  };
  histogram: Array<{ range: string; count: number }>;
  studentLeaderboard: Array<{
    studentName: string;
    studentEmail: string;
    score: number;
    maxScore: number;
    percent: number;
    passed: boolean;
    timeMinutes: number;
    riskScore: number;
    riskTier: 'LOW' | 'MEDIUM' | 'HIGH';
    violationCount: number;
    status: string;
  }>;
  topicMastery: Array<{
    label: string;
    avgPercent: number;
    questionCount: number;
  }>;
  scatterPoints: Array<{
    studentName: string;
    initials: string;
    timeMinutes: number;
    percent: number;
    riskScore: number;
    riskTier: 'LOW' | 'MEDIUM' | 'HIGH';
  }>;
}

export interface RenderedFourGraphs {
  histogram: string;
  leaderboard: string;
  radar: string;
  scatter: string;
}

const W = 1120;
const H = 520;
const FONT_SANS = '"DM Sans", system-ui, -apple-system, sans-serif';
const FONT_MONO = '"JetBrains Mono", ui-monospace, monospace';

function createHiResCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);
  return { canvas, ctx };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

/**
 * Graph 1: Score Distribution Histogram (Vertical Bar Chart)
 */
export function renderHistogramGraph(data: PerformanceDatasetClient): string {
  const { canvas, ctx } = createHiResCanvas();
  const padL = 78;
  const padR = 40;
  const padT = 56;
  const padB = 74;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const buckets = data.histogram.length > 0 ? data.histogram : [{ range: '0-100%', count: 0 }];
  const maxCount = Math.max(3, ...buckets.map((b) => b.count));
  const yTicks = Math.min(6, maxCount);

  // Grid lines & Y axis
  ctx.strokeStyle = '#E4F0EB';
  ctx.lineWidth = 1.25;
  ctx.font = `600 16px ${FONT_MONO}`;
  ctx.fillStyle = '#64748B';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let i = 0; i <= yTicks; i++) {
    const val = Math.round((maxCount / yTicks) * i);
    const y = padT + plotH - (val / maxCount) * plotH;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillText(String(val), padL - 14, y);
  }

  // Y Axis label
  ctx.save();
  ctx.translate(24, padT + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.font = `600 15px ${FONT_SANS}`;
  ctx.fillStyle = '#475569';
  ctx.textAlign = 'center';
  ctx.fillText('Number of Students', 0, 0);
  ctx.restore();

  // Pass Threshold dashed vertical marker (drawn behind bars for clarity)
  const passThreshold = data.exam.passPercent;
  const passX = padL + (Math.min(100, Math.max(0, passThreshold)) / 100) * plotW;
  ctx.save();
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle = '#DC2626';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(passX, padT - 6);
  ctx.lineTo(passX, padT + plotH);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#DC2626';
  ctx.font = `700 14px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`Pass (${passThreshold}%)`, Math.max(padL + 50, Math.min(W - padR - 50, passX)), padT - 12);

  // Mean Score dashed vertical marker (drawn behind bars for clarity)
  const meanX = padL + (Math.min(100, Math.max(0, data.summary.meanPercent)) / 100) * plotW;
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = '#192024';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(meanX, padT + 14);
  ctx.lineTo(meanX, padT + plotH);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#192024';
  ctx.font = `700 14px ${FONT_SANS}`;
  ctx.textAlign = meanX > W - 180 ? 'right' : 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(`Class Mean: ${data.summary.meanPercent}%`, meanX + (meanX > W - 180 ? -8 : 8), padT + 10);

  // Bars
  const slotW = plotW / buckets.length;
  const barW = Math.max(24, slotW * 0.64);

  buckets.forEach((b, idx) => {
    const barH = (b.count / maxCount) * plotH;
    const x = padL + idx * slotW + (slotW - barW) / 2;
    const y = padT + plotH - barH;
    const bucketMin = idx * 10;

    if (b.count > 0) {
      ctx.fillStyle = bucketMin >= passThreshold ? '#0E7C5D' : '#F59E0B';
      drawRoundedRect(ctx, x, y, barW, Math.max(6, barH), 8);
      ctx.fill();

      // Subtle mint top highlight for passing bars
      if (bucketMin >= passThreshold && barH > 14) {
        ctx.fillStyle = '#47E2B5';
        drawRoundedRect(ctx, x, y, barW, 8, 6);
        ctx.fill();
      }

      // Crisp white backing behind count label so dashed lines never obscure numbers
      const labelTxt = String(b.count);
      ctx.font = `700 17px ${FONT_MONO}`;
      const tw = ctx.measureText(labelTxt).width;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x + barW / 2 - tw / 2 - 5, y - 28, tw + 10, 22);
      ctx.fillStyle = '#192024';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(labelTxt, x + barW / 2, y - 8);
    }

    // X tick label
    ctx.font = `600 14px ${FONT_MONO}`;
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(b.range.replace('%', ''), x + barW / 2, padT + plotH + 12);
  });

  // Baseline axis
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padL, padT + plotH);
  ctx.lineTo(padL + plotW, padT + plotH);
  ctx.stroke();

  // X Axis Title & Legend
  ctx.font = `600 15px ${FONT_SANS}`;
  ctx.fillStyle = '#475569';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('Score Percentage Interval (%)', padL + plotW / 2, H - 14);

  // Top-right legend
  const legY = 20;
  ctx.fillStyle = '#0E7C5D';
  ctx.fillRect(W - 320, legY - 7, 14, 14);
  ctx.fillStyle = '#334155';
  ctx.font = `600 14px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Passing Cohort', W - 298, legY);

  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(W - 170, legY - 7, 14, 14);
  ctx.fillStyle = '#334155';
  ctx.fillText('Below Pass', W - 148, legY);

  return canvas.toDataURL('image/png');
}

/**
 * Graph 2: Student-by-Student Performance Leaderboard (Horizontal Ranked Bar Chart)
 */
export function renderLeaderboardGraph(data: PerformanceDatasetClient): string {
  const { canvas, ctx } = createHiResCanvas();
  const rows = data.studentLeaderboard.slice(0, 9);

  if (rows.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = `600 20px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('No student attempts recorded yet for this examination.', W / 2, H / 2);
    return canvas.toDataURL('image/png');
  }

  const padL = 215;
  const padR = 205;
  const padT = 52;
  const padB = 56;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  // Vertical gridlines (0, 25, 50, 75, 100%)
  ctx.strokeStyle = '#E4F0EB';
  ctx.lineWidth = 1.25;
  ctx.font = `600 14px ${FONT_MONO}`;
  ctx.fillStyle = '#64748B';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  for (let pct = 0; pct <= 100; pct += 20) {
    const x = padL + (pct / 100) * plotW;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    ctx.fillText(`${pct}%`, x, padT + plotH + 12);
  }

  // Horizontal Bars
  const slotH = plotH / rows.length;
  const barH = Math.min(34, slotH * 0.62);

  rows.forEach((row, idx) => {
    const cy = padT + idx * slotH + slotH / 2;
    const y = cy - barH / 2;
    const barW = Math.max(4, (Math.min(100, Math.max(0, row.percent)) / 100) * plotW);

    // Track background
    ctx.fillStyle = '#F3FAF7';
    drawRoundedRect(ctx, padL, y, plotW, barH, 6);
    ctx.fill();

    // Filled score bar
    const grad = ctx.createLinearGradient(padL, y, padL + barW, y);
    if (row.passed) {
      grad.addColorStop(0, '#192024');
      grad.addColorStop(0.55, '#0E7C5D');
      grad.addColorStop(1, '#36D1A5');
    } else {
      grad.addColorStop(0, '#9F1239');
      grad.addColorStop(1, '#F43F5E');
    }
    ctx.fillStyle = grad;
    drawRoundedRect(ctx, padL, y, barW, barH, 6);
    ctx.fill();

    // Rank + Student Name on left
    ctx.font = `700 15px ${FONT_SANS}`;
    ctx.fillStyle = '#192024';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`#${idx + 1}  ${truncateText(row.studentName, 20)}`, padL - 16, cy);

    // Value label on right
    ctx.font = `700 15px ${FONT_MONO}`;
    ctx.fillStyle = row.passed ? '#0E7C5D' : '#BE123C';
    ctx.textAlign = 'left';
    ctx.fillText(`${row.percent}% (${row.score}/${row.maxScore})`, padL + plotW + 12, cy);
  });

  // Class Mean vertical line
  const meanX = padL + (Math.min(100, Math.max(0, data.summary.meanPercent)) / 100) * plotW;
  ctx.save();
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = '#192024';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(meanX, padT - 10);
  ctx.lineTo(meanX, padT + plotH);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#192024';
  ctx.font = `700 14px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`Mean ${data.summary.meanPercent}%`, meanX, padT - 14);

  // Legend top-left
  ctx.fillStyle = '#0E7C5D';
  ctx.fillRect(28, 16, 14, 14);
  ctx.fillStyle = '#334155';
  ctx.font = `600 14px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Passed', 50, 23);

  ctx.fillStyle = '#E11D48';
  ctx.fillRect(126, 16, 14, 14);
  ctx.fillStyle = '#334155';
  ctx.fillText('Below Pass', 148, 23);

  return canvas.toDataURL('image/png');
}

/**
 * Graph 3: Topic & Section Mastery Profile (Multi-Axis Competency Radar Chart + Side Breakdown)
 */
export function renderMasteryRadarGraph(data: PerformanceDatasetClient): string {
  const { canvas, ctx } = createHiResCanvas();

  let axes = data.topicMastery.slice(0, 6);
  if (axes.length < 3) {
    // Pad with overall benchmarks so the radar polygon always renders cleanly
    const defaults = [
      { label: 'Overall Mean', avgPercent: data.summary.meanPercent, questionCount: 1 },
      { label: 'Pass Attainment', avgPercent: data.summary.passRate, questionCount: 1 },
      { label: 'Top Score', avgPercent: data.summary.highestPercent, questionCount: 1 },
    ];
    axes = [...axes, ...defaults].slice(0, Math.max(3, axes.length));
  }

  const cx = 345;
  const cy = 268;
  const radius = 178;
  const count = axes.length;
  const startAngle = -Math.PI / 2;

  const pointAt = (idx: number, pct: number) => {
    const angle = startAngle + (idx / count) * Math.PI * 2;
    const r = (Math.min(100, Math.max(0, pct)) / 100) * radius;
    return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r, angle };
  };

  // Concentric polygon rings (20%, 40%, 60%, 80%, 100%)
  for (let level = 20; level <= 100; level += 20) {
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const p = pointAt(i, level);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.fillStyle = level === 100 ? '#F6FCF9' : 'transparent';
    if (level === 100) ctx.fill();
    ctx.strokeStyle = level === 100 ? '#B7D8CC' : '#DCECE5';
    ctx.lineWidth = level === 100 ? 1.8 : 1.2;
    ctx.stroke();

    // Scale label along top spoke
    ctx.font = `600 12px ${FONT_MONO}`;
    ctx.fillStyle = '#64748B';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${level}%`, cx + 6, cy - (level / 100) * radius + 2);
  }

  // Radial spokes + Axis labels
  axes.forEach((axis, i) => {
    const outer = pointAt(i, 100);
    ctx.strokeStyle = '#CFE3DA';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(outer.x, outer.y);
    ctx.stroke();

    const labelPt = pointAt(i, 118);
    ctx.font = `700 15px ${FONT_SANS}`;
    ctx.fillStyle = '#192024';
    const cos = Math.cos(outer.angle);
    ctx.textAlign = Math.abs(cos) < 0.2 ? 'center' : cos > 0 ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(truncateText(axis.label, 18), labelPt.x, labelPt.y);
  });

  // Pass threshold inner dashed ring
  ctx.save();
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const p = pointAt(i, data.exam.passPercent);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.strokeStyle = '#DC2626';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();

  // Mastery filled polygon
  ctx.beginPath();
  axes.forEach((axis, i) => {
    const p = pointAt(i, axis.avgPercent);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.fillStyle = 'rgba(71, 226, 181, 0.34)';
  ctx.fill();
  ctx.strokeStyle = '#0E7C5D';
  ctx.lineWidth = 3.2;
  ctx.stroke();

  // Vertex markers
  axes.forEach((axis, i) => {
    const p = pointAt(i, axis.avgPercent);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#192024';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
  });

  // Right-Hand Competency Breakdown Panel
  const panelX = 688;
  const panelY = 48;
  const panelW = 396;
  const panelH = H - 96;

  ctx.fillStyle = '#F6FCF9';
  drawRoundedRect(ctx, panelX, panelY, panelW, panelH, 14);
  ctx.fill();
  ctx.strokeStyle = '#D4E6DF';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#0E7C5D';
  ctx.font = `700 13px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('COMPETENCY ACCURACY BREAKDOWN', panelX + 24, panelY + 22);

  const rowGap = Math.min(60, (panelH - 96) / Math.max(1, axes.length));
  axes.forEach((axis, idx) => {
    const ry = panelY + 58 + idx * rowGap;
    ctx.fillStyle = '#192024';
    ctx.font = `700 15px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.fillText(truncateText(axis.label, 24), panelX + 24, ry);

    ctx.fillStyle = axis.avgPercent >= data.exam.passPercent ? '#0E7C5D' : '#D97706';
    ctx.font = `700 15px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${axis.avgPercent}%`, panelX + panelW - 24, ry);

    const barX = panelX + 24;
    const barY = ry + 24;
    const barMaxW = panelW - 48;
    ctx.fillStyle = '#DCECE5';
    drawRoundedRect(ctx, barX, barY, barMaxW, 10, 5);
    ctx.fill();

    ctx.fillStyle = axis.avgPercent >= data.exam.passPercent ? '#22C799' : '#F59E0B';
    drawRoundedRect(ctx, barX, barY, Math.max(8, (axis.avgPercent / 100) * barMaxW), 10, 5);
    ctx.fill();
  });

  // Bottom footnote inside side panel
  ctx.fillStyle = '#64748B';
  ctx.font = `600 13px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.fillText(`Dashed red polygon = ${data.exam.passPercent}% pass target`, panelX + 24, panelY + panelH - 30);

  return canvas.toDataURL('image/png');
}

/**
 * Graph 4: Completion Time vs. Score Colored by Proctoring Risk Tier (2D Scatter Plot)
 */
export function renderTimeScoreScatterGraph(data: PerformanceDatasetClient): string {
  const { canvas, ctx } = createHiResCanvas();
  const padL = 82;
  const padR = 46;
  const padT = 62;
  const padB = 72;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const pts = data.scatterPoints;
  const maxTime = Math.max(
    data.exam.durationMinutes,
    10,
    ...pts.map((p) => Math.ceil(p.timeMinutes * 1.12))
  );

  // Shaded Passing Quadrant (above passPercent)
  const passY = padT + plotH - (data.exam.passPercent / 100) * plotH;
  ctx.fillStyle = 'rgba(71, 226, 181, 0.08)';
  ctx.fillRect(padL, padT, plotW, passY - padT);

  // Horizontal gridlines (Score 0% - 100%)
  ctx.strokeStyle = '#E4F0EB';
  ctx.lineWidth = 1.25;
  ctx.font = `600 14px ${FONT_MONO}`;
  ctx.fillStyle = '#64748B';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let pct = 0; pct <= 100; pct += 20) {
    const y = padT + plotH - (pct / 100) * plotH;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillText(`${pct}%`, padL - 12, y);
  }

  // Vertical gridlines (Time)
  const xTicks = 5;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let i = 0; i <= xTicks; i++) {
    const mins = Math.round((maxTime / xTicks) * i);
    const x = padL + (i / xTicks) * plotW;
    ctx.beginPath();
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + plotH);
    ctx.stroke();
    ctx.fillText(`${mins}m`, x, padT + plotH + 12);
  }

  // Pass threshold horizontal dashed line
  ctx.save();
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle = '#0E7C5D';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padL, passY);
  ctx.lineTo(padL + plotW, passY);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#0E7C5D';
  ctx.font = `700 13px ${FONT_SANS}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`Pass Line (${data.exam.passPercent}%)`, padL + plotW - 6, passY - 6);

  // Avg Time vertical dashed line
  if (data.summary.avgTimeMinutes > 0) {
    const avgX = padL + (Math.min(maxTime, data.summary.avgTimeMinutes) / maxTime) * plotW;
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(avgX, padT);
    ctx.lineTo(avgX, padT + plotH);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#475569';
    ctx.font = `700 13px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`Avg ${data.summary.avgTimeMinutes}m`, Math.min(padL + plotW - 90, avgX + 6), padT + 6);
  }

  // Axes borders
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padL, padT);
  ctx.lineTo(padL, padT + plotH);
  ctx.lineTo(padL + plotW, padT + plotH);
  ctx.stroke();

  // Plot scatter points
  const RISK_COLORS: Record<'LOW' | 'MEDIUM' | 'HIGH', { fill: string; ring: string }> = {
    LOW: { fill: '#0E7C5D', ring: '#47E2B5' },
    MEDIUM: { fill: '#D97706', ring: '#FCD34D' },
    HIGH: { fill: '#DC2626', ring: '#FCA5A5' },
  };

  pts.forEach((pt) => {
    const x = padL + (Math.min(maxTime, Math.max(0, pt.timeMinutes)) / maxTime) * plotW;
    const y = padT + plotH - (Math.min(100, Math.max(0, pt.percent)) / 100) * plotH;
    const colors = RISK_COLORS[pt.riskTier];
    const r = pt.riskTier === 'HIGH' ? 16 : 14;

    // Outer halo
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, Math.PI * 2);
    ctx.fillStyle = colors.ring;
    ctx.globalAlpha = 0.45;
    ctx.fill();
    ctx.globalAlpha = 1;

    // Core dot
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = colors.fill;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    // Student initials inside circle
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pt.initials, x, y + 0.5);
  });

  // Axis Titles
  ctx.fillStyle = '#475569';
  ctx.font = `600 15px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('Completion Time (Minutes)', padL + plotW / 2, H - 14);

  ctx.save();
  ctx.translate(24, padT + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('Score (%)', 0, 0);
  ctx.restore();

  // Top Legend (Risk Tiers)
  const legendItems: Array<{ label: string; color: string; x: number }> = [
    { label: 'Low Risk (0-24)', color: '#0E7C5D', x: W - 490 },
    { label: 'Medium Risk (25-54)', color: '#D97706', x: W - 338 },
    { label: 'High Risk (55+)', color: '#DC2626', x: W - 168 },
  ];
  legendItems.forEach((item) => {
    ctx.beginPath();
    ctx.arc(item.x, 26, 7, 0, Math.PI * 2);
    ctx.fillStyle = item.color;
    ctx.fill();
    ctx.fillStyle = '#334155';
    ctx.font = `600 14px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.label, item.x + 14, 26);
  });

  return canvas.toDataURL('image/png');
}

export function renderAllFourPerformanceGraphs(data: PerformanceDatasetClient): RenderedFourGraphs {
  return {
    histogram: renderHistogramGraph(data),
    leaderboard: renderLeaderboardGraph(data),
    radar: renderMasteryRadarGraph(data),
    scatter: renderTimeScoreScatterGraph(data),
  };
}
