import type { Question, StudentResponse } from './types';

export interface GradeResult {
  awardedMarks: number | null; // null means requires manual grading (e.g. ESSAY)
  autoGraded: boolean;
  isCorrect: boolean | null;
  feedback: string;
}

function roundTwo(n: number): number {
  const rounded = Math.round(n * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Auto-grades a single student response against the canonical Question definition.
 * Supports SINGLE_MCQ, MULTI_MCQ (partial credit + negative marking), TRUE_FALSE,
 * NUMERIC (tolerance), SHORT_TEXT (exact or keyword match), and ESSAY (manual queue).
 */
export function gradeQuestionResponse(
  question: Pick<Question, 'type' | 'correctAnswer' | 'marks' | 'negativeMarks'>,
  response: StudentResponse | null | undefined,
  marksOverride?: number
): GradeResult {
  const maxMarks = marksOverride ?? question.marks;
  const negMarks = question.negativeMarks ?? 0;

  if (question.type === 'ESSAY') {
    return {
      awardedMarks: null,
      autoGraded: false,
      isCorrect: null,
      feedback: 'Queued for manual grading with rubric.',
    };
  }

  if (!response) {
    return { awardedMarks: 0, autoGraded: true, isCorrect: false, feedback: 'Unanswered.' };
  }

  switch (question.type) {
    case 'SINGLE_MCQ': {
      if (!response.optionId) {
        return { awardedMarks: 0, autoGraded: true, isCorrect: false, feedback: 'Unanswered.' };
      }
      if (response.optionId === question.correctAnswer.optionId) {
        return { awardedMarks: roundTwo(maxMarks), autoGraded: true, isCorrect: true, feedback: 'Correct option selected.' };
      }
      return {
        awardedMarks: roundTwo(-negMarks),
        autoGraded: true,
        isCorrect: false,
        feedback: negMarks > 0 ? `Incorrect selection (-${negMarks} penalty).` : 'Incorrect selection.',
      };
    }

    case 'MULTI_MCQ': {
      const selected = Array.from(new Set(response.optionIds ?? []));
      if (selected.length === 0) {
        return { awardedMarks: 0, autoGraded: true, isCorrect: false, feedback: 'Unanswered.' };
      }
      const correctSet = new Set(question.correctAnswer.optionIds ?? []);
      if (correctSet.size === 0) {
        return { awardedMarks: 0, autoGraded: true, isCorrect: false, feedback: 'No answer key configured.' };
      }

      let correctChosen = 0;
      let wrongChosen = 0;
      for (const optId of selected) {
        if (correctSet.has(optId)) correctChosen++;
        else wrongChosen++;
      }

      if (correctChosen === correctSet.size && wrongChosen === 0) {
        return { awardedMarks: roundTwo(maxMarks), autoGraded: true, isCorrect: true, feedback: 'All correct options selected.' };
      }

      // Partial credit for correct choices minus proportional penalty for wrong choices
      const perCorrect = maxMarks / correctSet.size;
      const perWrongPenalty = negMarks > 0 ? negMarks : perCorrect;
      const raw = correctChosen * perCorrect - wrongChosen * perWrongPenalty;
      const bounded = Math.max(-negMarks, Math.min(maxMarks, raw));

      return {
        awardedMarks: roundTwo(bounded),
        autoGraded: true,
        isCorrect: false,
        feedback: `Partial evaluation: ${correctChosen}/${correctSet.size} correct, ${wrongChosen} incorrect.`,
      };
    }

    case 'TRUE_FALSE': {
      if (typeof response.booleanValue !== 'boolean') {
        return { awardedMarks: 0, autoGraded: true, isCorrect: false, feedback: 'Unanswered.' };
      }
      if (response.booleanValue === question.correctAnswer.booleanValue) {
        return { awardedMarks: roundTwo(maxMarks), autoGraded: true, isCorrect: true, feedback: 'Correct.' };
      }
      return {
        awardedMarks: roundTwo(-negMarks),
        autoGraded: true,
        isCorrect: false,
        feedback: negMarks > 0 ? `Incorrect (-${negMarks} penalty).` : 'Incorrect.',
      };
    }

    case 'NUMERIC': {
      if (response.numericValue === null || response.numericValue === undefined || Number.isNaN(response.numericValue)) {
        return { awardedMarks: 0, autoGraded: true, isCorrect: false, feedback: 'Unanswered.' };
      }
      const expected = question.correctAnswer.numericValue ?? 0;
      const tolerance = question.correctAnswer.tolerance ?? 0;
      const diff = Math.abs(response.numericValue - expected);
      if (diff <= tolerance + 1e-9) {
        return {
          awardedMarks: roundTwo(maxMarks),
          autoGraded: true,
          isCorrect: true,
          feedback: tolerance > 0 ? `Within tolerance (±${tolerance}).` : 'Exact numeric match.',
        };
      }
      return {
        awardedMarks: roundTwo(-negMarks),
        autoGraded: true,
        isCorrect: false,
        feedback: `Outside expected numeric range.`,
      };
    }

    case 'SHORT_TEXT': {
      const rawText = (response.textValue ?? '').trim();
      if (!rawText) {
        return { awardedMarks: 0, autoGraded: true, isCorrect: false, feedback: 'Unanswered.' };
      }
      const caseSensitive = question.correctAnswer.caseSensitive ?? false;
      const normalize = (s: string) => (caseSensitive ? s.trim() : s.trim().toLowerCase());
      const normResp = normalize(rawText);

      const accepted = question.correctAnswer.acceptedTexts ?? [];
      if (accepted.some((ans) => normalize(ans) === normResp)) {
        return { awardedMarks: roundTwo(maxMarks), autoGraded: true, isCorrect: true, feedback: 'Exact text match.' };
      }

      const keywords = question.correctAnswer.keywords ?? [];
      if (keywords.length > 0) {
        const matched = keywords.filter((kw) => normResp.includes(normalize(kw)));
        if (matched.length === keywords.length) {
          return {
            awardedMarks: roundTwo(maxMarks),
            autoGraded: true,
            isCorrect: true,
            feedback: `Matched all ${keywords.length} required keywords.`,
          };
        }
        if (matched.length > 0) {
          const partial = roundTwo((matched.length / keywords.length) * maxMarks);
          return {
            awardedMarks: partial,
            autoGraded: true,
            isCorrect: false,
            feedback: `Matched ${matched.length}/${keywords.length} required keywords (partial credit).`,
          };
        }
      }

      return {
        awardedMarks: roundTwo(-negMarks),
        autoGraded: true,
        isCorrect: false,
        feedback: 'No matching answer or keywords found.',
      };
    }

    default:
      return { awardedMarks: null, autoGraded: false, isCorrect: null, feedback: 'Requires manual review.' };
  }
}
