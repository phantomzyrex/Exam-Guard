import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const MEDIA_DIR = path.resolve(process.cwd(), '.data', 'media');
const UPLOAD_SECRET = process.env.JWT_ACCESS_SECRET || crypto.randomBytes(32).toString('hex');

interface PresignPayload {
  objectKey: string;
  attemptId: string;
  contentType: string;
  exp: number;
}

function ensureMediaDir() {
  if (!fs.existsSync(MEDIA_DIR)) {
    fs.mkdirSync(MEDIA_DIR, { recursive: true });
  }
}

export function sanitizeObjectKey(rawKey: string): string {
  const cleaned = rawKey.replace(/[^a-zA-Z0-9._/-]/g, '').replace(/\.\./g, '');
  if (!cleaned || cleaned.startsWith('/')) {
    throw new Error('Invalid object key');
  }
  return cleaned;
}

export function resolveSafeMediaPath(objectKey: string): string {
  ensureMediaDir();
  const safeKey = sanitizeObjectKey(objectKey);
  const resolved = path.resolve(MEDIA_DIR, safeKey);
  if (!resolved.startsWith(MEDIA_DIR + path.sep)) {
    throw new Error('Path traversal attempt blocked');
  }
  return resolved;
}

export function createSignedUploadToken(params: {
  objectKey: string;
  attemptId: string;
  contentType: string;
  ttlSeconds?: number;
}): { token: string; expiresAt: string } {
  const ttl = params.ttlSeconds ?? 180;
  const payload: PresignPayload = {
    objectKey: sanitizeObjectKey(params.objectKey),
    attemptId: params.attemptId,
    contentType: params.contentType,
    exp: Date.now() + ttl * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', UPLOAD_SECRET).update(encoded).digest('base64url');
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(payload.exp).toISOString(),
  };
}

export function verifySignedUploadToken(token: string): PresignPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', UPLOAD_SECRET).update(encoded).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as PresignPayload;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveMediaBuffer(objectKey: string, data: Buffer): number {
  const fullPath = resolveSafeMediaPath(objectKey);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, data);
  return data.length;
}

export function readMediaBuffer(objectKey: string): Buffer | null {
  try {
    const fullPath = resolveSafeMediaPath(objectKey);
    if (!fs.existsSync(fullPath)) return null;
    return fs.readFileSync(fullPath);
  } catch {
    return null;
  }
}

export function deleteMediaFile(objectKey: string): boolean {
  try {
    const fullPath = resolveSafeMediaPath(objectKey);
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getMediaStorageBytes(): number {
  ensureMediaDir();
  let total = 0;
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else total += fs.statSync(full).size;
    }
  }
  walk(MEDIA_DIR);
  return total;
}
