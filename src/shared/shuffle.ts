import type { Exam, FrozenPaper, FrozenPaperQuestion, FrozenPaperSection, Question } from './types';

/**
 * Deterministic 32-bit FNV-1a string hash for converting seed strings into PRNG state.
 */
export function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Mulberry32 deterministic PRNG returning values in [0, 1).
 */
export function createPrng(seed: string): () => number {
  let state = hashSeed(seed) || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic Fisher-Yates shuffle that never mutates the input array.
 */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const result = [...items];
  const rand = createPrng(seed);
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Generates a frozen, answer-stripped exam paper from an exam specification and question bank.
 * Using the same (exam, questionBank, seed) always produces the exact same ordered paper and options.
 */
export function generateFrozenPaper(
  exam: Exam,
  questionBank: readonly Question[],
  seed: string
): FrozenPaper {
  const bankById = new Map(questionBank.map((q) => [q.id, q]));
  const usedQuestionIds = new Set<string>();
  const sections: FrozenPaperSection[] = [];
  const flatQuestions: FrozenPaperQuestion[] = [];
  let maxScore = 0;

  const orderedSections = [...exam.sections].sort((a, b) => a.order - b.order);

  for (const section of orderedSections) {
    const resolvedItems: Array<{ question: Question; marks: number }> = [];
    const orderedSpecs = [...section.questions].sort((a, b) => a.order - b.order);

    for (let specIdx = 0; specIdx < orderedSpecs.length; specIdx++) {
      const spec = orderedSpecs[specIdx];
      if (spec.questionId) {
        const q = bankById.get(spec.questionId);
        if (q && !usedQuestionIds.has(q.id)) {
          usedQuestionIds.add(q.id);
          resolvedItems.push({ question: q, marks: spec.marksOverride ?? q.marks });
        }
      } else if (spec.pool) {
        const pool = spec.pool;
        const candidates = questionBank
          .filter((q) => {
            if (q.isArchived || usedQuestionIds.has(q.id)) return false;
            if (pool.subject && q.subject.toLowerCase() !== pool.subject.toLowerCase()) return false;
            if (pool.difficulty && q.difficulty !== pool.difficulty) return false;
            if (pool.tags.length > 0) {
              const qTags = new Set(q.tags.map((t) => t.toLowerCase()));
              const hasAnyTag = pool.tags.some((tag) => qTags.has(tag.toLowerCase()));
              if (!hasAnyTag) return false;
            }
            return true;
          })
          .sort((a, b) => a.id.localeCompare(b.id));

        const drawn = seededShuffle(candidates, `${seed}:pool:${section.id}:${specIdx}`).slice(0, pool.count);
        for (const q of drawn) {
          usedQuestionIds.add(q.id);
          resolvedItems.push({ question: q, marks: spec.marksOverride ?? q.marks });
        }
      }
    }

    const orderedResolved = exam.shuffleQuestions
      ? seededShuffle(resolvedItems, `${seed}:section:${section.id}`)
      : resolvedItems;

    const sectionQuestionIds: string[] = [];

    for (const item of orderedResolved) {
      const q = item.question;
      const shouldShuffleOpts =
        exam.shuffleOptions && (q.type === 'SINGLE_MCQ' || q.type === 'MULTI_MCQ') && q.options.length > 1;
      const options = shouldShuffleOpts
        ? seededShuffle(q.options, `${seed}:opts:${q.id}`)
        : q.options.map((o) => ({ ...o }));

      const questionNo = flatQuestions.length + 1;
      sectionQuestionIds.push(q.id);
      maxScore += item.marks;

      // IMPORTANT: Never include correctAnswer or explanation in the frozen student paper
      flatQuestions.push({
        questionId: q.id,
        sectionId: section.id,
        sectionTitle: section.title,
        questionNo,
        type: q.type,
        text: q.text,
        imageKey: q.imageKey,
        options,
        marks: item.marks,
        negativeMarks: q.negativeMarks,
        difficulty: q.difficulty,
        subject: q.subject,
        tags: [...q.tags],
      });
    }

    sections.push({
      sectionId: section.id,
      title: section.title,
      order: section.order,
      timeLimitMinutes: section.timeLimitMinutes,
      allowBack: section.allowBack,
      questionIds: sectionQuestionIds,
    });
  }

  return {
    seed,
    generatedAt: new Date().toISOString(),
    sections,
    questions: flatQuestions,
    maxScore: Math.round(maxScore * 100) / 100,
  };
}
