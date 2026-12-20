import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { sendProblem } from '../lib/problem.js';

export interface Lifecycle {
  isShuttingDown(): boolean;
  beginShutdown(): void;
}

// Kept for existing callers; /livez and /readyz below are what an orchestrator should probe.
export function createHealthRoutes(): Router {
  const router = Router();
  router.get('/health', (_req, res) => {
    res.json({
      status: 'healthy',
      service: 'craftfunnel-api',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    });
  });
  return router;
}

/** /livez answers as long as the process can serve a request. It touches nothing else. */
export function createProbeRoutes(db: DatabaseSync, lifecycle: Lifecycle): Router {
  const router = Router();
  router.get('/livez', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ status: 'ok' });
  });
  /** /readyz fails while shutting down or when the database does not answer. */
  router.get('/readyz', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (lifecycle.isShuttingDown()) {
      sendProblem(req, res, 503, 'The server is shutting down.');
      return;
    }
    try {
      db.prepare('SELECT 1 AS ok;').get();
    } catch {
      sendProblem(req, res, 503, 'The database is not answering.');
      return;
    }
    res.json({ status: 'ready' });
  });
  return router;
}
