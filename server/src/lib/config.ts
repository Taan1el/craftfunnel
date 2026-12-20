const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];

export interface ServerConfig {
  port: number;
  dbPath: string;
  /** Number of reverse proxies in front of the server. 0 means none; never "true". */
  trustProxyHops: number;
  /** Exact origins allowed to call the API from a browser. Empty means CORS is off. */
  corsOrigins: string[];
  /** Stripe signing secret (whsec_...). Without it the webhook route refuses every request. */
  webhookSecret: string | undefined;
  webhookToleranceSeconds: number;
  logLevel: string;
  rateLimits: {
    /** Requests per minute per client for event ingestion routes. 0 turns the limit off. */
    ingestPerMinute: number;
    /** Requests per minute per client for the Stripe webhook route. 0 turns the limit off. */
    webhookPerMinute: number;
  };
}

function wholeNumber(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max: number, hint = ''): number {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be a whole number${hint}.`);
  const value = Number(raw);
  if (value < min || value > max) throw new Error(`${name} must be between ${min} and ${max}.`);
  return value;
}

function parseOrigins(raw: string | undefined): string[] {
  if (!raw || raw.trim() === '') return [];
  return raw.split(',').map((entry) => entry.trim()).filter(Boolean).map((entry) => {
    let origin: string;
    try {
      const url = new URL(entry);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
      origin = url.origin;
    } catch {
      throw new Error('CORS_ORIGINS must be a comma-separated list of origins such as https://app.example.com.');
    }
    if (origin !== entry) throw new Error(`CORS_ORIGINS entry "${entry}" must be an origin without a path, for example ${origin}.`);
    return origin;
  });
}

/** Reads and validates configuration once at startup so a bad value fails fast with a clear message. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const logLevel = (env.LOG_LEVEL?.trim() || (env.NODE_ENV === 'test' ? 'silent' : 'info')).toLowerCase();
  if (!LOG_LEVELS.includes(logLevel)) throw new Error(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}.`);

  return {
    port: wholeNumber(env, 'PORT', 4000, 0, 65535),
    dbPath: env.DB_PATH?.trim() || './data/craftfunnel.db',
    trustProxyHops: wholeNumber(env, 'TRUST_PROXY', 0, 0, 10, ' of proxy hops, not true'),
    corsOrigins: parseOrigins(env.CORS_ORIGINS),
    webhookSecret: env.STRIPE_WEBHOOK_SECRET?.trim() || undefined,
    webhookToleranceSeconds: wholeNumber(env, 'STRIPE_WEBHOOK_TOLERANCE_SECONDS', 300, 1, 86400),
    logLevel,
    rateLimits: {
      ingestPerMinute: wholeNumber(env, 'RATE_LIMIT_INGEST_PER_MINUTE', 120, 0, 1_000_000),
      webhookPerMinute: wholeNumber(env, 'RATE_LIMIT_WEBHOOK_PER_MINUTE', 300, 0, 1_000_000),
    },
  };
}
