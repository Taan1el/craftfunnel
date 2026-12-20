import type {
  ApiResponse,
  Customer,
  Experiment,
  FunnelStepMetric,
  GrowthMetrics,
  PaymentLedgerEntry,
} from '../../../shared/types';

const API_BASE = '/api';

// application/json and structured suffixes such as application/problem+json, which the server uses for errors.
const JSON_TYPE = /^(?:application|text)\/(?:[\w.-]+\+)?json\b/i;

interface ErrorBody {
  success?: boolean;
  error?: string;
  detail?: string;
  title?: string;
}

/** Reads a response as JSON, and says what happened instead of failing to parse a proxy's HTML error page. */
async function readJson<T = any>(res: Response): Promise<T> {
  if (JSON_TYPE.test(res.headers.get('content-type') ?? '')) {
    try {
      return (await res.json()) as T;
    } catch {
      // Fall through to the status message below.
    }
  }
  throw new Error(`The server answered ${res.status}${res.statusText ? ` ${res.statusText}` : ''} without a usable body. Try again in a moment.`);
}

/** The server's own wording first (error), then the RFC 9457 members, then the caller's fallback. */
function failure(json: ErrorBody, fallback: string): Error {
  return new Error(json.error || json.detail || json.title || fallback);
}

export const api = {
  async getMetrics(): Promise<GrowthMetrics> {
    const res = await fetch(`${API_BASE}/payments/metrics`);
    const json: ApiResponse<GrowthMetrics> = await readJson(res);
    if (!json.success || !json.data) throw failure(json, 'Failed to fetch metrics');
    return json.data;
  },

  async getFunnel(): Promise<FunnelStepMetric[]> {
    const res = await fetch(`${API_BASE}/funnel/metrics`);
    const json: ApiResponse<FunnelStepMetric[]> = await readJson(res);
    if (!json.success || !json.data) throw failure(json, 'Failed to fetch funnel');
    return json.data;
  },

  async getExperiments(): Promise<Experiment[]> {
    const res = await fetch(`${API_BASE}/experiments`);
    const json: ApiResponse<Experiment[]> = await readJson(res);
    if (!json.success || !json.data) throw failure(json, 'Failed to fetch experiments');
    return json.data;
  },

  async evaluateExperiment(experimentKey: string, userId: string): Promise<{ variant: string; isNew: boolean }> {
    const res = await fetch(`${API_BASE}/experiments/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ experiment_key: experimentKey, user_id: userId }),
    });
    const json = await readJson(res);
    if (!json.success || !json.data) throw failure(json, 'Evaluation failed');
    return json.data;
  },

  async convertExperiment(experimentKey: string, userId: string): Promise<{ converted: boolean }> {
    const res = await fetch(`${API_BASE}/experiments/convert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ experiment_key: experimentKey, user_id: userId }),
    });
    const json = await readJson(res);
    if (!json.success || !json.data) throw failure(json, 'Conversion failed');
    return json.data;
  },

  async getLedger(): Promise<PaymentLedgerEntry[]> {
    const res = await fetch(`${API_BASE}/payments/ledger`);
    const json: ApiResponse<PaymentLedgerEntry[]> = await readJson(res);
    if (!json.success || !json.data) throw failure(json, 'Failed to fetch ledger');
    return json.data;
  },

  async simulateWebhook(dto: {
    event_type: string;
    customer_id?: string;
    amount_cents?: number;
    idempotency_key?: string;
  }): Promise<any> {
    const res = await fetch(`${API_BASE}/payments/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dto),
    });
    const json = await readJson(res);
    if (!json.success) throw failure(json, 'Simulation failed');
    return json;
  },

  async getCustomers(): Promise<Customer[]> {
    const res = await fetch(`${API_BASE}/customers`);
    const json: ApiResponse<Customer[]> = await readJson(res);
    if (!json.success || !json.data) throw failure(json, 'Failed to fetch customers');
    return json.data;
  },

  async getCustomerTimeline(id: string): Promise<{ events: any[]; allocations: any[]; ledger: any[] }> {
    const res = await fetch(`${API_BASE}/customers/${id}/timeline`);
    const json = await readJson(res);
    if (!json.success || !json.data) throw failure(json, 'Failed to fetch timeline');
    return json.data;
  },
};
