import { Router } from 'express';
import Papa from 'papaparse';
import { questionSchema } from '../../src/shared/schemas.ts';
import { getDb, newId, persistDb, recordAudit } from '../db/store.ts';
import { requireAuth, requireRole, sendError, type AuthRequest } from '../utils/auth.ts';
import type { Difficulty, Question, QuestionType } from '../../src/shared/types.ts';

const router = Router();

router.get('/', requireAuth, requireRole('ADMIN', 'TEACHER'), (req, res) => {
  const db = getDb();
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const subject = typeof req.query.subject === 'string' ? req.query.subject.trim().toLowerCase() : '';
  const tag = typeof req.query.tag === 'string' ? req.query.tag.trim().toLowerCase() : '';
  const difficulty = typeof req.query.difficulty === 'string' ? req.query.difficulty.toUpperCase() : '';
  const type = typeof req.query.type === 'string' ? req.query.type.toUpperCase() : '';
  const includeArchived = req.query.includeArchived === 'true';

  let list = db.questions.filter((q) => (includeArchived ? true : !q.isArchived));
  if (search) {
    list = list.filter(
      (q) =>
        q.text.toLowerCase().includes(search) ||
        q.subject.toLowerCase().includes(search) ||
        q.tags.some((t) => t.toLowerCase().includes(search))
    );
  }
  if (subject) list = list.filter((q) => q.subject.toLowerCase() === subject);
  if (tag) list = list.filter((q) => q.tags.some((t) => t.toLowerCase() === tag));
  if (difficulty) list = list.filter((q) => q.difficulty === difficulty);
  if (type) list = list.filter((q) => q.type === type);

  const subjects = Array.from(new Set(db.questions.map((q) => q.subject))).sort();
  const tags = Array.from(new Set(db.questions.flatMap((q) => q.tags))).sort();

  res.json({ questions: list, subjects, tags });
});

router.get('/export', requireAuth, requireRole('ADMIN', 'TEACHER'), (_req, res) => {
  const db = getDb();
  const rows = db.questions
    .filter((q) => !q.isArchived)
    .map((q) => ({
      id: q.id,
      type: q.type,
      subject: q.subject,
      difficulty: q.difficulty,
      marks: q.marks,
      negativeMarks: q.negativeMarks,
      tags: q.tags.join('|'),
      text: q.text,
      options: JSON.stringify(q.options),
      correctAnswer: JSON.stringify(q.correctAnswer),
      explanation: q.explanation,
    }));

  const csv = Papa.unparse(rows);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="examguard-question-bank.csv"');
  res.send(csv);
});

router.post('/import', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const csv = typeof req.body?.csv === 'string' ? req.body.csv : '';
  if (!csv.trim()) {
    sendError(res, 400, 'EMPTY_CSV', 'CSV text is required.');
    return;
  }
  const parsed = Papa.parse<Record<string, string>>(csv.trim(), { header: true, skipEmptyLines: true });
  const db = getDb();
  let imported = 0;

  for (const row of parsed.data) {
    if (!row.text || row.text.trim().length < 4) continue;
    const rawType = (row.type || 'SINGLE_MCQ').trim().toUpperCase();
    const type: QuestionType = ['SINGLE_MCQ', 'MULTI_MCQ', 'TRUE_FALSE', 'NUMERIC', 'SHORT_TEXT', 'ESSAY'].includes(rawType)
      ? (rawType as QuestionType)
      : 'SINGLE_MCQ';
    const rawDiff = (row.difficulty || 'MEDIUM').trim().toUpperCase();
    const difficulty: Difficulty = ['EASY', 'MEDIUM', 'HARD'].includes(rawDiff) ? (rawDiff as Difficulty) : 'MEDIUM';

    let options = [];
    let correctAnswer = {};
    try {
      options = row.options ? JSON.parse(row.options) : [];
    } catch {
      options = [];
    }
    try {
      correctAnswer = row.correctAnswer ? JSON.parse(row.correctAnswer) : {};
    } catch {
      correctAnswer = {};
    }

    const q: Question = {
      id: newId('q'),
      authorId: req.user!.id,
      type,
      text: row.text.trim(),
      imageKey: null,
      options,
      correctAnswer,
      marks: Number(row.marks) > 0 ? Number(row.marks) : 4,
      negativeMarks: Number(row.negativeMarks) >= 0 ? Number(row.negativeMarks) : 0,
      difficulty,
      subject: (row.subject || 'General').trim(),
      tags: (row.tags || '')
        .split('|')
        .map((t) => t.trim())
        .filter(Boolean),
      explanation: (row.explanation || '').trim(),
      isArchived: false,
      createdAt: new Date().toISOString(),
    };
    db.questions.unshift(q);
    imported++;
  }

  persistDb();
  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'QUESTIONS_IMPORTED',
    entity: 'Question',
    entityId: 'bulk-csv',
    after: { imported },
    ip: req.clientIp,
  });

  res.status(201).json({ imported });
});

