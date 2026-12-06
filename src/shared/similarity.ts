export interface StudentWrongAnswerProfile {
  attemptId: string;
  userId: string;
  studentName: string;
  /** Map of questionId -> serialized normalized wrong answer signature */
  wrongAnswers: Record<string, string>;
}

export interface SimilarityPair {
  attemptA: string;
  attemptB: string;
  studentA: string;
  studentB: string;
  sharedWrongCount: number;
  identicalWrongCount: number;
  unionWrongCount: number;
  jaccardWrongIndex: number; // 0..1
  sharedWrongQuestionIds: string[];
  caveat: string;
}

/**
 * Computes pairwise wrong-answer similarity across attempts in an exam.
 * Only objective questions answered INCORRECTLY with identical normalized values are counted.
 *
 * Statistical Caveat:
 * Shared wrong answers can naturally occur due to common misconceptions, effective MCQ distractors,
 * or small exam sizes. This metric is strictly a screening indicator for human review, never proof of misconduct.
 */
export function detectWrongAnswerSimilarity(
  profiles: readonly StudentWrongAnswerProfile[],
  options: { minIdenticalWrong?: number; minSimilarityScore?: number } = {}
): SimilarityPair[] {
  const minIdentical = options.minIdenticalWrong ?? 2;
  const minScore = options.minSimilarityScore ?? 0.5;
  const pairs: SimilarityPair[] = [];

  for (let i = 0; i < profiles.length; i++) {
    for (let j = i + 1; j < profiles.length; j++) {
      const a = profiles[i];
      const b = profiles[j];

      const keysA = Object.keys(a.wrongAnswers);
      const keysB = Object.keys(b.wrongAnswers);
      const unionKeys = new Set([...keysA, ...keysB]);

      if (unionKeys.size === 0) continue;

      let sharedWrongCount = 0;
      const identicalIds: string[] = [];

      for (const qId of keysA) {
        if (qId in b.wrongAnswers) {
          sharedWrongCount++;
          if (a.wrongAnswers[qId] === b.wrongAnswers[qId]) {
            identicalIds.push(qId);
          }
        }
      }

      const jaccard = Math.round((identicalIds.length / unionKeys.size) * 1000) / 1000;

      if (identicalIds.length >= minIdentical && jaccard >= minScore) {
        pairs.push({
          attemptA: a.attemptId,
          attemptB: b.attemptId,
          studentA: a.studentName,
          studentB: b.studentName,
          sharedWrongCount,
          identicalWrongCount: identicalIds.length,
          unionWrongCount: unionKeys.size,
          jaccardWrongIndex: jaccard,
          sharedWrongQuestionIds: identicalIds,
          caveat:
            'Indicator only — identical wrong choices may stem from common distractors or shared misunderstandings. Never treat as standalone proof.',
        });
      }
    }
  }

  return pairs.sort((x, y) => y.jaccardWrongIndex - x.jaccardWrongIndex || y.identicalWrongCount - x.identicalWrongCount);
}
