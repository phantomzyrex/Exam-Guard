import { PROCTOR_EVENT_WEIGHTS, SEVERITY_MULTIPLIER, getRiskTier } from './constants';
import type { EventSeverity, ProctorEventType } from './types';

export interface RiskEventInput {
  type: ProctorEventType;
  severity?: EventSeverity;
  confidence?: number;
}

export interface RiskContribution {
  type: ProctorEventType;
  label: string;
  count: number;
  points: number;
  severity: EventSeverity;
}

export interface RiskAssessment {
  score: number; // 0 to 100
  tier: 'LOW' | 'MEDIUM' | 'HIGH';
  violationCount: number;
  contributions: RiskContribution[];
  summary: string;
}

/**
 * Computes a transparent, deterministic 0-100 integrity risk score from proctoring events.
 * Formula:
 *   For each event i of type T (occurrence k = 1, 2, ...):
 *     weight_i = baseWeight(T) * severityMultiplier(sev_i) * clamp(confidence_i, 0.25, 1.0) * escalation(k)
 *   where escalation(k) = 1 + 0.15 * min(k - 1, 4) captures repeated suspicious behavior.
 *   Total raw score is mapped via smooth saturation: round(100 * (1 - exp(-raw / 75))).
 */
export function calculateRiskScore(events: readonly RiskEventInput[]): RiskAssessment {
  const countsByType = new Map<ProctorEventType, number>();
  const pointsByType = new Map<ProctorEventType, number>();
  const severityByType = new Map<ProctorEventType, EventSeverity>();

  let rawTotal = 0;
  let violationCount = 0;

  for (const ev of events) {
    const spec = PROCTOR_EVENT_WEIGHTS[ev.type];
    if (!spec) continue;

    const k = (countsByType.get(ev.type) ?? 0) + 1;
    countsByType.set(ev.type, k);

    if (spec.countsAsViolation) {
      violationCount++;
    }

    const sev = ev.severity ?? spec.severity;
    severityByType.set(ev.type, sev);
    const sevMult = SEVERITY_MULTIPLIER[sev] ?? 1.0;
    const confidence = Math.max(0.25, Math.min(1.0, ev.confidence ?? 1.0));
    const escalation = 1 + 0.15 * Math.min(k - 1, 4);

    const pts = spec.baseWeight * sevMult * confidence * escalation;
    rawTotal += pts;
    pointsByType.set(ev.type, (pointsByType.get(ev.type) ?? 0) + pts);
  }

  const score = rawTotal <= 0 ? 0 : Math.min(100, Math.round(100 * (1 - Math.exp(-rawTotal / 75))));
  const tier = getRiskTier(score);

  const contributions: RiskContribution[] = Array.from(countsByType.entries())
    .map(([type, count]) => ({
      type,
      label: PROCTOR_EVENT_WEIGHTS[type].label,
      count,
      points: Math.round((pointsByType.get(type) ?? 0) * 10) / 10,
      severity: severityByType.get(type) ?? PROCTOR_EVENT_WEIGHTS[type].severity,
    }))
    .filter((c) => c.points > 0)
    .sort((a, b) => b.points - a.points);

  const summary =
    contributions.length === 0
      ? 'No proctoring anomalies recorded.'
      : `Primary signals: ${contributions
          .slice(0, 3)
          .map((c) => `${c.label} (${c.count}x)`)
          .join(', ')}. Signals require human review.`;

  return { score, tier, violationCount, contributions, summary };
}