router.post('/', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const parsed = questionSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid question payload.');
    return;
  }

  const db = getDb();
  const question: Question = {
    id: newId('q'),
    authorId: req.user!.id,
    type: parsed.data.type,
    text: parsed.data.text,
    imageKey: parsed.data.imageKey ?? null,
    options: parsed.data.options,
    correctAnswer: parsed.data.correctAnswer,
    marks: parsed.data.marks,
    negativeMarks: parsed.data.negativeMarks,
    difficulty: parsed.data.difficulty,
    subject: parsed.data.subject,
    tags: parsed.data.tags,
    explanation: parsed.data.explanation,
    isArchived: false,
    createdAt: new Date().toISOString(),
  };

  db.questions.unshift(question);
  persistDb();
  recordAudit({
    actorId: req.user!.id,
    actorName: req.user!.name,
    actorRole: req.user!.role,
    action: 'QUESTION_CREATED',
    entity: 'Question',
    entityId: question.id,
    after: { type: question.type, subject: question.subject },
    ip: req.clientIp,
  });

  res.status(201).json({ question });
});

router.put('/:id', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const db = getDb();
  const question = db.questions.find((q) => q.id === req.params.id);
  if (!question) {
    sendError(res, 404, 'QUESTION_NOT_FOUND', 'Question not found.');
    return;
  }

  const parsed = questionSchema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid question payload.');
    return;
  }

  Object.assign(question, {
    type: parsed.data.type,
    text: parsed.data.text,
    imageKey: parsed.data.imageKey ?? question.imageKey,
    options: parsed.data.options,
    correctAnswer: parsed.data.correctAnswer,
    marks: parsed.data.marks,
    negativeMarks: parsed.data.negativeMarks,
    difficulty: parsed.data.difficulty,
    subject: parsed.data.subject,
    tags: parsed.data.tags,
    explanation: parsed.data.explanation,
  });
  persistDb();

  res.json({ question });
});

router.post('/:id/duplicate', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const db = getDb();
  const source = db.questions.find((q) => q.id === req.params.id);
  if (!source) {
    sendError(res, 404, 'QUESTION_NOT_FOUND', 'Question not found.');
    return;
  }
  const clone: Question = {
    ...JSON.parse(JSON.stringify(source)),
    id: newId('q'),
    authorId: req.user!.id,
    text: `${source.text} (Copy)`,
    isArchived: false,
    createdAt: new Date().toISOString(),
  };
  db.questions.unshift(clone);
  persistDb();
  res.status(201).json({ question: clone });
});

router.delete('/:id', requireAuth, requireRole('ADMIN', 'TEACHER'), (req: AuthRequest, res) => {
  const db = getDb();
  const question = db.questions.find((q) => q.id === req.params.id);
  if (!question) {
    sendError(res, 404, 'QUESTION_NOT_FOUND', 'Question not found.');
    return;
  }
  question.isArchived = !question.isArchived;
  persistDb();
  res.json({ ok: true, isArchived: question.isArchived });
});

export default router;
