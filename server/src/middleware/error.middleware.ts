import { STATUS_CODES } from 'node:http';
import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
import type { Logger } from 'pino';
import { HttpError } from '../../../shared/http-error.js';
import { sendProblem } from '../lib/problem.js';

// Failures raised by the body parsers. Their own messages quote the start of the rejected body, so the response
// and the log use these fixed texts instead.
const BODY_ERRORS: Record<string, { status: number; detail: string }> = {
  'entity.too.large': { status: 413, detail: 'The request body is larger than this route accepts. Send a smaller body.' },
  'entity.parse.failed': { status: 400, detail: 'The request body is not valid JSON. Check for a missing quote or comma and send it again.' },
  'encoding.unsupported': { status: 415, detail: 'The request body uses a content encoding this server does not accept.' },
  'charset.unsupported': { status: 415, detail: 'The request body uses a character set this server does not accept. Use UTF-8.' },
  'request.aborted': { status: 400, detail: 'The request was cancelled before the body finished arriving.' },
  'request.size.invalid': { status: 400, detail: 'The request body length did not match the Content-Length header.' },
};

function typeOf(err: unknown): string | undefined {
  const type = (err as { type?: unknown } | null)?.type;
  return typeof type === 'string' ? type : undefined;
}

function statusOf(err: unknown): number | undefined {
  const status = (err as { status?: unknown; statusCode?: unknown } | null)?.status ?? (err as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === 'number' && Number.isInteger(status) ? status : undefined;
}

// What is safe to write to the log. Never the request body, headers or query string. Parser errors carry a
// fragment of the body in their message and stack, so for those only the type is kept.
function describe(err: unknown): Record<string, unknown> {
  if (!(err instanceof Error)) return { errName: typeof err };
  const type = typeOf(err);
  if (type) return { errName: err.name, errType: type };
  return { errName: err.name, errMessage: err.message, stack: err.stack };
}

/**
 * Turns any error into an application/problem+json response. Only a deliberate HttpError below 500, or a body
 * parser failure, reaches the client with specific wording; anything else gets a generic 500 so stack traces,
 * SQL and file paths stay in the log.
 */
export function createErrorHandler(fallbackLogger?: Logger): ErrorRequestHandler {
  return (err: unknown, req: Request, res: Response, next: NextFunction) => {
    const log = (req as { log?: Logger }).log ?? fallbackLogger;

    if (res.headersSent) {
      log?.error(describe(err), 'error after the response started');
      next(err);
      return;
    }

    const bodyError = BODY_ERRORS[typeOf(err) ?? ''];
    if (bodyError) {
      log?.warn({ ...describe(err), status: bodyError.status }, 'request body rejected');
      sendProblem(req, res, bodyError.status, bodyError.detail);
      return;
    }

    if (err instanceof HttpError && err.status < 500) {
      log?.warn({ errName: err.name, status: err.status, errMessage: err.message }, 'request rejected');
      sendProblem(req, res, err.status, err.message);
      return;
    }

    const status = statusOf(err);
    if (!(err instanceof HttpError) && status !== undefined && status >= 400 && status < 500) {
      log?.warn({ ...describe(err), status }, 'request rejected');
      sendProblem(req, res, status, `${STATUS_CODES[status] ?? 'Bad request'}.`);
      return;
    }

    log?.error(describe(err), 'request failed');
    const failure = err instanceof HttpError ? err.status : 500;
    sendProblem(req, res, failure, 'The server could not complete the request. Try again later.', { error: 'Internal Server Error' });
  };
}
