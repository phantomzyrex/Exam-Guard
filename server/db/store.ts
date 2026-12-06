import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { AuditLog, PublicUser, User, UserRole } from '../../src/shared/types.ts';
import { buildSeedDatabase, type DatabaseState } from './seed.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'examguard.json');

let state: DatabaseState | null = null;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function getDb(): DatabaseState {
  if (state) return state;
  ensureDir();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as DatabaseState;
      if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
        state = parsed;
        return state;
      }
    } catch (err) {
      console.error('Failed to parse persisted ExamGuard DB; re-seeding:', err);
    }
  }
  state = buildSeedDatabase();
  persistDb();
  return state;
}

export function persistDb(): void {
  if (!state) return;
  ensureDir();
  const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function resetDbToSeed(): DatabaseState {
  state = buildSeedDatabase();
  persistDb();
  return state;
}

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

export function toPublicUser(user: User, db: DatabaseState = getDb()): PublicUser {
  const memberships = db.batchMembers.filter((bm) => bm.userId === user.id);
  const batchIds = memberships.map((m) => m.batchId);
  const batchNames = batchIds
    .map((id) => db.batches.find((b) => b.id === id)?.name)
    .filter((n): n is string => Boolean(n));

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
    isActive: user.isActive,
    createdAt: user.createdAt,
    batchIds,
    batchNames,
  };
}

export function recordAudit(params: {
  actorId: string | null;
  actorName: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  entity: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  ip?: string;
}): AuditLog {
  const db = getDb();
  const entry: AuditLog = {
    id: newId('aud'),
    actorId: params.actorId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    action: params.action,
    entity: params.entity,
    entityId: params.entityId,
    before: params.before ?? null,
    after: params.after ?? null,
    ip: params.ip ?? '127.0.0.1',
    createdAt: new Date().toISOString(),
  };
  db.auditLogs.unshift(entry);
  if (db.auditLogs.length > 2000) {
    db.auditLogs.length = 2000;
  }
  persistDb();
  return entry;
}

export function getStudentAssignedExamIds(userId: string, db: DatabaseState = getDb()): Set<string> {
  const userBatchIds = new Set(db.batchMembers.filter((bm) => bm.userId === userId).map((bm) => bm.batchId));
  const examIds = new Set<string>();
  for (const a of db.examAssignments) {
    if (a.userId === userId || (a.batchId && userBatchIds.has(a.batchId))) {
      examIds.add(a.examId);
    }
  }
  return examIds;
}
