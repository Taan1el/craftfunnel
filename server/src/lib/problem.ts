import { STATUS_CODES } from 'node:http';
import type { Request, Response } from 'express';

export const PROBLEM_CONTENT_TYPE = 'application/problem+json; charset=utf-8';

interface ProblemOptions {
  /** Value of the legacy `error` field. Defaults to the detail. */
  error?: string;
  headers?: Record<string, string>;
}

function instanceFor(req: Request): string | undefined {
  const id = (req as { id?: unknown }).id;
  return typeof id === 'string' || typeof id === 'number' ? `urn:request:${id}` : undefined;
}

/**
 * Sends an RFC 9457 problem response. The `success` and `error` fields that existing clients read are kept
 * next to the standard `type`, `title`, `status`, `detail` and `instance` members.
 */
export function sendProblem(req: Request, res: Response, status: number, detail: string, options: ProblemOptions = {}): void {
  const body = {
    type: 'about:blank',
    title: STATUS_CODES[status] ?? 'Error',
    status,
    detail,
    instance: instanceFor(req),
    success: false,
    error: options.error ?? detail,
  };
  for (const [name, value] of Object.entries(options.headers ?? {})) res.setHeader(name, value);
  res.status(status).setHeader('Content-Type', PROBLEM_CONTENT_TYPE);
  res.send(JSON.stringify(body));
}
