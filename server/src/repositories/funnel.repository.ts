import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { FunnelStage, FunnelStepMetric } from '../../../shared/types.js';
import { computeFunnelMetrics } from '../../../shared/funnel-logic.js';
import { HttpError } from '../../../shared/http-error.js';

export class FunnelRepository {
  constructor(private db: DatabaseSync) {}

  trackEvent(customerId: string, stage: FunnelStage, metadata?: Record<string, unknown>): void {
    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO funnel_events (id, customer_id, stage, metadata, created_at)
      VALUES (?, ?, ?, ?, ?);
    `);
    try {
      stmt.run(id, customerId, stage, metadata ? JSON.stringify(metadata) : null, nowIso);
    } catch (error) {
      // An event for a customer that does not exist is the caller's mistake, not a server failure.
      if (error instanceof Error && /FOREIGN KEY constraint failed/i.test(error.message)) throw new HttpError(404, 'Customer not found');
      throw error;
    }
  }

  getFunnelMetrics(): FunnelStepMetric[] {
    const stmt = this.db.prepare(`
      SELECT stage, COUNT(DISTINCT customer_id) as unique_users
      FROM funnel_events
      GROUP BY stage;
    `);
    const rows = stmt.all() as { stage: string; unique_users: number }[];

    const countsByStage: Record<string, number> = {};
    for (const r of rows) {
      countsByStage[r.stage] = Number(r.unique_users);
    }

    return computeFunnelMetrics(countsByStage);
  }
}
