import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import pino, { type DestinationStream, type Logger } from 'pino';

const REDACTED = '[redacted]';

// Request headers and common secret field names never reach a log line, even if a future change logs a whole object.
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["stripe-signature"]',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'password',
  'token',
  'secret',
  'authorization',
  'cookie',
  'webhookSecret',
  '*.password',
  '*.token',
  '*.secret',
  '*.authorization',
  '*.cookie',
  '*.webhookSecret',
  '*.apiKey',
];

export function createLogger(level: string, destination?: DestinationStream): Logger {
  return pino(
    {
      level,
      base: { service: 'craftfunnel-api' },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
      redact: { paths: REDACT_PATHS, censor: REDACTED },
    },
    destination
  );
}

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;

/** Accepts a well-formed incoming X-Request-Id, otherwise makes a new one. */
export function requestIdFrom(header: string | string[] | undefined): string {
  const candidate = Array.isArray(header) ? header[0] : header;
  return candidate && REQUEST_ID_PATTERN.test(candidate) ? candidate : randomUUID();
}

/** Longest path written to a log line. */
const MAX_LOGGED_PATH = 200;

// Only the method, the path without its query string, and the client address are logged. Bodies, headers and
// query strings (which can carry tokens) stay out of the access log.
export function serializeRequest(req: IncomingMessage & { id?: unknown; ip?: string; originalUrl?: string }) {
  const url = req.originalUrl ?? req.url ?? '';
  const path = url.split('?')[0].slice(0, MAX_LOGGED_PATH);
  return { id: req.id, method: req.method, path, ip: req.ip ?? req.socket?.remoteAddress };
}
