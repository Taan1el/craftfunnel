import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { sendProblem } from './problem.js';

interface LimiterOptions {
  /** Requests allowed per window and client. 0 disables the limiter. */
  limit: number;
  windowMs?: number;
}

/** Fixed-window limiter that answers 429 as a problem response with a Retry-After header. */
export function createLimiter({ limit, windowMs = 60_000 }: LimiterOptions): RequestHandler {
  if (limit <= 0) return (_req, _res, next) => next();
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req: Request, res, _next, options) => {
      const resetTime = (req as { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
      const seconds = resetTime ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000)) : Math.ceil(options.windowMs / 1000);
      (req as { log?: { warn(fields: object, message: string): void } }).log?.warn({ route: req.path, ip: req.ip }, 'rate limit exceeded');
      sendProblem(req, res, 429, `Too many requests. Wait ${seconds} seconds and try again.`, { headers: { 'Retry-After': String(seconds) } });
    },
  });
}
