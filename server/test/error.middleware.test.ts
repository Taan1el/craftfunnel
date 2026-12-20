import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createErrorHandler } from '../src/middleware/error.middleware.js';
import { HttpError } from '../../shared/http-error.js';
import { createLogger } from '../src/lib/logger.js';

function appThatThrows(error: unknown, logLines: string[] = []) {
  const logger = createLogger('debug', { write: (line: string) => { logLines.push(line); } });
  const app = express();
  app.use((req, _res, next) => { (req as { id?: string }).id = 'req-test-0001'; next(); });
  app.get('/boom', (_req, _res, next) => next(error));
  app.use(createErrorHandler(logger));
  return app;
}

describe('error handler', () => {
  it('sends a client-facing HttpError as problem+json and keeps the legacy fields', async () => {
    const res = await request(appThatThrows(new HttpError(404, "Experiment 'ghost' not found"))).get('/boom');

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      detail: "Experiment 'ghost' not found",
      instance: 'urn:request:req-test-0001',
      success: false,
      error: "Experiment 'ghost' not found",
    });
  });

  it('hides the message, stack and paths of an unexpected error behind a generic 500', async () => {
    const err = new TypeError("Cannot read properties of undefined (reading 'foo') at C:\\secret\\path\\file.ts:12");
    const logLines: string[] = [];
    const res = await request(appThatThrows(err, logLines)).get('/boom');

    expect(res.status).toBe(500);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.body.error).toBe('Internal Server Error');
    expect(res.body.title).toBe('Internal Server Error');
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('secret');
    expect(text).not.toContain('foo');
    expect(text).not.toContain('.ts');
    expect(text).not.toContain('stack');
    // The detail is in the log instead.
    expect(logLines.join('')).toContain('Cannot read properties of undefined');
  });

  it('hides the message of an HttpError with a 5xx status too', async () => {
    const res = await request(appThatThrows(new HttpError(503, 'Upstream database file locked at /var/data/prod.db'))).get('/boom');

    expect(res.status).toBe(503);
    expect(JSON.stringify(res.body)).not.toContain('prod.db');
    expect(res.body.error).toBe('Internal Server Error');
  });

  it('does not copy a rejected body into the response or the log', async () => {
    const logLines: string[] = [];
    const app = express();
    app.use(express.json());
    app.post('/echo', (_req, res) => res.end());
    app.use(createErrorHandler(createLogger('debug', { write: (line: string) => { logLines.push(line); } })));

    const res = await request(app).post('/echo').set('Content-Type', 'application/json').send('{"card":"4242424242424242",');

    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(JSON.stringify(res.body)).not.toContain('4242');
    expect(logLines.join('')).not.toContain('4242');
  });
});
