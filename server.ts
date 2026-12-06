import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { createServer as createViteServer } from 'vite';

import { getDb } from './server/db/store.ts';
import authRoutes from './server/routes/authRoutes.ts';
import adminRoutes from './server/routes/adminRoutes.ts';
import questionRoutes from './server/routes/questionRoutes.ts';
import examRoutes from './server/routes/examRoutes.ts';
import studentRoutes from './server/routes/studentRoutes.ts';
import proctorGradingRoutes from './server/routes/proctorGradingRoutes.ts';
import { attachProctorSocket } from './server/sockets/proctorSocket.ts';
import { startScheduledJobs } from './server/jobs/scheduler.ts';
import { getRefreshSecretHealth } from './server/utils/auth.ts';

export async function createExamGuardApp(options: { withVite?: boolean } = {}) {
  // Initialize & seed persistent store
  getDb();

  const app = express();
  app.set('trust proxy', 1);

  // Security headers (allow iframe preview + inline media blobs + Google Fonts)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        // Reflect allowed origin for credentialed requests in dev/preview & Docker
        if (!origin) {
          callback(null, true);
          return;
        }
        const allowed = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
        if (
          allowed.length === 0 ||
          allowed.includes(origin) ||
          origin.includes('localhost') ||
          origin.includes('127.0.0.1') ||
          origin.endsWith('.run.app')
        ) {
          callback(null, true);
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '5mb' }));

  // Tiered rate limiters
  const authLimiter = rateLimit({
    windowMs: 60_000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many authentication requests. Please wait a minute.' } },
  });

  const apiLimiter = rateLimit({
    windowMs: 60_000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Rate limit exceeded.' } },
  });

  // Health endpoint
  app.get('/health', (_req, res) => {
    const db = getDb();
    res.json({
      status: 'ok',
      service: 'examguard',
      timestamp: new Date().toISOString(),
      authConfigured: getRefreshSecretHealth(),
      activeAttempts: db.attempts.filter((a) => a.status === 'ACTIVE' || a.status === 'PAUSED').length,
    });
  });

  // Mount REST API under /api
  app.use('/api/auth', authLimiter, authRoutes);
  app.use('/api', apiLimiter);
  app.use('/api', adminRoutes);
  app.use('/api/questions', questionRoutes);
  app.use('/api/exams', examRoutes);
  app.use('/api', studentRoutes);
  app.use('/api', proctorGradingRoutes);

  // Consistent 404 for unknown API paths
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API endpoint not found.' } });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const shouldUseVite = options.withVite ?? !isProd;

  if (shouldUseVite) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);
  const app = await createExamGuardApp();
  const httpServer = http.createServer(app);
  attachProctorSocket(httpServer);
  const stopJobs = startScheduledJobs();

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[ExamGuard] Full-stack server + Socket.IO running on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    console.log('[ExamGuard] Graceful shutdown initiated...');
    stopJobs();
    httpServer.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

// Only bind port when run directly (allows importing createExamGuardApp in integration tests)
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]).endsWith('server.ts');
if (isDirectRun) {
  startServer().catch((err) => {
    console.error('[ExamGuard] Failed to start server:', err);
    process.exit(1);
  });
}
